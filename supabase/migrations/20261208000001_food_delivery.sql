-- Lift Me — food delivery (courier) and proof of pickup / drop-off for every delivery.
--
-- Food delivery is a courier service: the customer orders and PAYS the restaurant, hotel or shop
-- themselves, then books Lift Me to collect it. Lift Me charges only the delivery fee.
--   ride types  food_boda (Kenya) and food_car (both countries); done by ordinary bodas and cars.
--   details     place_name, order_ref (order number or name), items, prepaid = true,
--               optional receiver name/phone, leave_at_door, notes.
--
-- Proof, so fewer "my order never came" complaints (food AND package deliveries):
--   1. Pickup:  the courier must take a photo of the order, be within 400 m of the pickup (GPS), and,
--               for food, confirm the bag is sealed. Package pickups still need the sender's PIN.
--   2. Drop-off: a second photo, GPS within 400 m of the drop-off, and the receiver's 4-digit code
--               (food left at the door skips the code: the photo is the proof).
--   3. Photos, GPS distance and times are saved in delivery_proofs; the customer and admins see them.
-- The old start/complete functions refuse deliveries, so these steps cannot be skipped.

-- ---------------------------------------------------------------------------
-- Service + ride types
-- ---------------------------------------------------------------------------
alter table public.pricing drop constraint if exists pricing_service_check;
alter table public.pricing add constraint pricing_service_check
  check (service in ('ride', 'delivery', 'food', 'airport', 'towing', 'group'));

insert into public.pricing (ride_type, display_name, description, seats, tier, sort_order,
                            vehicle_kind, is_electric, can_take, countries, service, driver_selectable) values
  ('food_boda', 'Food by Boda', 'Hot food fast from any restaurant or hotel', 0, 1, 15, 'motorcycle', false, '{food_boda}', '{ke}', 'food', false),
  ('food_car',  'Food by Car',  'Big orders, catering and shopping',          0, 1, 16, 'car',        false, '{food_car}',  null,   'food', false)
on conflict (ride_type) do nothing;

update public.pricing set can_take = array_append(can_take, 'food_boda') where ride_type in ('boda', 'boda_electric') and not ('food_boda' = any (can_take));
update public.pricing set can_take = array_append(can_take, 'food_car')  where ride_type in ('lift_mini', 'lift', 'lift_xl', 'lift_premium') and not ('food_car' = any (can_take));

-- PLACEHOLDER delivery fees (change in Admin → Pricing). Kenya 12% commission like every Kenyan type.
insert into public.market_prices (market_code, ride_type, base_fare, per_distance, per_minute, minimum_fare, commission_percent)
select v.market, v.ride_type, v.base, v.per_km, v.per_min, v.min, v.pct
  from (values
    ('nairobi',      'food_boda',  70,  25,  2, 120, 12),
    ('nairobi',      'food_car',  150,  40,  3, 250, 12),
    ('indianapolis', 'food_car',  400, 120, 20, 800, 20)
  ) as v(market, ride_type, base, per_km, per_min, min, pct)
 where exists (select 1 from public.markets where code = v.market)
on conflict (market_code, ride_type) do nothing;

