-- Schoonmaakspel — Sam vs Isabel
-- Draai dit één keer in Supabase: SQL Editor → New query → plakken → Run.

------------------------------------------------------------------------------
-- Tabellen
------------------------------------------------------------------------------

create table public.households (
  id              uuid primary key default gen_random_uuid(),
  name            text not null default 'Thuis',
  join_code       text not null unique,
  timezone        text not null default 'Europe/Amsterdam',
  lock_fraction   numeric not null default 0.25 check (lock_fraction >= 0 and lock_fraction < 1),  -- op slot tijdens dit deel van de tijd tot de piek
  cap             numeric not null default 2 check (cap >= 1 and cap <= 5),                          -- punten op de piek = basis × cap
  locked_at       timestamptz,               -- vanaf dit moment vergrendeld (gepland of echt)
  lock_votes      uuid[] not null default '{}',
  widget_key      text not null default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  created_at      timestamptz not null default now()
);

create table public.members (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  household_id  uuid not null references public.households(id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 30),
  color         text not null default '#2F5DA8',
  created_at    timestamptz not null default now()
);
create index on public.members(household_id);

create table public.tasks (
  id                     uuid primary key default gen_random_uuid(),
  household_id           uuid not null references public.households(id) on delete cascade,
  name                   text not null check (char_length(name) between 1 and 60),
  room                   text not null default '',
  kind                   text not null default 'interval' check (kind in ('interval','event','per_unit')),
  base_points            int  not null check (base_points between 0 and 500),
  peak_days              int  check (peak_days between 1 and 730),   -- na zoveel dagen het maximum
  done_definition        text[] not null default '{}',
  unit_label             text,
  max_units              int  check (max_units between 1 and 99),
  max_per_day            int  check (max_per_day between 1 and 20),
  requires_task_id       uuid references public.tasks(id) on delete set null,
  requires_within_hours  int  check (requires_within_hours between 1 and 168),
  sort                   int  not null default 0,
  active                 boolean not null default true,
  created_at             timestamptz not null default now(),
  check (kind <> 'interval' or peak_days is not null)
);
create index on public.tasks(household_id);

create table public.completions (
  id                      uuid primary key default gen_random_uuid(),
  household_id            uuid not null references public.households(id) on delete cascade,
  task_id                 uuid not null references public.tasks(id) on delete cascade,
  user_id                 uuid not null references auth.users(id) on delete cascade,
  partner_id              uuid references auth.users(id) on delete set null,   -- samen gedaan met
  done_at                 timestamptz not null default now(),
  quantity                int not null default 1 check (quantity between 1 and 99),
  points                  int not null,   -- punten per persoon (bij samen: gedeeld, naar boven afgerond)
  factor                  numeric not null default 1,
  consumes_completion_id  uuid unique references public.completions(id) on delete restrict
);
create index on public.completions(household_id, done_at desc);
create index on public.completions(task_id, done_at desc);

create table public.proposals (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  proposed_by  uuid not null references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('update_task','add_task','remove_task','update_rules')),
  task_id      uuid references public.tasks(id) on delete cascade,
  payload      jsonb not null default '{}',
  reason       text,
  status       text not null default 'open' check (status in ('open','accepted','rejected','withdrawn','applied')),
  decided_by   uuid references auth.users(id),
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index on public.proposals(household_id, created_at desc);

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);

-- Alleen voor de server (VAPID-sleutels voor meldingen). Geen toegang voor de app.
create table public.app_secrets (
  key    text primary key,
  value  text not null
);

------------------------------------------------------------------------------
-- Hulpfuncties
------------------------------------------------------------------------------

create or replace function public.my_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.members where user_id = auth.uid()
$$;

