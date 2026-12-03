-- Lift Me — busy-time pricing (surge).
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';
update public.markets set cancellation_fee = 0, referral_friend_percent = 0, surge_enabled = false where code = 'nairobi';
update public.quotes set created_at = now() - interval '1 hour';  -- start from a quiet moment

create or replace function t.q(p_user uuid) returns public.quotes language sql as $$
  select public.create_quote(p_user, -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null) $$;
create or replace function t.opt(p_quote uuid, p_type text, p_key text) returns text language sql security definer as $$
  select o ->> p_key from public.quotes q, jsonb_array_elements(q.options) o where q.id = p_quote and o ->> 'ride_type' = p_type $$;
grant usage on schema t to authenticated;
grant execute on function t.opt(uuid, text, text) to authenticated;

-- Off: normal prices, even when busy.
select t.q('00000000-0000-0000-0000-0000000000a2');
select t.q('00000000-0000-0000-0000-0000000000ad');
select t.ok(t.opt((t.q('00000000-0000-0000-0000-0000000000a1')).id, 'lift', 'surge')::numeric = 1.0, 'switched off: no busy-time price');

-- On: 3 people asking, 1 free driver → 3 per driver → 1.4×.
update public.markets set surge_enabled = true, surge_max = 1.6, surge_min_demand = 3 where code = 'nairobi';
create temp table bq as select * from t.q('00000000-0000-0000-0000-0000000000a1');
select t.ok(t.opt((select id from bq), 'lift', 'surge')::numeric = 1.4, 'busy: 1.4x');
select t.ok(t.opt((select id from bq), 'lift', 'fare')::integer = round(t.opt((select id from bq), 'lift', 'base_fare')::integer * 1.4),
            'fare = normal fare x 1.4');

-- Quiet: fewer people than the minimum → normal.
update public.markets set surge_min_demand = 4 where code = 'nairobi';
select t.ok(t.opt((t.q('00000000-0000-0000-0000-0000000000a1')).id, 'lift', 'surge')::numeric = 1.0, 'not enough people asking: normal');
-- Enough free drivers → normal.
update public.markets set surge_min_demand = 3 where code = 'nairobi';
update public.drivers set is_online = true where id = '00000000-0000-0000-0000-0000000000d2';
update public.driver_locations set location = public.make_point(-1.2868, 36.8175), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d2';
select t.ok(t.opt((t.q('00000000-0000-0000-0000-0000000000a1')).id, 'lift', 'surge')::numeric = 1.0, '2 drivers for 3 people: normal');
update public.drivers set is_online = false where id = '00000000-0000-0000-0000-0000000000d2';
-- Cap.
update public.markets set surge_max = 1.2 where code = 'nairobi';
select t.ok(t.opt((t.q('00000000-0000-0000-0000-0000000000a1')).id, 'lift', 'surge')::numeric = 1.2, 'never above the cap');
update public.markets set surge_max = 1.6 where code = 'nairobi';

-- Booking now pays the busy price; booking for later pays the normal fare.
create temp table bq2 as select * from t.q('00000000-0000-0000-0000-0000000000a1');
grant select on bq2 to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table br as select * from public.request_ride((select id from bq2), 'lift', 'cash');
select t.ok((select surge_multiplier = 1.4 and fare = t.opt((select id from bq2), 'lift', 'fare')::integer from br), 'ride now: busy price kept on the ride');
select public.cancel_ride((select id from br), 'test');
reset role;
create temp table bq3 as select * from t.q('00000000-0000-0000-0000-0000000000a1');
grant select on bq3 to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table bs as select * from public.request_ride((select id from bq3), 'lift', 'cash', null, now() + interval '2 hours');
select t.ok((select surge_multiplier = 1.0 and fare = t.opt((select id from bq3), 'lift', 'base_fare')::integer from bs), 'scheduled ride: normal fare');
select public.cancel_ride((select id from bs), 'test');
select t.expect_error($$select public.surge_multiplier('nairobi', public.make_point(-1.28, 36.81), 'lift', auth.uid())$$, '%permission denied%');
reset role;
update public.markets set surge_enabled = false where code = 'nairobi';
\warn 'busy_pricing.test.sql: ALL PASSED'