-- ---------------------------------------------------------------------------
-- Details: food branch (everything else unchanged)
-- ---------------------------------------------------------------------------
create or replace function public.clean_service_details(p_service text, p_details jsonb, p_seats integer, p_market text)
returns jsonb
language plpgsql stable set search_path = public, pg_temp
as $$
declare d jsonb := coalesce(p_details, '{}'::jsonb); v_n integer; v_txt text;
begin
  if jsonb_typeof(d) <> 'object' then raise exception 'details_invalid'; end if;
  if p_service = 'delivery' then
    if char_length(trim(coalesce(d ->> 'receiver_name', ''))) not between 1 and 80 then raise exception 'details_receiver_name'; end if;
    if regexp_replace(coalesce(d ->> 'receiver_phone', ''), '[^0-9+]', '', 'g') !~ '^\+?[0-9]{7,15}$' then raise exception 'details_receiver_phone'; end if;
    if char_length(trim(coalesce(d ->> 'item', ''))) not between 1 and 120 then raise exception 'details_item'; end if;
    return jsonb_strip_nulls(jsonb_build_object(
      'receiver_name', trim(d ->> 'receiver_name'),
      'receiver_phone', regexp_replace(d ->> 'receiver_phone', '[^0-9+]', '', 'g'),
      'item', trim(d ->> 'item'),
      'notes', nullif(left(trim(coalesce(d ->> 'notes', '')), 200), '')));
  elsif p_service = 'food' then
    if char_length(trim(coalesce(d ->> 'place_name', ''))) not between 1 and 80 then raise exception 'details_place_name'; end if;
    if char_length(trim(coalesce(d ->> 'order_ref', ''))) not between 1 and 40 then raise exception 'details_order_ref'; end if;
    if coalesce(d ->> 'prepaid', '') <> 'true' then raise exception 'details_food_not_prepaid'; end if;
    if coalesce(d ->> 'leave_at_door', 'false') not in ('true', 'false') then raise exception 'details_invalid'; end if;
    v_txt := regexp_replace(coalesce(d ->> 'receiver_phone', ''), '[^0-9+]', '', 'g');
    if v_txt <> '' and v_txt !~ '^\+?[0-9]{7,15}$' then raise exception 'details_receiver_phone'; end if;
    return jsonb_strip_nulls(jsonb_build_object(
      'place_name', trim(d ->> 'place_name'),
      'order_ref', trim(d ->> 'order_ref'),
      'items', nullif(left(trim(coalesce(d ->> 'items', '')), 200), ''),
      'prepaid', true,
      'receiver_name', nullif(left(trim(coalesce(d ->> 'receiver_name', '')), 80), ''),
      'receiver_phone', nullif(v_txt, ''),
      'leave_at_door', case when d ->> 'leave_at_door' = 'true' then true end,
      'notes', nullif(left(trim(coalesce(d ->> 'notes', '')), 200), '')));
  elsif p_service = 'airport' then
    if coalesce(d ->> 'direction', '') not in ('to', 'from') then raise exception 'details_direction'; end if;
    if not exists (select 1 from public.airports where code = d ->> 'airport' and market_code = p_market and is_active) then
      raise exception 'details_airport';
    end if;
    v_txt := upper(regexp_replace(coalesce(d ->> 'flight', ''), '\s', '', 'g'));
    if v_txt <> '' and v_txt !~ '^[A-Z0-9]{2,8}$' then raise exception 'details_flight'; end if;
    v_n := coalesce(nullif(d ->> 'luggage', '')::integer, 0);
    if v_n not between 0 and 12 then raise exception 'details_luggage'; end if;
    return jsonb_strip_nulls(jsonb_build_object('direction', d ->> 'direction', 'airport', d ->> 'airport',
      'flight', nullif(v_txt, ''), 'luggage', v_n, 'notes', nullif(left(trim(coalesce(d ->> 'notes', '')), 200), '')));
  elsif p_service = 'towing' then
    if char_length(trim(coalesce(d ->> 'vehicle', ''))) not between 1 and 80 then raise exception 'details_vehicle'; end if;
    if char_length(trim(coalesce(d ->> 'problem', ''))) not between 1 and 200 then raise exception 'details_problem'; end if;
    return jsonb_strip_nulls(jsonb_build_object('vehicle', trim(d ->> 'vehicle'),
      'plate', nullif(upper(left(trim(coalesce(d ->> 'plate', '')), 15)), ''), 'problem', trim(d ->> 'problem')));
  elsif p_service = 'group' then
    v_n := nullif(d ->> 'passengers', '')::integer;
    if v_n is null or v_n < 1 or v_n > p_seats then raise exception 'details_passengers'; end if;
    return jsonb_strip_nulls(jsonb_build_object('passengers', v_n, 'notes', nullif(left(trim(coalesce(d ->> 'notes', '')), 200), '')));
  end if;
  return '{}'::jsonb;