create or replace function public.is_locked(p_household uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(locked_at <= now(), false) from public.households where id = p_household
$$;

-- Toestand van één taak op een moment: punten, status, enz.
create type public.task_state as (
  points        int,
  factor        numeric,
  status        text,        -- available | overdue | peak | locked | waiting | maxed
  last_done_at  timestamptz,
  last_user     uuid,
  unlock_at     timestamptz,
  consumes      uuid
);

create or replace function public.compute_task_state(p_task_id uuid, p_now timestamptz default now())
returns public.task_state
language plpgsql stable security definer set search_path = public as $$
declare
  t   public.tasks;
  h   public.households;
  s   public.task_state;
  f   numeric;
  today_count int;
begin
  select * into t from public.tasks where id = p_task_id;
  select * into h from public.households where id = t.household_id;

  select c.done_at, c.user_id into s.last_done_at, s.last_user
  from public.completions c where c.task_id = t.id
  order by c.done_at desc limit 1;

  s.points := t.base_points;
  s.factor := 1;
  s.status := 'available';

  -- Punten groeien lineair: basis halverwege de piek, basis × cap op de piek.
  if t.kind = 'interval' and s.last_done_at is not null then
    f := extract(epoch from (p_now - s.last_done_at)) / 86400.0 / t.peak_days;   -- 0 → 1 = piek
    if f < h.lock_fraction then
      s.status    := 'locked';
      s.points    := 0;
      s.factor    := 0;
      s.unlock_at := s.last_done_at + make_interval(secs => (h.lock_fraction * t.peak_days * 86400)::double precision);
    else
      s.factor := round(least(h.cap, h.cap * f), 2);
      s.points := round(t.base_points * least(h.cap, h.cap * f));
      s.status := case when f >= 1 then 'peak' when h.cap * f > 1 then 'overdue' else 'available' end;
    end if;
  end if;

  if t.max_per_day is not null then
    select count(*) into today_count from public.completions c
    where c.task_id = t.id
      and (c.done_at at time zone h.timezone)::date = (p_now at time zone h.timezone)::date;
    if today_count >= t.max_per_day then
      s.status := 'maxed';
    end if;
  end if;

  if t.requires_task_id is not null and s.status in ('available','overdue','peak') then
    select c.id into s.consumes
    from public.completions c
    where c.task_id = t.requires_task_id
      and c.done_at >= p_now - make_interval(hours => coalesce(t.requires_within_hours, 12))
      and not exists (select 1 from public.completions x where x.consumes_completion_id = c.id)
    order by c.done_at asc limit 1;
    if s.consumes is null then
      s.status := 'waiting';
    end if;
  end if;

  return s;
end $$;

------------------------------------------------------------------------------
-- Standaardtaken (voorzet, aan te passen in de app)
------------------------------------------------------------------------------

create or replace function public.seed_default_tasks(p_household uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  draaien uuid;
begin
  insert into public.tasks (household_id, name, room, kind, base_points, peak_days, done_definition, sort) values
    (p_household, 'Badkamer schoonmaken', 'Badkamer', 'interval', 20, 21,  array['Wastafel en kraan','Spiegel','Douchewanden en -glas','Doucheputje','Vloer gedweild','Schone handdoeken'], 10),
    (p_household, 'Toilet schoonmaken',   'Toilet',   'interval', 6, 10,  array['Pot binnen en buiten','Bril','Fonteintje','Vloer rond de pot'], 20),
    (p_household, 'Douche ontkalken',     'Badkamer', 'interval', 8, 60, array['Kalk weg van wanden, kraan en douchekop','Afvoer loopt goed door'], 30),
    (p_household, 'Keuken grondig',       'Keuken',   'interval', 15, 14,  array['Aanrecht leeg en afgenomen','Kookplaat ontvet','Spoelbak en kraan','Kastfronten vlekvrij'], 40),
    (p_household, 'Koelkast uitmesten',   'Keuken',   'interval', 10, 60, array['Alles over de datum weg','Planken en laden afgenomen'], 50),
    (p_household, 'Magnetron schoonmaken','Keuken',   'interval', 3, 28, array['Binnenkant en draaiplateau schoon'], 60),
    (p_household, 'Oven schoonmaken',     'Keuken',   'interval', 12, 180, array['Binnenkant ontvet','Roosters en bakplaat schoon'], 70),
    (p_household, 'Afzuigkap ontvetten',  'Keuken',   'interval', 5, 180, array['Filter ontvet of vervangen','Kap afgenomen'], 80),
    (p_household, 'Prullenbak schoonmaken','Keuken',  'interval', 4, 60, array['Bak uitgespoeld en droog','Nieuwe zak erin'], 90),
    (p_household, 'Stof afnemen',         'Hele huis','interval', 6, 28, array['Kasten','Tv-meubel','Tafels','Lampen'], 100),
    (p_household, 'Vensterbanken afnemen','Hele huis','interval', 2, 28, '{}', 110),
    (p_household, 'Ramen lappen (binnen)','Hele huis','interval', 12, 120, array['Alle ramen aan de binnenkant, streeploos'], 120),
    (p_household, 'Plinten, deuren & knoppen','Hele huis','interval', 6, 120, array['Plinten','Deuren en deurklinken','Lichtknoppen'], 130),
    (p_household, 'Bank ontharen',        'Woonkamer','interval', 4, 28, array['Kattenhaar van bank en kussens'], 140),
    (p_household, 'Bed verschonen',       'Slaapkamer','interval', 6, 28, array['Schoon beddengoed erop','Oude in de was'], 150),
    (p_household, 'Opruimrondje',         'Hele huis','interval', 3, 6,  array['Alles terug op zijn plek','Tafels en aanrecht leeg'], 160),
    (p_household, 'Wasmachine onderhoud', 'Was',      'interval', 5, 120, array['Filter en rubber schoon','Leeg kookwasje gedraaid'], 170),
    (p_household, 'Kattenbak scheppen',   'Katten',   'interval', 1, 2,  '{}', 180),
    (p_household, 'Kattenbak verschonen', 'Katten',   'interval', 8, 28, array['Bak leeg','Uitgewassen en droog','Nieuwe korrels'], 190),
    (p_household, 'Voerautomaat & waterbak','Katten', 'interval', 4, 28, array['Uit elkaar en afgewassen','Weer gevuld'], 200),
    (p_household, 'Afval wegbrengen',     'Huishouden','interval', 2, 6,  array['Rest, plastic, papier en glas weg'], 210),
    (p_household, 'Robot onderhouden',    'Huishouden','interval', 3, 14,  array['Vuilwater geleegd','Schoon water bijgevuld','Borstels vrij van haar'], 220);

  insert into public.tasks (household_id, name, room, kind, base_points, sort)
  values (p_household, 'Was draaien', 'Was', 'event', 1, 300)
  returning id into draaien;

  insert into public.tasks (household_id, name, room, kind, base_points, requires_task_id, requires_within_hours, done_definition, sort)
  values (p_household, 'Was ophangen', 'Was', 'event', 4, draaien, 12, array['Hele was opgehangen of in de droger'], 310);

  insert into public.tasks (household_id, name, room, kind, base_points, unit_label, done_definition, sort)
  values (p_household, 'Opvouwen & opruimen', 'Was', 'per_unit', 4, 'mand', array['Alles opgevouwen','In de kast'], 320);
end $$;

------------------------------------------------------------------------------
-- Huishouden aanmaken en lid worden
------------------------------------------------------------------------------

create or replace function public.create_household(p_display_name text, p_lock_at timestamptz default null)
returns public.households
language plpgsql security definer set search_path = public as $$
declare
  h public.households;
  code text;
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'Je zit al in een huishouden';
  end if;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.households (join_code, locked_at) values (code, p_lock_at) returning * into h;
  insert into public.members (user_id, household_id, display_name, color)
  values (auth.uid(), h.id, trim(p_display_name), '#2F5DA8');
  perform public.seed_default_tasks(h.id);
  return h;
end $$;

create or replace function public.join_household(p_code text, p_display_name text)
returns public.households
language plpgsql security definer set search_path = public as $$
declare
  h public.households;
begin
  if auth.uid() is null then raise exception 'Niet ingelogd'; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'Je zit al in een huishouden';
  end if;
  select * into h from public.households where join_code = upper(trim(p_code)) for update;
  if not found then raise exception 'Onbekende code'; end if;
  if (select count(*) from public.members where household_id = h.id) >= 2 then
    raise exception 'Dit huishouden is al vol';
  end if;
  insert into public.members (user_id, household_id, display_name, color)
  values (auth.uid(), h.id, trim(p_display_name), '#B4501C');
  return h;
end $$;

------------------------------------------------------------------------------
-- Het bord
------------------------------------------------------------------------------

create or replace function public.board()
returns table (
  id uuid, name text, room text, kind text, base_points int, peak_days int,
  done_definition text[], unit_label text, max_units int, requires_task_id uuid, sort int,
  points int, factor numeric, status text, last_done_at timestamptz, last_user uuid, unlock_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.room, t.kind, t.base_points, t.peak_days,
         t.done_definition, t.unit_label, t.max_units, t.requires_task_id, t.sort,
         s.points, s.factor, s.status, s.last_done_at, s.last_user, s.unlock_at
  from public.tasks t
  cross join lateral public.compute_task_state(t.id, now()) s
  where t.household_id = public.my_household() and t.active
  order by t.sort, t.name
$$;

------------------------------------------------------------------------------
-- Afvinken en ongedaan maken
------------------------------------------------------------------------------

create or replace function public.complete_task(p_task_id uuid, p_quantity int default 1, p_together boolean default false)
returns public.completions
language plpgsql security definer set search_path = public as $$
declare
  hh      uuid := public.my_household();
  t       public.tasks;
  s       public.task_state;
  qty     int;
  partner uuid;
  pts     int;
  c       public.completions;
begin
  if hh is null then raise exception 'Je zit nog niet in een huishouden'; end if;

  -- Rij-lock: twee mensen tegelijk afvinken gaat netjes na elkaar.
  select * into t from public.tasks where id = p_task_id and household_id = hh and active for update;
  if not found then raise exception 'Taak niet gevonden'; end if;
  if t.requires_task_id is not null then
    perform 1 from public.tasks where id = t.requires_task_id for update;
  end if;

  s := public.compute_task_state(t.id, now());
  if s.status = 'locked' then raise exception 'Deze taak staat nog op slot'; end if;
  if s.status = 'waiting' then raise exception 'Hiervoor moet eerst een was gedraaid zijn'; end if;
  if s.status = 'maxed' then raise exception 'Vandaag al vaak genoeg gedaan'; end if;

  qty := case when t.kind = 'per_unit' then greatest(1, least(coalesce(p_quantity, 1), coalesce(t.max_units, 99))) else 1 end;
  pts := s.points * qty;

  if coalesce(p_together, false) then
    select user_id into partner from public.members where household_id = hh and user_id <> auth.uid() limit 1;
    if partner is null then raise exception 'Samen kan pas als de ander ook meedoet'; end if;
    pts := ceil(pts / 2.0);   -- samen = punten delen, oneven naar boven
  end if;

  insert into public.completions (household_id, task_id, user_id, partner_id, quantity, points, factor, consumes_completion_id)
  values (hh, t.id, auth.uid(), partner, qty, pts, s.factor, s.consumes)
  returning * into c;
  return c;
end $$;

create or replace function public.undo_completion(p_completion_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.completions where consumes_completion_id = p_completion_id) then
    raise exception 'Deze was is al opgehangen, dus ongedaan maken kan niet meer';
  end if;
  delete from public.completions
  where id = p_completion_id and user_id = auth.uid() and done_at > now() - interval '10 minutes';
  if not found then raise exception 'Alleen je eigen afvinking binnen 10 minuten'; end if;
end $$;

------------------------------------------------------------------------------
-- Stand per maand
------------------------------------------------------------------------------

create or replace function public.standings()
returns table (month date, user_id uuid, points bigint, tasks bigint)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.done_at, c.user_id as uid, c.points from public.completions c
     where c.household_id = public.my_household()
    union all
    select c.done_at, c.partner_id, c.points from public.completions c
     where c.household_id = public.my_household() and c.partner_id is not null
  )
  select date_trunc('month', m.done_at at time zone h.timezone)::date as month,
         m.uid, sum(m.points), count(*)
  from mine m
  cross join (select timezone from public.households where id = public.my_household()) h
  group by 1, 2
  order by 1 desc
$$;

------------------------------------------------------------------------------
-- Vergrendelen en voorstellen
------------------------------------------------------------------------------

create or replace function public.vote_lock()
returns public.households
language plpgsql security definer set search_path = public as $$
declare
  hh uuid := public.my_household();
  h  public.households;
begin
  if hh is null then raise exception 'Je zit nog niet in een huishouden'; end if;
  update public.households
     set lock_votes = (select array_agg(distinct v) from unnest(lock_votes || auth.uid()) v)
   where id = hh returning * into h;
  if (select count(*) from public.members m where m.household_id = hh and m.user_id = any(h.lock_votes)) >= 2 then
    update public.households set locked_at = least(coalesce(locked_at, now()), now())
     where id = hh returning * into h;
  end if;
  return h;
end $$;

-- Voert een wijziging echt door. Alleen intern aan te roepen.
create or replace function public.apply_change(p public.proposals)
returns void
language plpgsql security definer set search_path = public as $$
declare
  d jsonb := p.payload;
begin
  if p.kind = 'update_task' then
    update public.tasks set
      name                  = case when d ? 'name' then d->>'name' else name end,
      room                  = case when d ? 'room' then coalesce(d->>'room','') else room end,
      kind                  = case when d ? 'kind' then d->>'kind' else kind end,
      base_points           = case when d ? 'base_points' then (d->>'base_points')::int else base_points end,
      peak_days             = case when d ? 'peak_days' then (d->>'peak_days')::int else peak_days end,
      done_definition       = case when d ? 'done_definition' then array(select jsonb_array_elements_text(d->'done_definition')) else done_definition end,
      unit_label            = case when d ? 'unit_label' then d->>'unit_label' else unit_label end,
      max_units             = case when d ? 'max_units' then (d->>'max_units')::int else max_units end,
      max_per_day           = case when d ? 'max_per_day' then (d->>'max_per_day')::int else max_per_day end,
      requires_task_id      = case when d ? 'requires_task_id' then (d->>'requires_task_id')::uuid else requires_task_id end,
      requires_within_hours = case when d ? 'requires_within_hours' then (d->>'requires_within_hours')::int else requires_within_hours end,
      sort                  = case when d ? 'sort' then (d->>'sort')::int else sort end
    where id = p.task_id and household_id = p.household_id;
    if not found then raise exception 'Taak niet gevonden'; end if;

  elsif p.kind = 'add_task' then
    insert into public.tasks (household_id, name, room, kind, base_points, peak_days, done_definition,
                              unit_label, max_units, max_per_day, requires_task_id, requires_within_hours, sort)
    values (p.household_id, d->>'name', coalesce(d->>'room',''), coalesce(d->>'kind','interval'),
            (d->>'base_points')::int, (d->>'peak_days')::int,
            coalesce(array(select jsonb_array_elements_text(d->'done_definition')), '{}'),
            d->>'unit_label', (d->>'max_units')::int, (d->>'max_per_day')::int,
            (d->>'requires_task_id')::uuid, (d->>'requires_within_hours')::int,
            coalesce((d->>'sort')::int, 1000));

  elsif p.kind = 'remove_task' then
    update public.tasks set active = false where id = p.task_id and household_id = p.household_id;
    if not found then raise exception 'Taak niet gevonden'; end if;

  elsif p.kind = 'update_rules' then
    update public.households set
      lock_fraction  = case when d ? 'lock_fraction' then (d->>'lock_fraction')::numeric else lock_fraction end,
      cap            = case when d ? 'cap' then (d->>'cap')::numeric else cap end
    where id = p.household_id;
  end if;
end $$;

-- Eén ingang voor alle wijzigingen: in de inrichtfase direct doorgevoerd,
-- na vergrendelen een voorstel dat de ander moet goedkeuren.
create or replace function public.propose_change(p_kind text, p_task_id uuid, p_payload jsonb, p_reason text default null)
returns public.proposals
language plpgsql security definer set search_path = public as $$
declare
  hh uuid := public.my_household();
  p  public.proposals;
begin
  if hh is null then raise exception 'Je zit nog niet in een huishouden'; end if;
  if p_task_id is not null and not exists (select 1 from public.tasks where id = p_task_id and household_id = hh) then
    raise exception 'Taak niet gevonden';
  end if;
  insert into public.proposals (household_id, proposed_by, kind, task_id, payload, reason)
  values (hh, auth.uid(), p_kind, p_task_id, coalesce(p_payload, '{}'), nullif(trim(p_reason), ''))
  returning * into p;

  if not public.is_locked(hh) then
    perform public.apply_change(p);
    update public.proposals set status = 'applied', decided_by = auth.uid(), decided_at = now()
     where id = p.id returning * into p;
  end if;
  return p;
end $$;

create or replace function public.decide_proposal(p_proposal_id uuid, p_accept boolean)
returns public.proposals
language plpgsql security definer set search_path = public as $$
declare
  p public.proposals;
begin
  select * into p from public.proposals
   where id = p_proposal_id and household_id = public.my_household() for update;
  if not found then raise exception 'Voorstel niet gevonden'; end if;
  if p.status <> 'open' then raise exception 'Over dit voorstel is al besloten'; end if;
  if p.proposed_by = auth.uid() then raise exception 'De ander moet akkoord geven'; end if;

  if p_accept then
    perform public.apply_change(p);
  end if;
  update public.proposals
     set status = case when p_accept then 'accepted' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now()
   where id = p.id returning * into p;
  return p;
end $$;

create or replace function public.withdraw_proposal(p_proposal_id uuid)
returns public.proposals
language plpgsql security definer set search_path = public as $$
declare
  p public.proposals;
begin
  update public.proposals set status = 'withdrawn', decided_at = now()
   where id = p_proposal_id and proposed_by = auth.uid() and status = 'open'
   returning * into p;
  if not found then raise exception 'Voorstel niet gevonden'; end if;
  return p;
end $$;

------------------------------------------------------------------------------
-- Widget op het beginscherm: alleen-lezen stand via een geheime sleutel
------------------------------------------------------------------------------

create or replace function public.rotate_widget_key()
returns text
language plpgsql security definer set search_path = public as $$
declare
  k text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  update public.households set widget_key = k where id = public.my_household();
  if not found then raise exception 'Je zit nog niet in een huishouden'; end if;
  return k;
end $$;

-- Alleen voor de server (edge function "widget"), niet vanuit de app aan te roepen.
create or replace function public.widget_data(p_key text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  h      public.households;
  start  timestamptz;
  result jsonb;
begin
  select * into h from public.households where widget_key = p_key;
  if not found then return null; end if;
  start := date_trunc('month', now() at time zone h.timezone) at time zone h.timezone;

  select jsonb_build_object(
    'month', to_char(now() at time zone h.timezone, 'YYYY-MM'),
    'days_left', ((date_trunc('month', now() at time zone h.timezone) + interval '1 month' - interval '1 day')::date
                  - (now() at time zone h.timezone)::date),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('name', m.display_name, 'color', m.color, 'points', coalesce((
               select sum(c.points) from public.completions c
                where c.household_id = h.id and c.done_at >= start
                  and (c.user_id = m.user_id or c.partner_id = m.user_id)), 0)) order by m.created_at)
      from public.members m where m.household_id = h.id), '[]'::jsonb),
    'top', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'points', x.points) order by x.points desc, x.sort)
      from (
        select t.name, t.sort, s.points
        from public.tasks t cross join lateral public.compute_task_state(t.id, now()) s
        where t.household_id = h.id and t.active and s.status in ('available','overdue','peak')
        order by s.points desc, t.sort
        limit 5
      ) x), '[]'::jsonb)
  ) into result;
  return result;
