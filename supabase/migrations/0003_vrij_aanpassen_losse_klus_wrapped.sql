-- Schoonmaakspel 0003
-- 1. Instellingen gaan nooit meer op slot: elke wijziging geldt meteen en komt in het logboek.
-- 2. Per taak een vinkje "nooit op slot".
-- 3. Losse klus: eigen naam en eigen punten, zonder vaste taak.
-- 4. Alle afvinkingen van een maand, voor de Wrapped.

-- ─── Kolommen ───────────────────────────────────────────────────────────────
alter table public.tasks add column never_lock boolean not null default false;

-- Vanaf deze maand tellen gewonnen maanden mee; eerdere maanden zijn proef.
-- (locked_at en lock_votes blijven staan zodat een oude versie van de app niet vastloopt, maar doen niets meer.)
alter table public.households add column season_start date not null default date_trunc('month', now())::date;
update public.households set season_start = '2027-01-01', locked_at = null, lock_votes = '{}';

alter table public.completions alter column task_id drop not null;
alter table public.completions add column custom_name text;
alter table public.completions add constraint completions_taak_of_naam
  check (task_id is not null or char_length(custom_name) between 1 and 80);

-- proposals is voortaan het logboek van wijzigingen.
alter table public.proposals add column previous jsonb not null default '{}';
alter table public.proposals add column label text;
update public.proposals p set label = coalesce((select t.name from public.tasks t where t.id = p.task_id), p.payload->>'name');
update public.proposals set status = 'withdrawn', decided_at = now() where status = 'open';

-- ─── Punten: "nooit op slot" kan altijd en levert minstens de basispunten op ──
create or replace function public.compute_task_state(p_task_id uuid, p_now timestamptz default now())
returns public.task_state
language plpgsql stable security definer set search_path = public as $$
declare
  t   public.tasks;
  h   public.households;
  s   public.task_state;
  f   numeric;
  m   numeric;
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

  if t.kind = 'interval' and s.last_done_at is not null then
    f := extract(epoch from (p_now - s.last_done_at)) / 86400.0 / t.peak_days;
    if f < h.lock_fraction and not t.never_lock then
      s.status    := 'locked';
      s.points    := 0;
      s.factor    := 0;
      s.unlock_at := s.last_done_at + make_interval(secs => (h.lock_fraction * t.peak_days * 86400)::double precision);
    else
      m := least(h.cap, h.cap * f);
      if t.never_lock then m := greatest(1, m); end if;
      s.factor := round(m, 2);
      s.points := round(t.base_points * m);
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

