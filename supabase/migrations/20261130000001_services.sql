-- Lift Me — more services: package delivery, airport cabs, towing, group hire (shuttle).
--
-- Each service is a set of ride types in the `pricing` catalogue, so quotes, matching, payments,
-- commission (market_prices.commission_percent, per type) and the admin pricing page all work as before.
--   service          ride | delivery | airport | towing | group
--   driver_selectable  can a driver register a vehicle as this type? (parcel/airport types are jobs
--                      done by ordinary cars and bodas, not vehicles of their own)
-- rides.service_details holds what each service needs (receiver, flight, broken-down car, group size),
-- checked by request_ride.

alter table public.pricing
  add column service text not null default 'ride' check (service in ('ride', 'delivery', 'airport', 'towing', 'group')),
  add column driver_selectable boolean not null default true;
alter table public.pricing drop constraint if exists pricing_vehicle_kind_check;
alter table public.pricing add constraint pricing_vehicle_kind_check check (vehicle_kind in ('car', 'motorcycle', 'tow_truck', 'van', 'bus'));

insert into public.pricing (ride_type, display_name, description, seats, tier, sort_order,
                            vehicle_kind, is_electric, can_take, countries, service, driver_selectable) values
  ('parcel_boda', 'Parcel by Boda', 'Small parcels and documents · fastest',   0,  1, 20, 'motorcycle', false, '{parcel_boda}', '{ke}', 'delivery', false),
  ('parcel_car',  'Parcel by Car',  'Bigger parcels, boxes and shopping',       0,  1, 21, 'car',        false, '{parcel_car}',  null,   'delivery', false),
  ('airport_cab', 'Airport Cab',    'Comfortable car with room for luggage',    4,  1, 30, 'car',        false, '{airport_cab}', null,   'airport',  false),
  ('airport_xl',  'Airport XL',     '6 seats and lots of luggage',              6,  1, 31, 'car',        false, '{airport_xl}',  null,   'airport',  false),
  ('tow_truck',   'Tow Truck',      'Flatbed tow for cars and small vans',      1,  1, 40, 'tow_truck',  false, '{tow_truck}',   null,   'towing',   true),
  ('shuttle_van',      'Shuttle Van',    '14-seater for groups',                     14, 1, 50, 'van',        false, '{shuttle_van}',      null,   'group',    true),
  ('shuttle_bus',      'Shuttle Bus',    '33-seater for big groups',                 33, 1, 51, 'bus',        false, '{shuttle_bus,shuttle_van}', null, 'group',    true)
on conflict (ride_type) do nothing;

-- Who can do the new jobs: bodas carry small parcels; cars carry parcels; bigger cars do airport runs.
update public.pricing set can_take = array_append(can_take, 'parcel_boda') where ride_type in ('boda', 'boda_electric') and not ('parcel_boda' = any (can_take));
update public.pricing set can_take = array_append(can_take, 'parcel_car')  where ride_type in ('lift_mini', 'lift', 'lift_xl', 'lift_premium') and not ('parcel_car' = any (can_take));
update public.pricing set can_take = array_append(can_take, 'airport_cab') where ride_type in ('lift', 'lift_xl', 'lift_premium') and not ('airport_cab' = any (can_take));
update public.pricing set can_take = array_append(can_take, 'airport_xl')  where ride_type = 'lift_xl' and not ('airport_xl' = any (can_take));
update public.pricing set can_take = array_append(can_take, 'shuttle_van')      where ride_type = 'shuttle_bus' and not ('shuttle_van' = any (can_take));