end $$;

------------------------------------------------------------------------------
-- Beveiliging: alleen jullie twee zien en doen iets in jullie huishouden
------------------------------------------------------------------------------

alter table public.households         enable row level security;
alter table public.members            enable row level security;
alter table public.tasks              enable row level security;
alter table public.completions        enable row level security;
alter table public.proposals          enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.app_secrets        enable row level security;

create policy households_read  on public.households  for select using (id = public.my_household());
create policy members_read     on public.members     for select using (household_id = public.my_household());
create policy tasks_read       on public.tasks       for select using (household_id = public.my_household());
create policy completions_read on public.completions for select using (household_id = public.my_household());
create policy proposals_read   on public.proposals   for select using (household_id = public.my_household());
create policy push_own         on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- app_secrets: geen policies → alleen de server (service role) kan erbij.

-- Rechten voor de API. Nieuwe Supabase-projecten geven tabellen niet meer
-- automatisch vrij; daarom hier expliciet, en alleen wat de app nodig heeft.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.households, public.members, public.tasks, public.completions, public.proposals to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant all on all tables in schema public to service_role;
grant execute on function public.my_household(), public.is_locked(uuid), public.board(), public.standings(),
  public.create_household(text, timestamptz), public.join_household(text, text),
  public.complete_task(uuid, int, boolean), public.undo_completion(uuid),
  public.vote_lock(), public.propose_change(text, uuid, jsonb, text),
  public.decide_proposal(uuid, boolean), public.withdraw_proposal(uuid), public.rotate_widget_key()
  to authenticated;
grant execute on all functions in schema public to service_role;

-- Interne functies niet aanroepbaar vanuit de app.
revoke execute on function public.apply_change(public.proposals) from public;
revoke execute on function public.seed_default_tasks(uuid) from public;
revoke execute on function public.compute_task_state(uuid, timestamptz) from public;
revoke execute on function public.widget_data(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function public.apply_change(public.proposals) from anon, authenticated';
    execute 'revoke execute on function public.seed_default_tasks(uuid) from anon, authenticated';
    execute 'revoke execute on function public.compute_task_state(uuid, timestamptz) from anon, authenticated';
    execute 'revoke execute on function public.widget_data(text) from anon, authenticated';
  end if;
end $$;

-- Live bijwerken in de app (Supabase Realtime).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.completions, public.proposals, public.tasks, public.households, public.members;
  end if;
end $$;
