-- Lift Me — tips: rider tips after a finished trip; all of it goes to the driver once paid.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';
update public.markets set cancellation_fee = 0, referral_friend_percent = 0, ride_pin_required = false, surge_enabled = false,
       tip_presets = '{50,100,200}' where code = 'nairobi';

create temp table tq as select id from public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null);
grant select on tq to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table tr as select id from public.request_ride((select id from tq), 'lift', 'cash');
reset role; grant select on tr to authenticated; set role authenticated;

-- Not finished: no tip.
select t.expect_error($$select public.create_tip((select id from tr), 100, 'mpesa')$$, '%tip_trip_not_finished%');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.accept_ride((select id from tr));
select public.driver_arrived((select id from tr));
select public.start_trip((select id from tr));
select public.complete_trip((select id from tr));
-- The driver can't tip their own trip.
select t.expect_error($$select public.create_tip((select id from tr), 100, 'mpesa')$$, '%not_your_ride%');

select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.create_tip((select id from tr), 0, 'mpesa')$$, '%tip_bad_amount%');
select t.expect_error($$select public.create_tip((select id from tr), 1000000, 'mpesa')$$, '%tip_bad_amount%');
select t.expect_error($$select public.create_tip((select id from tr), 100, 'card')$$, '%payment_method_not_available%');
select t.expect_error($$select public.create_tip((select id from tr), 100, 'cash')$$, '%payment_method_not_available%');
create temp table tt as select id from public.create_tip((select id from tr), 100, 'mpesa');
reset role; grant select on tt to authenticated; set role authenticated;
select t.ok((select status::text from public.ride_tips where id = (select id from tt)) = 'pending', 'tip waiting for M-Pesa');
-- A second tap straight away is refused while the first prompt is fresh.
select t.expect_error($$select public.create_tip((select id from tr), 100, 'mpesa')$$, '%payment_in_progress%');
select t.expect_error($$update public.ride_tips set status = 'paid'$$, '%permission denied%');

-- Only the rider and the driver see it.
select t.as_user('00000000-0000-0000-0000-0000000000d2');
select t.ok((select count(*) from public.ride_tips) = 0, 'other driver sees no tips');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from public.ride_tips where ride_id = (select id from tr)) = 1, 'driver sees the tip');

-- M-Pesa confirms: driver credited in full, once, and told.
reset role;
delete from public.push_outbox;
create temp table bal as select wallet_balance as b from public.drivers where id = '00000000-0000-0000-0000-0000000000d1';
update public.ride_tips set status = 'paid', mpesa_receipt = 'TIPTEST01', paid_at = now() where id = (select id from tt);
update public.ride_tips set status = 'paid', updated_at = now() where id = (select id from tt);
select t.ok((select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1') = (select b from bal) + 100, 'driver gets all 100');
select t.ok((select count(*) from public.driver_ledger where ride_id = (select id from tr) and kind = 'tip') = 1, 'one tip entry');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and title like 'You got a tip%' and body like '%KES 100%'), 'driver told');

-- Already tipped.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.create_tip((select id from tr), 50, 'mpesa')$$, '%tip_already_paid%');

-- Too late after 3 days; off when the market has no amounts.
reset role;
update public.rides set completed_at = now() - interval '4 days' where id = (select id from tr);
delete from public.ride_tips where ride_id = (select id from tr);
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.create_tip((select id from tr), 50, 'mpesa')$$, '%tip_too_late%');
reset role;
update public.rides set completed_at = now() where id = (select id from tr);
update public.markets set tip_presets = '{}' where code = 'nairobi';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.create_tip((select id from tr), 50, 'mpesa')$$, '%tips_not_available%');
reset role;
update public.markets set tip_presets = '{50,100,200}' where code = 'nairobi';
select 'tips: ok' as result;