-- PLACEHOLDER prices (change in Admin → Pricing) and commissions per service:
-- delivery 15% KE / 20% US · airport 15% / 20% · towing 12% / 15% · group hire 10% / 12%.
insert into public.market_prices (market_code, ride_type, base_fare, per_distance, per_minute, minimum_fare, commission_percent)
select v.market, v.ride_type, v.base, v.per_km, v.per_min, v.min, v.pct
  from (values
    ('nairobi', 'parcel_boda',   70,  25, 2,   120, 15),
    ('nairobi', 'parcel_car',   150,  40, 3,   250, 15),
    ('nairobi', 'airport_cab',  300,  50, 4,   800, 15),
    ('nairobi', 'airport_xl',   450,  65, 5,  1200, 15),
    ('nairobi', 'tow_truck',   2500, 150, 0,  4000, 12),
    ('nairobi', 'shuttle_van',      1000,  90, 5,  2500, 10),
    ('nairobi', 'shuttle_bus',      2500, 180, 8,  6000, 10),
    ('indianapolis', 'parcel_car',   400, 120, 20,   800, 20),
    ('indianapolis', 'airport_cab',  500, 160, 25,  2500, 20),
    ('indianapolis', 'airport_xl',   700, 200, 30,  3500, 20),
    ('indianapolis', 'tow_truck',   7500, 400,  0,  9500, 15),
    ('indianapolis', 'shuttle_van',      4000, 350, 40,  9000, 12),
    ('indianapolis', 'shuttle_bus',      8000, 600, 60, 20000, 12)
  ) as v(market, ride_type, base, per_km, per_min, min, pct)
 where exists (select 1 from public.markets where code = v.market)
on conflict (market_code, ride_type) do update
  set base_fare = excluded.base_fare, per_distance = excluded.per_distance, per_minute = excluded.per_minute,
      minimum_fare = excluded.minimum_fare, commission_percent = excluded.commission_percent;

-- ---------------------------------------------------------------------------
-- Airports (for Airport Cab: "to / from the airport").
-- ---------------------------------------------------------------------------
create table public.airports (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  market_code text not null references public.markets (code) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  sort_order integer not null default 0,
  is_active boolean not null default true
);
alter table public.airports enable row level security;
create policy airports_read on public.airports for select to anon, authenticated using (true);
create policy airports_admin on public.airports for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.airports to anon, authenticated;
grant insert, update, delete on public.airports to authenticated;

insert into public.airports (code, name, market_code, lat, lng, sort_order)
select v.code, v.name, v.market, v.lat, v.lng, v.s
  from (values
    ('NBO', 'Jomo Kenyatta International (JKIA)', 'nairobi', -1.3192, 36.9278, 1),
    ('WIL', 'Wilson Airport',                     'nairobi', -1.3217, 36.8148, 2),
    ('MBA', 'Moi International, Mombasa',         'nairobi', -4.0348, 39.5942, 3),
    ('KIS', 'Kisumu International',               'nairobi', -0.0861, 34.7289, 4),
    ('EDL', 'Eldoret International',              'nairobi',  0.4045, 35.2389, 5),
    ('IND', 'Indianapolis International',         'indianapolis', 39.7173, -86.2944, 1),
    ('SBN', 'South Bend International',           'indianapolis', 41.7087, -86.3173, 2),
    ('ORD', 'Chicago O''Hare International',      'indianapolis', 41.9786, -87.9048, 3)
  ) as v(code, name, market, lat, lng, s)
 where exists (select 1 from public.markets where code = v.market)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Saved places (Home, Work, others) for one-tap booking.
-- ---------------------------------------------------------------------------
create table public.saved_places (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('home', 'work', 'other')),
  label text not null check (char_length(label) between 1 and 40),
  address text not null check (char_length(address) between 1 and 300),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now()
);
create unique index saved_places_one_home_work on public.saved_places (user_id, kind) where kind in ('home', 'work');
create index saved_places_user_idx on public.saved_places (user_id);
alter table public.saved_places enable row level security;
create policy saved_places_own on public.saved_places for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.saved_places from anon;
grant select, insert, update, delete on public.saved_places to authenticated;

create or replace function public.saved_places_limit()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.saved_places where user_id = new.user_id) >= 20 then
    raise exception 'too_many_saved_places';
  end if;
  return new;
end $$;
create trigger saved_places_limit before insert on public.saved_places for each row execute function public.saved_places_limit();

