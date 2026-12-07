-- Lift Me — ride PIN and delivery code.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';
update public.markets set ride_pin_required = true, delivery_code_required = true, cancellation_fee = 0 where code = 'nairobi';
update public.vehicles set ride_type = 'lift' where driver_id = '00000000-0000-0000-0000-0000000000d1';

create or replace function t.book_coded(p_type text, p_details jsonb) returns uuid language plpgsql as $$
declare q public.quotes; r public.rides;
begin
  reset role;
  q := public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null);
  set role authenticated;
  perform t.as_user('00000000-0000-0000-0000-0000000000a1');
  r := public.request_ride(q.id, p_type, 'cash', null, null, p_details);
  perform t.as_user('00000000-0000-0000-0000-0000000000d1');
  perform public.accept_ride(r.id);
  perform public.driver_arrived(r.id);
  reset role;
  return r.id;
end $$;

-- ===================== RIDE PIN =====================
create temp table pr as select t.book_coded('lift', null) as id;
grant select on pr to authenticated;
select t.ok((select start_pin ~ '^[0-9]{4}$' and delivery_code is null from public.ride_secrets where ride_id = (select id from pr)), 'ride got a 4-digit PIN (no delivery code)');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((select count(*) from public.ride_secrets where ride_id = (select id from pr)) = 1, 'passenger can read their PIN');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from public.ride_secrets) = 0, 'driver cannot read the PIN');
select t.expect_error($$select public.start_trip((select id from pr))$$, '%ride_pin_needed%');
select t.ok((public.start_trip_with_pin((select id from pr), '0000x') ->> 'ok')::boolean is false
            or (select start_pin from public.ride_secrets where ride_id = (select id from pr)) = '0000', 'wrong PIN refused');
reset role;
create temp table pin as select start_pin from public.ride_secrets where ride_id = (select id from pr);
grant select on pin to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((public.start_trip_with_pin((select id from pr), (select start_pin from pin)) ->> 'ok')::boolean, 'right PIN starts the trip');
reset role;
select t.ok((select status from public.rides where id = (select id from pr)) = 'in_progress', 'trip in progress');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.complete_trip((select id from pr));
reset role;
select t.ok((select status from public.rides where id = (select id from pr)) = 'completed', 'normal ride completes without a code');

-- Ten wrong tries lock the PIN.
create temp table pr2 as select t.book_coded('lift', null) as id;
grant select on pr2 to authenticated;
update public.ride_secrets set start_pin = '1234' where ride_id = (select id from pr2);
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.start_trip_with_pin((select id from pr2), '9999') from generate_series(1, 10);
select t.ok((public.start_trip_with_pin((select id from pr2), '1234') ->> 'reason') = 'too_many_attempts', 'locked after 10 wrong tries, even with the right PIN');
reset role;
update public.rides set status = 'cancelled' where id = (select id from pr2);

-- Switched off for a country: start without a PIN.
update public.markets set ride_pin_required = false where code = 'nairobi';
create temp table pr3 as select t.book_coded('lift', null) as id;
grant select on pr3 to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.start_trip((select id from pr3));
select public.complete_trip((select id from pr3));
reset role;
select t.ok((select status from public.rides where id = (select id from pr3)) = 'completed', 'PIN off: start and complete as before');
update public.markets set ride_pin_required = true where code = 'nairobi';

