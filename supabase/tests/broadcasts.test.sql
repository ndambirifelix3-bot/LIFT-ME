-- Lift Me — admin messages to many people.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.drivers set status = 'approved', is_online = (id = '00000000-0000-0000-0000-0000000000d1'), market_code = 'nairobi'
 where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2');
delete from public.push_outbox;
set role authenticated;

-- Only admins.
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.admin_send_broadcast('everyone', null, 'Hello', 'Hello everyone')$$, '%admin_only%');
select t.expect_error($$select public.admin_broadcast_count('everyone', null)$$, '%admin_only%');
select t.expect_error($$select * from public.broadcast_recipients$$, '%permission denied%');

select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.expect_error($$select public.admin_send_broadcast('everyone', null, 'Hi', 'x')$$, '%broadcast_title%');
select t.expect_error($$select public.admin_send_broadcast('aliens', null, 'Hello', 'Hello there')$$, '%broadcast_bad_audience%');
select t.ok(public.admin_broadcast_count('online_drivers', 'nairobi') = 1, 'one online driver in Nairobi');
select t.ok(public.admin_broadcast_count('drivers', 'nairobi') >= 2, 'both drivers counted');
select t.ok(public.admin_broadcast_count('drivers', 'indianapolis') = 0, 'no Nairobi drivers in the US count');

select public.admin_send_broadcast('online_drivers', 'nairobi', 'Busy at JKIA', 'Many riders at the airport tonight. Go online!');
select t.expect_error($$select public.admin_send_broadcast('online_drivers', 'nairobi', 'Busy at JKIA', 'Many riders at the airport tonight. Go online!')$$, '%broadcast_duplicate%');
select t.ok((select recipients from public.broadcasts where title = 'Busy at JKIA') = 1, 'sent to one person');
reset role;
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and title = 'Busy at JKIA' and url = '/driver'), 'online driver notified');
select t.ok(not exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d2' and title = 'Busy at JKIA'), 'offline driver not notified');
select t.ok(exists (select 1 from public.admin_actions where action = 'broadcast_sent'), 'logged');
set role authenticated;

-- Shows in the app until closed.
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from public.my_announcements() where title = 'Busy at JKIA') = 1, 'driver sees it in the app');
select t.ok((select count(*) from public.broadcasts) = 0, 'drivers cannot list all messages');
select public.dismiss_announcement((select id from public.my_announcements() where title = 'Busy at JKIA'));
select t.ok((select count(*) from public.my_announcements() where title = 'Busy at JKIA') = 0, 'closed');
select t.as_user('00000000-0000-0000-0000-0000000000d2');
select t.ok((select count(*) from public.my_announcements() where title = 'Busy at JKIA') = 0, 'not sent to others');

-- Riders get rider messages, with the rider link.
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select public.admin_send_broadcast('riders', null, 'New promo', 'Use code KARIBU for 20% off this weekend.');
reset role;
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1' and title = 'New promo' and url = '/passenger'), 'rider notified');
select t.ok(not exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and title = 'New promo'), 'drivers not sent rider messages');
select 'broadcasts: ok' as result;