-- ---------------------------------------------------------------------------
-- Rides remember their service and its details.
-- ---------------------------------------------------------------------------
alter table public.rides
  add column service text not null default 'ride',
  add column service_details jsonb not null default '{}'::jsonb;

/** Checks and tidies the details a service needs. Raises a clear code when something is missing. */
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

-- Quotes: each option says which service it belongs to.
create or replace function public.create_quote(
  p_passenger_id uuid,
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text, p_pickup_note text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_distance_m integer, p_duration_s integer, p_polyline text
)
returns public.quotes
language plpgsql security definer set search_path = public, pg_temp
as $$
declare q public.quotes; v_options jsonb; m public.markets; v_market text;
begin
  v_market := public.market_at_point(p_pickup_lat, p_pickup_lng);
  if v_market is null then raise exception 'pickup_outside_service_area'; end if;
  if public.market_at_point(p_dropoff_lat, p_dropoff_lng) is distinct from v_market then
    raise exception 'dropoff_outside_service_area';
  end if;
  select * into m from public.markets where code = v_market;
  if m.max_trip_distance_m is not null and p_distance_m > m.max_trip_distance_m then
    raise exception 'trip_too_long';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'ride_type', t.ride_type,
           'display_name', t.display_name,
           'description', t.description,
           'seats', t.seats,
           'vehicle_kind', t.vehicle_kind,
           'is_electric', t.is_electric,
           'service', t.service,
           'fare', public.calculate_fare(m.code, t.ride_type, p_distance_m, p_duration_s),
           'currency', m.currency) order by t.sort_order), '[]'::jsonb)
    into v_options
    from public.pricing t join public.market_prices mp on mp.ride_type = t.ride_type and mp.market_code = m.code
   where t.is_active and mp.is_active;

  insert into public.quotes (passenger_id, market_code, pickup, pickup_address, pickup_note, dropoff, dropoff_address,
                             distance_m, duration_s, polyline, options, currency, expires_at)
  values (p_passenger_id, m.code, public.make_point(p_pickup_lat, p_pickup_lng), p_pickup_address, nullif(trim(p_pickup_note), ''),
          public.make_point(p_dropoff_lat, p_dropoff_lng), p_dropoff_address,
          p_distance_m, p_duration_s, p_polyline, v_options, m.currency,
          now() + make_interval(mins => coalesce(public.setting_int('quote_valid_minutes'), 10)))
  returning * into q;
  return q;
end $$;

