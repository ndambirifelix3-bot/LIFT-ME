-- Security check 2026-12-03.
-- 1. airports and saved_places were created without the usual revoke, so they kept Postgres' default
--    TRUNCATE/TRIGGER/REFERENCES grants (TRUNCATE skips row rules). Not reachable through the web API, but closed anyway.
revoke all on public.airports from anon, authenticated;
grant select on public.airports to anon, authenticated;
grant insert, update, delete on public.airports to authenticated;   -- row rules: admins only
revoke truncate, references, trigger on public.saved_places from anon, authenticated;
revoke all on public.saved_places from anon;

-- 2. Tables made later get no such grants by default.
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;

-- 3. Trigger helpers are not app actions.
revoke all on function public.ride_secrets_create() from public, anon, authenticated;
revoke all on function public.saved_places_limit() from public, anon, authenticated;
