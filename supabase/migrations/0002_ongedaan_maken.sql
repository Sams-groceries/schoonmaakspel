-- Schoonmaakspel 0002 — ongedaan maken binnen de lopende maand.
-- Eigen afvinkingen (ook als samen-partner) zijn de hele maand terug te draaien.
-- Afgelopen maanden liggen vast. Elk ongedaan maken komt in een logboek,
-- zodat de ander er een melding van krijgt.

create table public.undos (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households(id) on delete cascade,
  undone_by     uuid not null references auth.users(id) on delete cascade,
  task_id       uuid references public.tasks(id) on delete set null,
  task_name     text not null,
  done_by       uuid references auth.users(id) on delete set null,
  partner_id    uuid references auth.users(id) on delete set null,
  quantity      int not null default 1,
  points        int not null,
  done_at       timestamptz not null,
  undone_at     timestamptz not null default now()
);
create index on public.undos(household_id, undone_at desc);

alter table public.undos enable row level security;
create policy undos_read on public.undos for select using (household_id = public.my_household());
grant select on public.undos to authenticated;
grant all on public.undos to service_role;

-- Oude versie gaf niets terug en mocht alleen binnen 10 minuten.
drop function if exists public.undo_completion(uuid);

create function public.undo_completion(p_completion_id uuid)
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
  select hh, auth.uid(), c.task_id, t.name, c.user_id, c.partner_id, c.quantity, c.points, c.done_at
  from public.tasks t where t.id = c.task_id
  returning id into u;

  delete from public.completions where id = c.id;
  return u;
end $$;

revoke execute on function public.undo_completion(uuid) from public;
grant execute on function public.undo_completion(uuid) to authenticated, service_role;

-- Realtime: een verwijderde afvinking komt niet altijd door bij de ander,
-- een nieuwe regel in het logboek wel. Daarop ververst de app.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.undos;
  end if;
end $$;