-- Booking: request_ride gets p_details (the service's details).
drop function public.request_ride(uuid, text, public.payment_method, text, timestamptz);
create function public.request_ride(p_quote_id uuid, p_ride_type text, p_payment_method public.payment_method,
                                    p_promo_code text default null, p_scheduled_for timestamptz default null,
                                    p_details jsonb default null)
returns public.rides
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare q public.quotes; v_profile public.profiles; v_fare integer; v_disc integer := 0; v_code text; r public.rides;
        v_later boolean := p_scheduled_for is not null; t public.pricing; v_details jsonb;
begin
  v_profile := public.assert_active_user();
  if v_profile.role <> 'passenger' then raise exception 'passengers_only' using errcode = '42501'; end if;

  select * into q from public.quotes where id = p_quote_id and passenger_id = v_profile.id for update;
  if q.id is null then raise exception 'quote_not_found'; end if;
  if q.used_at is not null then raise exception 'quote_already_used'; end if;
  if q.expires_at <= now() then raise exception 'quote_expired'; end if;

  if public.unpaid_cancellation_fee_ride(v_profile.id) is not null then raise exception 'unpaid_cancellation_fee'; end if;

  if not exists (select 1 from public.markets where code = q.market_code and p_payment_method = any (payment_methods)) then
    raise exception 'payment_method_not_available';
  end if;
  if p_payment_method = 'card' and not exists (select 1 from public.stripe_customers where user_id = v_profile.id and payment_method_id is not null) then
    raise exception 'no_card';
  end if;

  select (o ->> 'fare')::integer into v_fare
    from jsonb_array_elements(q.options) o where o ->> 'ride_type' = p_ride_type;
  if v_fare is null then raise exception 'ride_type_not_in_quote'; end if;
  select * into t from public.pricing where ride_type = p_ride_type;
  v_details := public.clean_service_details(t.service, p_details, t.seats, q.market_code);

  if nullif(trim(p_promo_code), '') is not null then
    v_code := upper(trim(p_promo_code));
    v_disc := public.promo_discount_for(v_profile.id, q.market_code, v_code, v_fare);
  end if;

  if v_later then
    if p_scheduled_for < now() + make_interval(mins => coalesce(public.setting_int('schedule_min_minutes'), 30)) - interval '1 minute' then
      raise exception 'schedule_too_soon';
    end if;
    if p_scheduled_for > now() + make_interval(days => coalesce(public.setting_int('schedule_max_days'), 7)) then
      raise exception 'schedule_too_far';
    end if;
    if (select count(*) from public.rides where passenger_id = v_profile.id and status = 'scheduled')
       >= coalesce(public.setting_int('schedule_max_per_passenger'), 3) then
      raise exception 'too_many_scheduled';
    end if;
  elsif exists (select 1 from public.rides where passenger_id = v_profile.id
                and status in ('searching', 'accepted', 'arrived', 'in_progress')) then
    raise exception 'active_ride_exists';
  end if;

  update public.quotes set used_at = now() where id = q.id;

  insert into public.rides (passenger_id, market_code, quote_id, ride_type, status, pickup, pickup_lat, pickup_lng, pickup_address, pickup_note,
                            dropoff, dropoff_lat, dropoff_lng, dropoff_address, distance_m, duration_s, polyline,
                            fare, currency, payment_method, search_expires_at, promo_code, promo_discount, scheduled_for,
                            service, service_details)
  values (v_profile.id, q.market_code, q.id, p_ride_type, case when v_later then 'scheduled' else 'searching' end::public.ride_status, q.pickup,
          extensions.st_y(q.pickup::extensions.geometry), extensions.st_x(q.pickup::extensions.geometry), q.pickup_address, q.pickup_note,
          q.dropoff, extensions.st_y(q.dropoff::extensions.geometry), extensions.st_x(q.dropoff::extensions.geometry), q.dropoff_address,
          q.distance_m, q.duration_s, q.polyline, v_fare - v_disc, q.currency, p_payment_method,
          coalesce(p_scheduled_for, now()) + make_interval(secs => coalesce(public.setting_int('search_timeout_seconds'), 120)),
          v_code, v_disc, p_scheduled_for, t.service, v_details)
  returning * into r;

  perform public.log_ride_event(r.id, null, r.status, 'passenger');
  if not v_later then perform public.dispatch_ride(r.id); end if;
  return r;
end $$;
revoke all on function public.request_ride(uuid, text, public.payment_method, text, timestamptz, jsonb) from public, anon;
grant execute on function public.request_ride(uuid, text, public.payment_method, text, timestamptz, jsonb) to authenticated;

-- Drivers see what kind of job it is.
create or replace function public.push_on_offer()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; t public.pricing;
begin
  select * into r from public.rides where id = new.ride_id;
  select * into t from public.pricing where ride_type = r.ride_type;
  perform public.push_notify(new.driver_id,
    case when r.scheduled_for is not null then 'Booked ride: pickup ' || public.ride_pickup_time_text(r)
         when r.service = 'delivery' then 'New delivery request 📦'
         when r.service = 'airport' then 'Airport ride request ✈️'
         when r.service = 'towing' then 'Tow request 🛻'
         when r.service = 'group' then 'Group hire request 🚐'
         when t.vehicle_kind = 'motorcycle' then 'New boda request 🏍️' else 'New ride request 🚗' end,
    coalesce(t.display_name, r.ride_type) || ' · ' || public.ride_money(r) || ' · Pickup: ' || r.pickup_address,
    '/driver', 'offer-' || r.id);
  return new;
end $$;
