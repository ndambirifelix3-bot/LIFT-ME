-- Lift Me — in-app calls between passenger and driver.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';

create temp table kq as select id from public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null);
grant select on kq to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table kr as select id from public.request_ride((select id from kq), 'lift', 'cash');
reset role; grant select on kr to authenticated; set role authenticated;
select t.expect_error($$select public.start_ride_call((select id from kr))$$, '%call_closed%');

select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.accept_ride((select id from kr));
reset role; delete from public.push_outbox; set role authenticated;

-- Driver calls; passenger declines.
create temp table k1 as select * from public.start_ride_call((select id from kr));
reset role; grant select on k1 to authenticated;
select t.ok((select status from public.ride_calls where id = (select id from k1)) = 'ringing', 'call is ringing');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1' and title like 'Incoming call%'
             and url = '/passenger/call/' || (select id from k1)), 'passenger told: incoming call');
set role authenticated;
select t.expect_error($$select public.start_ride_call((select id from kr))$$, '%call_in_progress%');
select t.ok(public.can_use_call_channel('call:' || (select id from k1)), 'driver may use the call channel');
select t.expect_error($$select public.answer_ride_call((select id from k1))$$, '%not_your_call%');
select t.as_user('00000000-0000-0000-0000-0000000000d2');
select t.ok(not public.can_use_call_channel('call:' || (select id from k1)), 'another driver may not join the call channel');
select t.ok((select count(*) from public.ride_calls) = 0, 'another driver sees no calls');
select t.expect_error($$select public.end_ride_call((select id from k1))$$, '%not_your_call%');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok(public.can_use_call_channel('call:' || (select id from k1)), 'passenger may use the call channel');
select public.end_ride_call((select id from k1));
select t.ok((select status from public.ride_calls where id = (select id from k1)) = 'declined', 'passenger declined');
select t.ok(not public.can_use_call_channel('call:' || (select id from k1)), 'channel closed after the call');

-- Passenger calls; driver answers; passenger hangs up.
create temp table k2 as select * from public.start_ride_call((select id from kr));
reset role; grant select on k2 to authenticated; set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.answer_ride_call((select id from k2));
select t.ok((select status = 'answered' and answered_at is not null from public.ride_calls where id = (select id from k2)), 'driver answered');
select t.expect_error($$select public.answer_ride_call((select id from k2))$$, '%call_ended%');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.end_ride_call((select id from k2));
select t.ok((select status = 'ended' and ended_at is not null from public.ride_calls where id = (select id from k2)), 'call ended');

-- Nobody answers: missed after 45 s, with a "Missed call" notification.
create temp table k3 as select * from public.start_ride_call((select id from kr));
reset role; grant select on k3 to authenticated;
update public.ride_calls set created_at = now() - interval '50 seconds' where id = (select id from k3);
select t.ok(public.expire_ringing_calls() = 1, 'one unanswered call expired');
select t.ok((select status from public.ride_calls where id = (select id from k3)) = 'missed', 'call missed');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and title = 'Missed call'), 'driver told: missed call');

-- Caller cancels while ringing = missed; connection failure = failed.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
create temp table k4 as select * from public.start_ride_call((select id from kr));
select public.end_ride_call((select id from k4));
reset role; grant select on k4 to authenticated;
select t.ok((select status from public.ride_calls where id = (select id from k4)) = 'missed', 'caller cancelled: missed');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
create temp table k5 as select * from public.start_ride_call((select id from kr));
select public.end_ride_call((select id from k5), true);
reset role;
select t.ok((select status from public.ride_calls where id = (select id from k5)) = 'failed', 'connection failure recorded');

-- After the trip: no new calls.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.driver_arrived((select id from kr));
select public.start_trip((select id from kr));
select public.complete_trip((select id from kr));
select t.expect_error($$select public.start_ride_call((select id from kr))$$, '%call_closed%');
reset role;
\warn 'ride_calls.test.sql: ALL PASSED'
