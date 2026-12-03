-- Lift Me — fraud checks for the admin.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
-- Five quick completed trips between a1 and d1 (copies of an existing ride, so all columns are valid).
create temp table base as select * from public.rides where status = 'completed' and driver_id = '00000000-0000-0000-0000-0000000000d1' limit 1;
insert into public.rides (passenger_id, driver_id, market_code, ride_type, status, pickup, pickup_lat, pickup_lng, pickup_address,
                          dropoff, dropoff_lat, dropoff_lng, dropoff_address, distance_m, duration_s, fare, currency, payment_method,
                          requested_at, accepted_at, started_at, completed_at, search_expires_at)
select '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d1', b.market_code, b.ride_type, 'completed',
       b.pickup, b.pickup_lat, b.pickup_lng, b.pickup_address, b.dropoff, b.dropoff_lat, b.dropoff_lng, b.dropoff_address,
       200, 60, b.fare, b.currency, 'cash', now() - interval '1 hour', now() - interval '59 minutes',
       now() - interval '50 minutes', now() - interval '49 minutes', now()
  from base b, generate_series(1, 5);

set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select * from public.admin_fraud_flags()$$, '%admin_only%');
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.ok(exists (select 1 from public.admin_fraud_flags('nairobi', 30)
                     where kind = 'pair_repeat' and driver_id = '00000000-0000-0000-0000-0000000000d1'
                       and passenger_id = '00000000-0000-0000-0000-0000000000a1'), 'repeat pair flagged');
select t.ok(exists (select 1 from public.admin_fraud_flags('nairobi', 30)
                     where kind = 'short_trips' and driver_id = '00000000-0000-0000-0000-0000000000d1' and severity in ('medium', 'high')), 'short trips flagged');
select t.ok(not exists (select 1 from public.admin_fraud_flags('indianapolis', 30) where driver_id = '00000000-0000-0000-0000-0000000000d1'), 'other market clean');
select t.ok(exists (select 1 from public.admin_fraud_flags(null, 30) where driver_name is not null), 'names filled in');
reset role;
delete from public.rides where distance_m = 200 and duration_s = 60 and passenger_id = '00000000-0000-0000-0000-0000000000a1';
select 'fraud: ok' as result;
