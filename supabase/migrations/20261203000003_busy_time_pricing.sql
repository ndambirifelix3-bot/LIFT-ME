-- Busy-time pricing ("surge"). OFF until an admin switches it on per market.
-- At quote time, for each ride type: demand = different passengers who asked for a price near the pickup in the last
-- 10 minutes (this one included); supply = drivers free right now near the pickup who can take that ride type.
-- When demand clearly outstrips supply, the fare goes up in steps of 0.2× (1.2×, 1.4×, …) up to the market's cap.
-- The multiplier is locked into the quote like the fare. Scheduled rides always use the normal fare.
-- Towing and group hire are never surged (pre-arranged bookings).

alter table public.markets
  add column surge_enabled boolean not null default false,
  add column surge_max numeric(3, 1) not null default 1.6 check (surge_max between 1.0 and 3.0),
  add column surge_min_demand integer not null default 3 check (surge_min_demand between 1 and 100);
comment on column public.markets.surge_enabled is 'Busy-time pricing on/off for this market.';
comment on column public.markets.surge_max is 'Highest busy-time multiplier, e.g. 1.6 = at most 60% more.';
comment on column public.markets.surge_min_demand is 'Busy-time pricing only starts once at least this many people nearby are asking for rides.';

alter table public.rides add column surge_multiplier numeric(3, 1) not null default 1.0;

create index if not exists quotes_recent_idx on public.quotes (market_code, created_at desc);

/** Busy-time multiplier for one ride type at a pickup (1.0 = normal price). */
create or replace function public.surge_multiplier(p_market text, p_pickup extensions.geography, p_ride_type text, p_passenger uuid)
returns numeric
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare m public.markets; v_radius integer := coalesce(public.setting_int('match_radius_km'), 5) * 1000;
        v_demand integer; v_supply integer; v_ratio numeric; v_service text;
begin
  select * into m from public.markets where code = p_market;
  if m.code is null or not m.surge_enabled then return 1.0; end if;
  select service into v_service from public.pricing where ride_type = p_ride_type;
  if v_service in ('towing', 'group') then return 1.0; end if;

  select count(distinct passenger_id) into v_demand from (
    select q.passenger_id from public.quotes q
     where q.market_code = p_market and q.created_at > now() - interval '10 minutes'
       and extensions.st_dwithin(q.pickup, p_pickup, v_radius)
    union select p_passenger) x;
  if v_demand < m.surge_min_demand then return 1.0; end if;

  select count(*) into v_supply
    from public.drivers d
    join public.driver_locations l on l.driver_id = d.id
    join public.vehicles v on v.driver_id = d.id
    join public.profiles p on p.id = d.id
   where d.status = 'approved' and d.is_online and not p.is_suspended and d.market_code = p_market
     and (m.driver_debt_limit is null or d.wallet_balance >= -m.driver_debt_limit)
     and l.updated_at > now() - make_interval(secs => coalesce(public.setting_int('location_fresh_seconds'), 120))
     and extensions.st_dwithin(l.location, p_pickup, v_radius)
     and public.vehicle_can_take(v.ride_type, p_ride_type)
     and not exists (select 1 from public.rides a where a.driver_id = d.id and a.status in ('accepted', 'arrived', 'in_progress'));

  v_ratio := v_demand::numeric / greatest(v_supply, 1);
  -- 1.5 people per free driver is still normal; every extra person per driver adds 0.2×.
  return least(m.surge_max, 1.0 + 0.2 * greatest(0, ceil(v_ratio - 1.5)));
end $$;

create or replace function public.create_quote(
  p_passenger_id uuid,
  p_pickup_lat double precision, p_pickup_lng double precision, p_pickup_address text, p_pickup_note text,
  p_dropoff_lat double precision, p_dropoff_lng double precision, p_dropoff_address text,
  p_distance_m integer, p_duration_s integer, p_polyline text
)
returns public.quotes
language plpgsql security definer set search_path = public, pg_temp
as $$
declare q public.quotes; v_options jsonb; m public.markets; v_market text; v_pickup extensions.geography;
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
  v_pickup := public.make_point(p_pickup_lat, p_pickup_lng);

  select coalesce(jsonb_agg(jsonb_build_object(
           'ride_type', x.ride_type,
           'display_name', x.display_name,
           'description', x.description,
           'seats', x.seats,
           'vehicle_kind', x.vehicle_kind,
           'is_electric', x.is_electric,
           'service', x.service,
           'base_fare', x.base,
           'surge', x.surge,
           'fare', round(x.base * x.surge)::integer,
           'currency', m.currency) order by x.sort_order), '[]'::jsonb)
    into v_options
    from (select t.*, public.calculate_fare(m.code, t.ride_type, p_distance_m, p_duration_s) as base,
                 public.surge_multiplier(m.code, v_pickup, t.ride_type, p_passenger_id) as surge
            from public.pricing t join public.market_prices mp on mp.ride_type = t.ride_type and mp.market_code = m.code
           where t.is_active and mp.is_active) x;

  insert into public.quotes (passenger_id, market_code, pickup, pickup_address, pickup_note, dropoff, dropoff_address,
                             distance_m, duration_s, polyline, options, currency, expires_at)
  values (p_passenger_id, m.code, v_pickup, p_pickup_address, nullif(trim(p_pickup_note), ''),
          public.make_point(p_dropoff_lat, p_dropoff_lng), p_dropoff_address,
          p_distance_m, p_duration_s, p_polyline, v_options, m.currency,
          now() + make_interval(mins => coalesce(public.setting_int('quote_valid_minutes'), 10)))
  returning * into q;
  return q;
end $$;


create or replace function public.request_ride(p_quote_id uuid, p_ride_type text, p_payment_method public.payment_method,
                                    p_promo_code text default null, p_scheduled_for timestamptz default null,
                                    p_details jsonb default null)
returns public.rides
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare q public.quotes; v_profile public.profiles; v_fare integer; v_surge numeric := 1.0; v_disc integer := 0; v_code text; r public.rides;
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

  -- Busy-time price only for rides now; a scheduled ride gets the normal fare.
  select case when v_later then coalesce((o ->> 'base_fare')::integer, (o ->> 'fare')::integer) else (o ->> 'fare')::integer end,
         case when v_later then 1.0 else coalesce((o ->> 'surge')::numeric, 1.0) end
    into v_fare, v_surge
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
                            service, service_details, surge_multiplier)
  values (v_profile.id, q.market_code, q.id, p_ride_type, case when v_later then 'scheduled' else 'searching' end::public.ride_status, q.pickup,
          extensions.st_y(q.pickup::extensions.geometry), extensions.st_x(q.pickup::extensions.geometry), q.pickup_address, q.pickup_note,
          q.dropoff, extensions.st_y(q.dropoff::extensions.geometry), extensions.st_x(q.dropoff::extensions.geometry), q.dropoff_address,
          q.distance_m, q.duration_s, q.polyline, v_fare - v_disc, q.currency, p_payment_method,
          coalesce(p_scheduled_for, now()) + make_interval(secs => coalesce(public.setting_int('search_timeout_seconds'), 120)),
          v_code, v_disc, p_scheduled_for, t.service, v_details, v_surge)
  returning * into r;

  perform public.log_ride_event(r.id, null, r.status, 'passenger');
  if not v_later then perform public.dispatch_ride(r.id); end if;
  return r;
end $$;

revoke all on function public.surge_multiplier(text, extensions.geography, text, uuid) from public, anon, authenticated;