exception when invalid_text_representation then
  raise exception 'details_invalid';
end $$;

-- ---------------------------------------------------------------------------
-- Codes: food orders get a receiver code too (not needed when left at the door).
-- ---------------------------------------------------------------------------
create or replace function public.is_delivery(r public.rides)
returns boolean language sql immutable set search_path = public, pg_temp
as $$ select r.service in ('delivery', 'food'); $$;

create or replace function public.ride_secrets_create()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into public.ride_secrets (ride_id, passenger_id, start_pin, delivery_code)
  values (new.id, new.passenger_id, public.random_code4(),
          case when new.service in ('delivery', 'food') then public.random_code4() end)
  on conflict (ride_id) do nothing;
  return new;
end $$;

create or replace function public.delivery_code_needed(r public.rides)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select r.service in ('delivery', 'food')
     and not (r.service = 'food' and coalesce((r.service_details ->> 'leave_at_door')::boolean, false))
     and coalesce((select delivery_code_required from public.markets where code = r.market_code), false)
     and exists (select 1 from public.ride_secrets where ride_id = r.id and delivery_code is not null);
$$;

-- ---------------------------------------------------------------------------
-- Proof table + private photo bucket
-- ---------------------------------------------------------------------------
create table public.delivery_proofs (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  kind text not null check (kind in ('pickup', 'dropoff')),
  photo_path text not null,
  lat double precision,
  lng double precision,
  distance_m integer,
  sealed boolean,
  code_used boolean not null default false,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (ride_id, kind)
);
alter table public.delivery_proofs enable row level security;
create policy delivery_proofs_read on public.delivery_proofs for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.rides r where r.id = ride_id and (r.passenger_id = auth.uid() or r.driver_id = auth.uid()))
  );
revoke all on public.delivery_proofs from anon, authenticated;
grant select on public.delivery_proofs to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.delivery_proofs;
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('delivery-proofs', 'delivery-proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Path layout: <ride_id>/<pickup|dropoff>-<timestamp>.<ext>. Only the ride's courier uploads, and only
-- while at the pickup or on the way; nobody can change or delete a proof photo afterwards.
create policy delivery_proofs_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'delivery-proofs'
    and exists (
      select 1 from public.rides r
       where r.id::text = (storage.foldername(name))[1]
         and r.driver_id = (select auth.uid())
         and r.status in ('arrived', 'in_progress')
         and r.service in ('delivery', 'food')
    )
  );

