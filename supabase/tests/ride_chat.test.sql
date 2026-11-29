-- Lift Me — chat between passenger and driver.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';
update public.markets set cancellation_fee = 0, referral_friend_percent = 0 where code = 'nairobi';

create temp table cr as select id from public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null);
grant select on cr to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table ch as select id from public.request_ride((select id from cr), 'lift', 'cash');
reset role;
grant select on ch to authenticated;
set role authenticated;

-- No driver yet: closed.
select t.expect_error($$select public.send_ride_message((select id from ch), 'hello')$$, '%chat_closed%');

select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.accept_ride((select id from ch));
reset role; delete from public.push_outbox; set role authenticated;
select public.send_ride_message((select id from ch), '  On my way, 3 minutes  ');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((select body from public.ride_messages where ride_id = (select id from ch)) = 'On my way, 3 minutes', 'passenger reads the driver''s message (trimmed)');
select public.send_ride_message((select id from ch), 'I''m at the blue gate');
select t.expect_error($$select public.send_ride_message((select id from ch), '   ')$$, '%message_empty%');
select t.expect_error($$select public.send_ride_message((select id from ch), repeat('x', 501))$$, '%message_too_long%');
select t.expect_error($$insert into public.ride_messages (ride_id, sender_id, sender_role, body) values ((select id from ch), auth.uid(), 'passenger', 'x')$$, '%permission denied%');
select t.expect_error($$update public.ride_messages set body = 'changed'$$, '%permission denied%');
select t.ok(public.mark_ride_messages_read((select id from ch)) = 1, 'passenger marks the driver''s message read');
reset role;
select t.ok((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1' and url = '/passenger/chat/' || (select id from ch)) = 1, 'passenger got a push that opens the chat');
select t.ok((select count(*) from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and url = '/driver/chat/' || (select id from ch) and body = 'I''m at the blue gate') = 1, 'driver got a push with the message');
set role authenticated;

-- Someone else can't read or write.
select t.as_user('00000000-0000-0000-0000-0000000000d2');
select t.ok((select count(*) from public.ride_messages where ride_id = (select id from ch)) = 0, 'another driver sees nothing');
select t.expect_error($$select public.send_ride_message((select id from ch), 'hi')$$, '%not_your_ride%');
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.ok((select count(*) from public.ride_messages where ride_id = (select id from ch)) = 2, 'admin can read it (complaints)');

-- After the trip: read-only.
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.driver_arrived((select id from ch));
select public.start_trip((select id from ch));
select public.complete_trip((select id from ch));
select t.expect_error($$select public.send_ride_message((select id from ch), 'thanks')$$, '%chat_closed%');
select t.ok((select count(*) from public.ride_messages where ride_id = (select id from ch)) = 2, 'driver still sees the history');
reset role;
\warn 'ride_chat.test.sql: ALL PASSED'
