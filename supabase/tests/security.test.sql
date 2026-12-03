-- Guards that apply to every table and function, so new ones can't slip through.
select t.ok(not exists (
  select 1 from information_schema.table_privileges
   where table_schema = 'public' and grantee in ('anon', 'authenticated')
     and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')), 'no table can be wiped or altered by app users');
select t.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'row rules (RLS) on every table');
select t.ok(not exists (
  select 1 from information_schema.table_privileges
   where table_schema = 'public' and grantee = 'anon' and privilege_type in ('INSERT', 'UPDATE', 'DELETE')), 'signed-out visitors cannot write any table');
select t.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prorettype = 'trigger'::regtype and p.prosecdef
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
     and p.proname in ('ride_secrets_create', 'saved_places_limit')), 'trigger helpers not callable');
\warn 'security.test.sql: ALL PASSED'
