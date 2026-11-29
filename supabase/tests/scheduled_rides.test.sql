-- Lift Me — scheduled rides (book for later).
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';
update public.markets set cancellation_fee = 0 where code = 'nairobi';

create or replace function t.book_at(p_at timestamptz) returns uuid language plpgsql as $$
declare q public.quotes; r public.rides;
begin
  reset role;
  q := public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null);
  set role authenticated;
  perform t.as_user('00000000-0000-0000-0000-0000000000a1');
  r := public.request_ride(q.id, 'lift', 'cash', null, p_at);
  reset role;
  return r.id;
end $$;

select t.expect_error($$select t.book_at(now() + interval '10 minutes')$$, '%schedule_too_soon%');
select t.expect_error($$select t.book_at(now() + interval '8 days')$$, '%schedule_too_far%');

create temp table s1 as select t.book_at(now() + interval '2 hours') as id;
select t.ok((select status = 'scheduled' and fare > 0 from public.rides where id = (select id from s1)), 'booked for later: waiting as scheduled, price fixed');
select t.ok((select count(*) from public.ride_offers where ride_id = (select id from s1)) = 0, 'no driver is bothered yet');
create temp table s2 as select t.book_at(now() + interval '3 hours') as id;
create temp table s3 as select t.book_at(now() + interval '4 hours') as id;
select t.expect_error($$select t.book_at(now() + interval '5 hours')$$, '%too_many_scheduled%');
grant select on s1, s2, s3 to authenticated;

-- A booking for later doesn't stop a ride now.
create temp table nowride as select t.book_at(null) as id;
select t.ok((select status from public.rides where id = (select id from nowride)) = 'searching', 'can still ride now while a booking waits');
update public.rides set status = 'cancelled' where id = (select id from nowride);

-- Reminder an hour before (booked well ahead).
delete from public.push_outbox;
update public.rides set requested_at = now() - interval '1 day', scheduled_for = now() + interval '50 minutes' where id = (select id from s1);
select public.scheduled_rides_tick();
select t.ok((select scheduled_reminded_at is not null and status = 'scheduled' from public.rides where id = (select id from s1)), 'reminded, still scheduled');
select t.ok(exists (select 1 from public.push_outbox where title like 'Your ride is coming up%'), 'reminder push sent');
select public.scheduled_rides_tick();
select t.ok((select count(*) from public.push_outbox where title like 'Your ride is coming up%') = 1, 'reminded only once');

-- 15 minutes before: the search starts and nearby drivers get the request.
update public.rides set scheduled_for = now() + interval '12 minutes' where id = (select id from s1);
select t.ok(public.scheduled_rides_tick() = 1, 'one ride started');
select t.ok((select status = 'searching' and search_expires_at >= now() + interval '16 minutes' from public.rides where id = (select id from s1)), 'searching until after the pickup time');
select t.ok((select count(*) from public.ride_offers where ride_id = (select id from s1) and driver_id = '00000000-0000-0000-0000-0000000000d1') = 1, 'nearby driver offered');
select t.ok(exists (select 1 from public.push_outbox where title = 'Finding your driver'), 'passenger told the search started');
select t.ok(exists (select 1 from public.push_outbox where title like 'Booked ride: pickup %'), 'driver sees it is a booked ride with the time');

-- Free cancel while scheduled.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.cancel_ride((select id from s2), 'plans changed');
select t.ok((select status = 'cancelled' and coalesce(cancellation_fee, 0) = 0 from public.rides where id = (select id from s2)), 'scheduled ride cancelled for free');
-- Someone else can't cancel it.
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.cancel_ride((select id from s3))$$, '%not_your_ride%');
reset role;

-- Due while still on another trip (s1 is searching): closed and the passenger told.
update public.rides set scheduled_for = now() + interval '5 minutes' where id = (select id from s3);
select public.scheduled_rides_tick();
select t.ok((select status = 'no_driver_found' and cancel_reason = 'passenger_on_another_trip' from public.rides where id = (select id from s3)), 'overlapping booking closed');
select t.ok(exists (select 1 from public.push_outbox where title = 'No driver for your booked ride'), 'passenger told');

-- No driver accepts in time.
update public.rides set search_expires_at = now() - interval '1 second' where id = (select id from s1);
select public.expire_searching_rides();
select t.ok((select status from public.rides where id = (select id from s1)) = 'no_driver_found', 'search ended without a driver');

reset role;
\warn 'scheduled_rides.test.sql: ALL PASSED'