-- ===================== PACKAGE DELIVERY: PIN + photos + GPS + receiver code =====================
create temp table dr as select t.book_coded('parcel_car', '{"receiver_name":"Mary","receiver_phone":"0712345678","item":"Docs"}') as id;
grant select on dr to authenticated;
create temp table dsec as select * from public.ride_secrets where ride_id = (select id from dr);
grant select on dsec to authenticated;
select t.ok((select delivery_code ~ '^[0-9]{4}$' from dsec), 'delivery got a receiver code');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.start_trip_with_pin((select id from dr), (select start_pin from dsec))$$, '%pickup_proof_needed%');
select t.expect_error($$select public.start_trip((select id from dr))$$, '%pickup_proof_needed%');
select t.ok((public.confirm_pickup((select id from dr), (select id from dr)::text || '/pickup-1.jpg', false, (select start_pin from dsec)) ->> 'reason') = 'photo_needed', 'pickup refused without a photo');
-- The courier uploads the photo into the ride's folder (storage rules allow only the ride's courier).
insert into storage.objects (bucket_id, name) values ('delivery-proofs', (select id from dr)::text || '/pickup-1.jpg');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$insert into storage.objects (bucket_id, name) values ('delivery-proofs', (select id from dr)::text || '/pickup-2.jpg')$$, '%row-level security%');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((public.confirm_pickup((select id from dr), (select id from dr)::text || '/pickup-1.jpg', false, (select start_pin from dsec), -1.40, 36.90) ->> 'reason') = 'too_far', 'pickup refused when the courier is far away');
select t.ok((public.confirm_pickup((select id from dr), (select id from dr)::text || '/pickup-1.jpg', false, '0000x') ->> 'reason') = 'wrong_pin', 'package pickup still needs the PIN');
select t.ok((public.confirm_pickup((select id from dr), (select id from dr)::text || '/pickup-1.jpg', false, (select start_pin from dsec)) ->> 'ok')::boolean, 'photo + GPS + PIN: picked up');
reset role;
select t.ok((select status from public.rides where id = (select id from dr)) = 'in_progress', 'package on the way');
select t.ok((select distance_m < 400 and code_used from public.delivery_proofs where ride_id = (select id from dr) and kind = 'pickup'), 'pickup proof saved with GPS distance');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1' and title = 'Parcel picked up 📦'), 'sender told it was picked up');
-- Courier is now at the drop-off.
update public.driver_locations set location = public.make_point(-1.30, 36.79), updated_at = now() where driver_id = '00000000-0000-0000-0000-0000000000d1';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
insert into storage.objects (bucket_id, name) values ('delivery-proofs', (select id from dr)::text || '/dropoff-1.jpg');
select t.expect_error($$select public.complete_trip((select id from dr))$$, '%dropoff_proof_needed%');
select t.expect_error($$select public.complete_delivery((select id from dr), (select delivery_code from dsec))$$, '%dropoff_proof_needed%');
select t.ok((public.confirm_dropoff((select id from dr), (select id from dr)::text || '/pickup-1.jpg', (select delivery_code from dsec)) ->> 'reason') = 'photo_needed', 'the pickup photo does not count for drop-off');
select t.ok((public.confirm_dropoff((select id from dr), (select id from dr)::text || '/dropoff-1.jpg', case when (select delivery_code from dsec) = '0000' then '1111' else '0000' end) ->> 'reason') = 'wrong_code', 'wrong delivery code refused');
select t.ok((public.confirm_dropoff((select id from dr), (select id from dr)::text || '/dropoff-1.jpg', (select delivery_code from dsec)) ->> 'ok')::boolean, 'photo + GPS + code completes the delivery');
reset role;
select t.ok((select status = 'completed' and driver_earnings is not null from public.rides where id = (select id from dr)), 'delivery completed with earnings');
select t.ok((select count(*) from public.delivery_proofs where ride_id = (select id from dr)) = 2, 'two proofs: pickup and drop-off');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((select count(*) from public.delivery_proofs where ride_id = (select id from dr)) = 2, 'sender sees both proofs');
select t.ok((select count(*) from storage.objects where bucket_id = 'delivery-proofs' and name like (select id from dr)::text || '/%') = 2, 'sender can open both photos');
select t.as_user('00000000-0000-0000-0000-0000000000a2');
select t.ok((select count(*) from public.delivery_proofs) = 0, 'other people see no proofs');
select t.ok((select count(*) from storage.objects where bucket_id = 'delivery-proofs') = 0, 'other people see no proof photos');
reset role;
select t.expect_error($$select public.complete_trip_unchecked((select id from dr))$$, '%');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.complete_trip_unchecked((select id from dr))$$, '%permission denied%');
reset role;

