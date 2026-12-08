-- Lift Me — only accounts on the admin allowlist can be admin.
\set ON_ERROR_STOP 1
\pset footer off
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.expect_error($$select public.admin_set_role('00000000-0000-0000-0000-0000000000a2', 'admin')$$, '%admin_not_allowed%');
select t.expect_error($$select * from public.admin_allowlist$$, '%permission denied%');
select t.expect_error($$insert into public.admin_allowlist (user_id) values ('00000000-0000-0000-0000-0000000000a2')$$, '%permission denied%');
reset role;
select t.expect_error($$update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000a2'$$, '%admin_not_allowed%');
select t.ok((select role from public.profiles where id = '00000000-0000-0000-0000-0000000000a2') <> 'admin', 'passenger 2 is still not admin');
\warn 'admin_allowlist.test.sql: ALL PASSED'
