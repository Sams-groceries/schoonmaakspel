-- Schoonmaakspel 0004 — op de 1e van de maand om 10:00 een melding dat de Wrapped klaarstaat.
-- Gebruikt pg_cron (planner) en pg_net (aanroepen van de functie notify).
create extension if not exists pg_cron;
create extension if not exists pg_net;

insert into public.app_secrets (key, value)
values ('cron_secret', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- p_dry: niets versturen, alleen tellen. p_force: niet wachten tot 10:00.
create or replace function public.send_wrapped_push(p_dry boolean default false, p_force boolean default false)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  s text;
  r bigint;
begin
  if not p_force and extract(hour from now() at time zone 'Europe/Amsterdam') <> 10 then return null; end if;
  select value into s from public.app_secrets where key = 'cron_secret';
  select net.http_post(
    url := 'https://uvqlwqswuzecmplmrwvl.supabase.co/functions/v1/notify',
    body := jsonb_build_object('type', 'wrapped', 'secret', s, 'dry', p_dry),
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 15000
  ) into r;
  return r;
end $$;
revoke execute on function public.send_wrapped_push(boolean, boolean) from public, anon, authenticated;

-- 08:00 en 09:00 UTC: één van de twee is 10:00 in Nederland, zomer en winter.
select cron.schedule('schoonmaakspel-wrapped', '0 8,9 1 * *', 'select public.send_wrapped_push()');