-- ===================== FOOD DELIVERY =====================
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now() where driver_id = '00000000-0000-0000-0000-0000000000d1';
create temp table fr as select t.book_coded('food_car', '{"place_name":"Java House Kimathi","order_ref":"A-1042","items":"2 burgers","prepaid":true}') as id;
grant select on fr to authenticated;
create temp table fsec as select * from public.ride_secrets where ride_id = (select id from fr);
grant select on fsec to authenticated;
select t.ok((select service = 'food' and service_details ->> 'order_ref' = 'A-1042' from public.rides where id = (select id from fr)), 'food order booked with its order number');
select t.ok((select delivery_code ~ '^[0-9]{4}$' from fsec), 'food order got a receiver code');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1' and title = 'Courier at Java House Kimathi'), 'customer told the courier is at the restaurant');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
insert into storage.objects (bucket_id, name) values ('delivery-proofs', (select id from fr)::text || '/pickup-1.jpg');
select t.ok((public.confirm_pickup((select id from fr), (select id from fr)::text || '/pickup-1.jpg', false) ->> 'reason') = 'not_sealed', 'food pickup needs a sealed bag');
select t.ok((public.confirm_pickup((select id from fr), (select id from fr)::text || '/pickup-1.jpg', true) ->> 'ok')::boolean, 'food picked up without the customer''s PIN (they are not at the restaurant)');
reset role;
update public.driver_locations set location = public.make_point(-1.30, 36.79), updated_at = now() where driver_id = '00000000-0000-0000-0000-0000000000d1';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
insert into storage.objects (bucket_id, name) values ('delivery-proofs', (select id from fr)::text || '/dropoff-1.jpg');
select t.ok((public.confirm_dropoff((select id from fr), (select id from fr)::text || '/dropoff-1.jpg', null) ->> 'reason') = 'wrong_code', 'food hand-over needs the code');
select t.ok((public.confirm_dropoff((select id from fr), (select id from fr)::text || '/dropoff-1.jpg', (select delivery_code from fsec)) ->> 'ok')::boolean, 'food delivered');
reset role;
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1' and title = 'Delivered ✅'), 'customer told it was delivered');

-- Leave at the door: no code, the photo is the proof.
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now() where driver_id = '00000000-0000-0000-0000-0000000000d1';
create temp table fd as select t.book_coded('food_car', '{"place_name":"Artcaffe","order_ref":"77","prepaid":true,"leave_at_door":true}') as id;
grant select on fd to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
insert into storage.objects (bucket_id, name) values ('delivery-proofs', (select id from fd)::text || '/pickup-1.jpg');
select public.confirm_pickup((select id from fd), (select id from fd)::text || '/pickup-1.jpg', true);
insert into storage.objects (bucket_id, name) values ('delivery-proofs', (select id from fd)::text || '/dropoff-1.jpg');
select t.ok((public.confirm_dropoff((select id from fd), (select id from fd)::text || '/dropoff-1.jpg', null, -1.30, 36.79) ->> 'ok')::boolean, 'left at the door: photo + GPS, no code');
reset role;
select t.ok((select not code_used from public.delivery_proofs where ride_id = (select id from fd) and kind = 'dropoff'), 'proof says no code was used');

-- Ordinary rides can't use the delivery steps.
create temp table nr as select t.book_coded('lift', null) as id;
grant select on nr to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.confirm_pickup((select id from nr), 'x', true)$$, '%transition_not_allowed%');
reset role;
update public.rides set status = 'cancelled' where id = (select id from nr);
\warn 'ride_codes.test.sql: ALL PASSED'