create policy delivery_proofs_view on storage.objects for select to authenticated
  using (
    bucket_id = 'delivery-proofs'
    and (
      (select public.is_admin())
      or exists (
        select 1 from public.rides r
         where r.id::text = (storage.foldername(name))[1]
           and (r.passenger_id = (select auth.uid()) or r.driver_id = (select auth.uid()))
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Pickup / drop-off steps
-- ---------------------------------------------------------------------------
/** Where the courier is: the position the app sends now, else their last live location (10 min). */
create or replace function public.courier_distance(r public.rides, p_kind text, p_lat double precision, p_lng double precision)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare v_here extensions.geography; v_lat double precision := p_lat; v_lng double precision := p_lng;
begin
  if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    select extensions.st_y(location::extensions.geometry), extensions.st_x(location::extensions.geometry)
      into v_lat, v_lng
      from public.driver_locations
     where driver_id = r.driver_id and updated_at > now() - interval '10 minutes';
  end if;
  if v_lat is null then return null; end if;
  v_here := public.make_point(v_lat, v_lng);
  return jsonb_build_object('lat', v_lat, 'lng', v_lng,
    'distance_m', round(extensions.st_distance(v_here, case when p_kind = 'pickup' then r.pickup else r.dropoff end))::integer);
end $$;

create or replace function public.proof_photo_ok(r public.rides, p_kind text, p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select p_path like r.id::text || '/' || p_kind || '-%'
     and exists (select 1 from storage.objects where bucket_id = 'delivery-proofs' and name = p_path);
$$;

/**
 * Courier: collected the order. Needs a photo, GPS near the pickup, a sealed bag (food) and the
 * sender's PIN (packages, when PINs are on). Returns {ok} or {ok:false, reason, ...}.
 */
create or replace function public.confirm_pickup(
  p_ride_id uuid, p_photo_path text, p_sealed boolean default false, p_pin text default null,
  p_lat double precision default null, p_lng double precision default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; s public.ride_secrets; v_at jsonb; v_radius integer := coalesce(public.setting_int('proof_radius_m'), 400);
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid() and status = 'arrived' for update;
  if r.id is null or not public.is_delivery(r) then raise exception 'transition_not_allowed'; end if;
  if not public.proof_photo_ok(r, 'pickup', p_photo_path) then return jsonb_build_object('ok', false, 'reason', 'photo_needed'); end if;
  v_at := public.courier_distance(r, 'pickup', p_lat, p_lng);
  if v_at is null then return jsonb_build_object('ok', false, 'reason', 'no_location'); end if;
  if (v_at ->> 'distance_m')::integer > v_radius then
    return jsonb_build_object('ok', false, 'reason', 'too_far', 'distance_m', (v_at ->> 'distance_m')::integer);
  end if;
  if r.service = 'food' and not coalesce(p_sealed, false) then return jsonb_build_object('ok', false, 'reason', 'not_sealed'); end if;
  if r.service = 'delivery' and public.ride_pin_needed(r) then
    select * into s from public.ride_secrets where ride_id = r.id for update;
    if s.pin_attempts >= 10 then return jsonb_build_object('ok', false, 'reason', 'too_many_attempts', 'attempts_left', 0); end if;
    if coalesce(regexp_replace(p_pin, '\D', '', 'g'), '') <> s.start_pin then
      update public.ride_secrets set pin_attempts = pin_attempts + 1 where ride_id = r.id;
      return jsonb_build_object('ok', false, 'reason', 'wrong_pin', 'attempts_left', 9 - s.pin_attempts);
    end if;
  end if;
  insert into public.delivery_proofs (ride_id, kind, photo_path, lat, lng, distance_m, sealed, code_used, created_by)
  values (r.id, 'pickup', p_photo_path, (v_at ->> 'lat')::double precision, (v_at ->> 'lng')::double precision,
          (v_at ->> 'distance_m')::integer, case when r.service = 'food' then true end, r.service = 'delivery', auth.uid())
  on conflict (ride_id, kind) do update
    set photo_path = excluded.photo_path, lat = excluded.lat, lng = excluded.lng, distance_m = excluded.distance_m,
        sealed = excluded.sealed, code_used = excluded.code_used, created_at = now();
  perform public.driver_step(p_ride_id, 'arrived', 'in_progress');
  return jsonb_build_object('ok', true);
end $$;

/** Courier: handed over. Needs a photo, GPS near the drop-off and the receiver's code (unless left at the door). */
create or replace function public.confirm_dropoff(
  p_ride_id uuid, p_photo_path text, p_code text default null,
  p_lat double precision default null, p_lng double precision default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; s public.ride_secrets; v_at jsonb; v_coded boolean; v_radius integer := coalesce(public.setting_int('proof_radius_m'), 400);
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid() and status = 'in_progress' for update;
  if r.id is null or not public.is_delivery(r) then raise exception 'transition_not_allowed'; end if;
  if not public.proof_photo_ok(r, 'dropoff', p_photo_path) then return jsonb_build_object('ok', false, 'reason', 'photo_needed'); end if;
  v_at := public.courier_distance(r, 'dropoff', p_lat, p_lng);
  if v_at is null then return jsonb_build_object('ok', false, 'reason', 'no_location'); end if;
  if (v_at ->> 'distance_m')::integer > v_radius then
    return jsonb_build_object('ok', false, 'reason', 'too_far', 'distance_m', (v_at ->> 'distance_m')::integer);
  end if;
  v_coded := public.delivery_code_needed(r);
  if v_coded then
    select * into s from public.ride_secrets where ride_id = r.id for update;
    if s.code_attempts >= 10 then return jsonb_build_object('ok', false, 'reason', 'too_many_attempts', 'attempts_left', 0); end if;
    if coalesce(regexp_replace(p_code, '\D', '', 'g'), '') <> s.delivery_code then
      update public.ride_secrets set code_attempts = code_attempts + 1 where ride_id = r.id;
      return jsonb_build_object('ok', false, 'reason', 'wrong_code', 'attempts_left', 9 - s.code_attempts);
    end if;
  end if;
  insert into public.delivery_proofs (ride_id, kind, photo_path, lat, lng, distance_m, code_used, created_by)
  values (r.id, 'dropoff', p_photo_path, (v_at ->> 'lat')::double precision, (v_at ->> 'lng')::double precision,
          (v_at ->> 'distance_m')::integer, v_coded, auth.uid())
  on conflict (ride_id, kind) do update
    set photo_path = excluded.photo_path, lat = excluded.lat, lng = excluded.lng, distance_m = excluded.distance_m,
        code_used = excluded.code_used, created_at = now();
  perform public.complete_trip_unchecked(p_ride_id);
  return jsonb_build_object('ok', true);
end $$;

-- The old one-tap steps refuse deliveries: proof is required.
create or replace function public.start_trip(p_ride_id uuid)
returns public.rides
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid();
  if r.id is not null and public.is_delivery(r) then raise exception 'pickup_proof_needed'; end if;
  if r.id is not null and public.ride_pin_needed(r) then raise exception 'ride_pin_needed'; end if;
  return public.driver_step(p_ride_id, 'arrived', 'in_progress');
end $$;

create or replace function public.start_trip_with_pin(p_ride_id uuid, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; s public.ride_secrets;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid() and status = 'arrived';
  if r.id is null then raise exception 'transition_not_allowed'; end if;
  if public.is_delivery(r) then raise exception 'pickup_proof_needed'; end if;
  if public.ride_pin_needed(r) then
    select * into s from public.ride_secrets where ride_id = r.id for update;
    if s.pin_attempts >= 10 then return jsonb_build_object('ok', false, 'reason', 'too_many_attempts', 'attempts_left', 0); end if;
    if coalesce(regexp_replace(p_pin, '\D', '', 'g'), '') <> s.start_pin then
      update public.ride_secrets set pin_attempts = pin_attempts + 1 where ride_id = r.id;
      return jsonb_build_object('ok', false, 'reason', 'wrong_pin', 'attempts_left', 9 - s.pin_attempts);
    end if;
  end if;
  perform public.driver_step(p_ride_id, 'arrived', 'in_progress');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.complete_trip(p_ride_id uuid)
returns public.rides
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid();
  if r.id is not null and public.is_delivery(r) then raise exception 'dropoff_proof_needed'; end if;
  return public.complete_trip_unchecked(p_ride_id);
end $$;

create or replace function public.complete_delivery(p_ride_id uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  raise exception 'dropoff_proof_needed';
end $$;

-- ---------------------------------------------------------------------------
-- Notifications: courier wording for deliveries, plus "picked up" (latest version from scheduled_rides kept).
-- ---------------------------------------------------------------------------
create or replace function public.push_on_ride_status()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_driver text; v_car text; v_trip text := '/passenger/trip/' || new.id;
        v_food boolean := new.service = 'food'; v_parcel boolean := new.service in ('delivery', 'food');
        v_place text := coalesce(new.service_details ->> 'place_name', 'the pickup');
begin
  select split_part(p.full_name, ' ', 1),
         trim(concat_ws(' ', v.colour, v.make, v.model)) || coalesce(' · ' || v.plate, '')
    into v_driver, v_car
    from public.profiles p left join public.vehicles v on v.driver_id = p.id
   where p.id = new.driver_id;

  case new.status
    when 'searching' then
      if old.status = 'scheduled' then
        perform public.push_notify(new.passenger_id, 'Finding your driver',
          'For your ' || public.ride_pickup_time_text(new) || ' pickup. We''ll tell you when a driver accepts.', v_trip, 'ride-' || new.id);
      end if;
    when 'accepted' then
      perform public.push_notify(new.passenger_id,
        case when v_parcel then 'Your courier is on the way' else 'Your driver is on the way' end,
        coalesce(v_driver, case when v_parcel then 'Your courier' else 'Your driver' end) || coalesce(' · ' || v_car, ''), v_trip, 'ride-' || new.id);
    when 'arrived' then
      if v_food then
        perform public.push_notify(new.passenger_id, 'Courier at ' || v_place,
          coalesce(v_driver, 'Your courier') || ' is collecting order ' || coalesce(new.service_details ->> 'order_ref', '') || '.', v_trip, 'ride-' || new.id);
      elsif v_parcel then
        perform public.push_notify(new.passenger_id, 'Your courier has arrived',
          'Give them the parcel and your PIN.', v_trip, 'ride-' || new.id);
      else
        perform public.push_notify(new.passenger_id, 'Your driver has arrived',
          'Look for ' || coalesce(v_car, 'your Lift Me car') || '.', v_trip, 'ride-' || new.id);
      end if;
    when 'in_progress' then
      if v_parcel then
        perform public.push_notify(new.passenger_id,
          case when v_food then 'Order picked up 🍲' else 'Parcel picked up 📦' end,
          'Photo taken at pickup. Tap to see it and follow the courier.', v_trip, 'ride-' || new.id);
      end if;
    when 'completed' then
      if v_parcel then
        perform public.push_notify(new.passenger_id, 'Delivered ✅',
          'Delivery fee ' || public.ride_money(new) || '. Tap to see the drop-off photo.', v_trip, 'ride-' || new.id);
      else
        perform public.push_notify(new.passenger_id, 'You have arrived ✅',
          'Trip total ' || public.ride_money(new) || '. Tap to pay or rate your driver.', v_trip, 'ride-' || new.id);
      end if;
    when 'no_driver_found' then
      if new.scheduled_for is not null then
        perform public.push_notify(new.passenger_id, 'No driver for your booked ride',
          case when new.cancel_reason = 'passenger_on_another_trip'
               then 'You were on another trip at the pickup time, so your booking was closed.'
               else 'Sorry, no driver accepted your ' || public.ride_pickup_time_text(new) || ' ride. Please request a ride now.' end,
          '/passenger', 'ride-' || new.id);
      else
        perform public.push_notify(new.passenger_id, 'No driver found',
          'All drivers nearby are busy right now. Please try again in a few minutes.', '/passenger', 'ride-' || new.id);
      end if;
    when 'cancelled' then
      if new.cancelled_by is distinct from 'passenger' then
        perform public.push_notify(new.passenger_id, 'Your ride was cancelled',
          case when new.cancelled_by = 'driver' then 'Your driver cancelled. Request again to find another driver.'
               else 'Lift Me cancelled this ride. Request again or contact support.' end,
          '/passenger', 'ride-' || new.id);
      end if;
      if new.driver_id is not null and new.cancelled_by is distinct from 'driver' then
        perform public.push_notify(new.driver_id, 'Ride cancelled',
          case when new.cancelled_by = 'passenger' then 'The passenger cancelled the ride.' else 'Lift Me cancelled this ride.' end,
          '/driver', 'ride-' || new.id);
      end if;
    else
      null;
  end case;
  return new;
end $$;

revoke all on function public.is_delivery(public.rides), public.courier_distance(public.rides, text, double precision, double precision),
  public.proof_photo_ok(public.rides, text, text) from public, anon, authenticated;
revoke all on function public.confirm_pickup(uuid, text, boolean, text, double precision, double precision),
  public.confirm_dropoff(uuid, text, text, double precision, double precision) from public, anon;
grant execute on function public.confirm_pickup(uuid, text, boolean, text, double precision, double precision),
  public.confirm_dropoff(uuid, text, text, double precision, double precision) to authenticated;