drop function public.board();
create function public.board()
returns table (
  id uuid, name text, room text, kind text, base_points int, peak_days int, never_lock boolean,
  done_definition text[], unit_label text, max_units int, requires_task_id uuid, sort int,
  points int, factor numeric, status text, last_done_at timestamptz, last_user uuid, unlock_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.room, t.kind, t.base_points, t.peak_days, t.never_lock,
         t.done_definition, t.unit_label, t.max_units, t.requires_task_id, t.sort,
         s.points, s.factor, s.status, s.last_done_at, s.last_user, s.unlock_at
  from public.tasks t
  cross join lateral public.compute_task_state(t.id, now()) s
  where t.household_id = public.my_household() and t.active
  order by t.sort, t.name
$$;

-- ─── Losse klus ─────────────────────────────────────────────────────────────
create function public.complete_custom(p_name text, p_points int, p_together boolean default false)
returns public.completions
language plpgsql security definer set search_path = public as $$
declare
  hh      uuid := public.my_household();
  nm      text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  pts     int  := p_points;
  partner uuid;
  c       public.completions;
begin
  if hh is null then raise exception 'Je zit nog niet in een huishouden'; end if;
  if nm = '' then raise exception 'Vul in wat je hebt gedaan'; end if;
  if char_length(nm) > 80 then raise exception 'Houd de naam onder de 80 tekens'; end if;
  if pts is null or pts < 1 then raise exception 'Kies minstens 1 punt'; end if;

  if coalesce(p_together, false) then
    select user_id into partner from public.members where household_id = hh and user_id <> auth.uid() limit 1;
    if partner is null then raise exception 'Samen kan pas als de ander ook meedoet'; end if;
    pts := ceil(pts / 2.0);
  end if;

  insert into public.completions (household_id, task_id, custom_name, user_id, partner_id, points)
  values (hh, null, nm, auth.uid(), partner, pts)
  returning * into c;
  return c;
end $$;

-- Ongedaan maken werkt ook voor een losse klus.
create or replace function public.undo_completion(p_completion_id uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  hh  uuid := public.my_household();
  c   public.completions;
  tz  text;
  u   uuid;
begin
  if hh is null then raise exception 'Je zit nog niet in een huishouden'; end if;

  select * into c from public.completions
  where id = p_completion_id and household_id = hh
  for update;
  if not found then raise exception 'Deze afvinking bestaat niet meer'; end if;

  if c.user_id <> auth.uid() and c.partner_id is distinct from auth.uid() then
    raise exception 'Je kunt alleen je eigen afvinkingen ongedaan maken';
  end if;

  select timezone into tz from public.households where id = hh;
  if c.done_at < date_trunc('month', now() at time zone tz) at time zone tz then
    raise exception 'Die maand is al afgesloten';
  end if;

  if exists (select 1 from public.completions where consumes_completion_id = c.id) then
    raise exception 'Deze was is al opgehangen. Maak eerst het ophangen ongedaan';
  end if;

  insert into public.undos (household_id, undone_by, task_id, task_name, done_by, partner_id, quantity, points, done_at)
  values (hh, auth.uid(), c.task_id,
          coalesce(c.custom_name, (select t.name from public.tasks t where t.id = c.task_id), 'Klus'),
          c.user_id, c.partner_id, c.quantity, c.points, c.done_at)
  returning id into u;

  delete from public.completions where id = c.id;
  return u;
end $$;

-- ─── Instellingen: meteen doorgevoerd, met logboek ──────────────────────────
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
      never_lock            = case when d ? 'never_lock' then coalesce((d->>'never_lock')::boolean, false) else never_lock end,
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
    insert into public.tasks (household_id, name, room, kind, base_points, peak_days, never_lock, done_definition,
                              unit_label, max_units, max_per_day, requires_task_id, requires_within_hours, sort)
    values (p.household_id, d->>'name', coalesce(d->>'room',''), coalesce(d->>'kind','interval'),
            (d->>'base_points')::int, (d->>'peak_days')::int, coalesce((d->>'never_lock')::boolean, false),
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

create or replace function public.propose_change(p_kind text, p_task_id uuid, p_payload jsonb, p_reason text default null)
returns public.proposals
language plpgsql security definer set search_path = public as $$
declare
  hh   uuid  := public.my_household();
  d    jsonb := coalesce(p_payload, '{}');
  old  jsonb := '{}';
  prev jsonb;
  lbl  text;
  p    public.proposals;
begin
  if hh is null then raise exception 'Je zit nog niet in een huishouden'; end if;

  if p_kind in ('update_task', 'remove_task') then
    select to_jsonb(t), t.name into old, lbl from public.tasks t
    where t.id = p_task_id and t.household_id = hh and t.active for update;
    if not found then raise exception 'Taak niet gevonden'; end if;
  elsif p_kind = 'update_rules' then
    select to_jsonb(h) into old from public.households h where h.id = hh for update;
  else
    lbl := d->>'name';
  end if;

  -- Oude waarden van precies de velden die veranderen.
  if p_kind = 'remove_task' then
    prev := jsonb_build_object('base_points', old->'base_points');
  else
    select jsonb_object_agg(k, old->k) into prev from jsonb_object_keys(d) k where old ? k;
  end if;

  insert into public.proposals (household_id, proposed_by, kind, task_id, payload, previous, label, reason, status, decided_by, decided_at)
  values (hh, auth.uid(), p_kind, p_task_id, d, coalesce(prev, '{}'), lbl, nullif(trim(p_reason), ''), 'applied', auth.uid(), now())
  returning * into p;
  perform public.apply_change(p);
  return p;
end $$;

drop function public.vote_lock();
drop function public.decide_proposal(uuid, boolean);
drop function public.withdraw_proposal(uuid);
drop function public.is_locked(uuid);

drop function public.create_household(text, timestamptz);
create function public.create_household(p_display_name text)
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
  insert into public.households (join_code) values (code) returning * into h;
  insert into public.members (user_id, household_id, display_name, color)
  values (auth.uid(), h.id, trim(p_display_name), '#2F5DA8');
  perform public.seed_default_tasks(h.id);
  update public.tasks set never_lock = true where household_id = h.id and name = 'Afval wegbrengen';
  return h;
end $$;

-- ─── Wrapped: alle afvinkingen van één maand ────────────────────────────────
create function public.month_log(p_month date)
returns table (
  id uuid, task_id uuid, name text, room text, custom boolean, user_id uuid, partner_id uuid,
  local_at timestamp, quantity int, unit_label text, points int, factor numeric
)
language sql stable security definer set search_path = public as $$
  select c.id, c.task_id, coalesce(c.custom_name, t.name, 'Klus'), coalesce(t.room, ''), c.task_id is null,
         c.user_id, c.partner_id, c.done_at at time zone h.timezone, c.quantity, t.unit_label, c.points, c.factor
  from public.completions c
  join public.households h on h.id = c.household_id
  left join public.tasks t on t.id = c.task_id
  where c.household_id = public.my_household()
    and c.done_at at time zone h.timezone >= date_trunc('month', p_month::timestamp)
    and c.done_at at time zone h.timezone <  date_trunc('month', p_month::timestamp) + interval '1 month'
  order by c.done_at, c.id
$$;

-- ─── Rechten ────────────────────────────────────────────────────────────────
revoke execute on function public.board(), public.complete_custom(text, int, boolean),
  public.create_household(text), public.month_log(date) from public, anon;
grant execute on function public.board(), public.complete_custom(text, int, boolean),
  public.create_household(text), public.month_log(date) to authenticated, service_role;

-- Afval kan voortaan altijd.
update public.tasks set never_lock = true
where active and kind = 'interval' and (name ilike '%afval%' or name ilike '%vuilnis%');
