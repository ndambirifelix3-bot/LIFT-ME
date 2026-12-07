-- Lift Me — services: package delivery, airport cabs, towing, group hire; saved places.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.markets set cancellation_fee = 0, referral_friend_percent = 0 where code = 'nairobi';

-- Catalogue and matching.
select t.ok((select count(*) from public.pricing where service <> 'ride') = 9, 'nine service types (incl. food)');
select t.ok(public.vehicle_can_take('boda', 'food_boda') and public.vehicle_can_take('lift_mini', 'food_car') and not public.vehicle_can_take('boda', 'food_car'), 'bodas and cars carry food');
select t.ok(public.vehicle_can_take('boda', 'parcel_boda') and public.vehicle_can_take('boda_electric', 'parcel_boda'), 'bodas carry small parcels');
select t.ok(public.vehicle_can_take('lift_mini', 'parcel_car') and not public.vehicle_can_take('boda', 'parcel_car'), 'cars carry bigger parcels, bodas don''t');
select t.ok(public.vehicle_can_take('lift', 'airport_cab') and not public.vehicle_can_take('lift_mini', 'airport_cab'), 'airport cab: Lift and up, not Mini');
select t.ok(public.vehicle_can_take('lift_xl', 'airport_xl') and not public.vehicle_can_take('lift', 'airport_xl'), 'airport XL: XL only');
select t.ok(public.vehicle_can_take('tow_truck', 'tow_truck') and not public.vehicle_can_take('lift_xl', 'tow_truck'), 'only tow trucks tow');
select t.ok(public.vehicle_can_take('shuttle_bus', 'shuttle_van') and not public.vehicle_can_take('shuttle_van', 'shuttle_bus'), 'a bus can do a van job, not the other way');
select t.ok(not public.vehicle_can_take('tow_truck', 'lift'), 'tow trucks get no passenger rides');

create temp table sq as select * from public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.3192, 36.9278, 'JKIA', 18000, 1500, null);
select t.ok(exists (select 1 from jsonb_array_elements((select options from sq)) o where o ->> 'ride_type' = 'tow_truck' and o ->> 'service' = 'towing'), 'quote options carry their service');

create or replace function t.book_service(p_type text, p_details jsonb) returns public.rides language plpgsql as $$
declare q public.quotes; r public.rides;
begin
  reset role;
  update public.rides set status = 'cancelled' where passenger_id = '00000000-0000-0000-0000-0000000000a1' and status in ('searching', 'accepted', 'arrived', 'in_progress');
  q := public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.3192, 36.9278, 'JKIA', 18000, 1500, null);
  set role authenticated;
  perform t.as_user('00000000-0000-0000-0000-0000000000a1');
  r := public.request_ride(q.id, p_type, 'cash', null, null, p_details);
  reset role;
  return r;
end $$;

-- Package delivery
select t.expect_error($$select t.book_service('parcel_boda', '{"receiver_name":"Mary"}')$$, '%details_receiver_phone%');
select t.expect_error($$select t.book_service('parcel_boda', '{"receiver_name":"Mary","receiver_phone":"0712 345 678"}')$$, '%details_item%');
create temp table d1 as select * from t.book_service('parcel_boda', '{"receiver_name":" Mary ","receiver_phone":"0712 345 678","item":"Documents","hack":"x"}');
select t.ok((select service = 'delivery' and service_details = '{"receiver_name":"Mary","receiver_phone":"0712345678","item":"Documents"}'::jsonb from d1), 'delivery details cleaned and kept');

-- Food delivery (courier: the customer already paid the restaurant)
select t.expect_error($$select t.book_service('food_boda', '{"order_ref":"12"}')$$, '%details_place_name%');
select t.expect_error($$select t.book_service('food_boda', '{"place_name":"KFC Moi Ave"}')$$, '%details_order_ref%');
select t.expect_error($$select t.book_service('food_boda', '{"place_name":"KFC Moi Ave","order_ref":"12"}')$$, '%details_food_not_prepaid%');
select t.expect_error($$select t.book_service('food_boda', '{"place_name":"KFC","order_ref":"12","prepaid":true,"receiver_phone":"12"}')$$, '%details_receiver_phone%');
create temp table f1 as select * from t.book_service('food_boda', '{"place_name":" KFC Moi Ave ","order_ref":"#12","prepaid":true,"leave_at_door":false,"items":"Bucket","x":1}');
select t.ok((select service = 'food' and service_details = '{"place_name":"KFC Moi Ave","order_ref":"#12","prepaid":true,"items":"Bucket"}'::jsonb from f1), 'food details cleaned and kept');

-- Airport
select t.expect_error($$select t.book_service('airport_cab', '{"direction":"to","airport":"XXX"}')$$, '%details_airport%');
select t.expect_error($$select t.book_service('airport_cab', '{"direction":"to","airport":"IND"}')$$, '%details_airport%');
select t.expect_error($$select t.book_service('airport_cab', '{"direction":"to","airport":"NBO","luggage":"lots"}')$$, '%details_invalid%');
create temp table a1 as select * from t.book_service('airport_cab', '{"direction":"to","airport":"NBO","flight":"kq 100","luggage":2}');
select t.ok((select service_details ->> 'flight' = 'KQ100' and (service_details ->> 'luggage')::int = 2 from a1), 'airport: flight tidied, luggage kept');

-- Towing
select t.expect_error($$select t.book_service('tow_truck', '{"vehicle":"Toyota Probox"}')$$, '%details_problem%');
create temp table w1 as select * from t.book_service('tow_truck', '{"vehicle":"Toyota Probox","plate":"kda 123a","problem":"Engine won''t start"}');
select t.ok((select service = 'towing' and service_details ->> 'plate' = 'KDA 123A' from w1), 'towing details kept');

-- Group hire
select t.expect_error($$select t.book_service('shuttle_van', '{"passengers":20}')$$, '%details_passengers%');
create temp table g1 as select * from t.book_service('shuttle_van', '{"passengers":12,"notes":"Wedding guests"}');
select t.ok((select service = 'group' and (service_details ->> 'passengers')::int = 12 from g1), 'group hire: 12 passengers in a 14-seater');

-- Ordinary rides need nothing extra.
create temp table r1 as select * from t.book_service('lift', null);
select t.ok((select service = 'ride' and service_details = '{}'::jsonb from r1), 'normal ride unchanged');

-- Airports and saved places.
set role anon;
select t.as_user(null);
select t.ok((select count(*) from public.airports where market_code = 'nairobi') >= 2, 'anyone can read the airports list');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
insert into public.saved_places (kind, label, address, lat, lng) values ('home', 'Home', 'Kilimani, Nairobi', -1.29, 36.78);
select t.expect_error($$insert into public.saved_places (kind, label, address, lat, lng) values ('home', 'Home 2', 'Elsewhere', -1.3, 36.8)$$, '%saved_places_one_home_work%');
select t.expect_error($$insert into public.saved_places (user_id, kind, label, address, lat, lng) values ('00000000-0000-0000-0000-0000000000d1', 'work', 'Work', 'X', -1.3, 36.8)$$, '%row-level security%');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from public.saved_places) = 0, 'others can''t see my saved places');
reset role;
update public.rides set status = 'cancelled' where status in ('searching', 'accepted', 'arrived', 'in_progress');
\warn 'services.test.sql: ALL PASSED'
