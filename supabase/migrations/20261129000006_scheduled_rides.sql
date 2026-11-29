-- Lift Me — scheduled rides ("book for later").
--
-- The passenger books with a pickup time. The price is fixed at booking (from the quote).
-- The ride waits as 'scheduled' (free to cancel). A reminder push goes out before pickup;
-- shortly before pickup the system starts looking for a driver exactly like a normal request,
-- with a longer search window. If nobody accepts, the passenger is told (no_driver_found).

insert into public.settings (key, value, description) values
  ('schedule_min_minutes', '30', 'Scheduled rides: earliest pickup, minutes from now'),
  ('schedule_max_days', '7', 'Scheduled rides: latest pickup, days from now'),
  ('schedule_max_per_passenger', '3', 'Scheduled rides: how many a passenger can have waiting'),
  ('schedule_dispatch_minutes', '15', 'Scheduled rides: start looking for a driver this many minutes before pickup'),
  ('schedule_search_after_minutes', '5', 'Scheduled rides: keep looking until this many minutes after the pickup time'),
  ('schedule_reminder_minutes', '60', 'Scheduled rides: remind the passenger this many minutes before pickup')
on conflict (key) do nothing;

alter table public.rides
  add column scheduled_for timestamptz,
  add column scheduled_reminded_at timestamptz;
alter table public.rides add constraint rides_scheduled_time_needed
  check (status <> 'scheduled' or scheduled_for is not null);
create index rides_scheduled_idx on public.rides (scheduled_for) where status = 'scheduled';

-- scheduled → searching (system), scheduled → cancelled (passenger / admin).
create or replace function public.ride_transition_allowed(p_from public.ride_status, p_to public.ride_status)
returns boolean
language sql immutable set search_path = public, pg_temp
as $$
  select (p_from, p_to) in (
    ('scheduled'::public.ride_status, 'searching'::public.ride_status),
    ('scheduled', 'cancelled'),
    ('scheduled', 'no_driver_found'),
    ('searching', 'accepted'),
    ('searching', 'cancelled'),
    ('searching', 'no_driver_found'),
    ('accepted', 'arrived'),
    ('accepted', 'cancelled'),
    ('arrived', 'in_progress'),
    ('arrived', 'cancelled'),
    ('in_progress', 'completed'),
    ('in_progress', 'cancelled')   -- admin only, enforced in cancel_ride
  );
$$;

/** Pickup time in the market's own time zone, e.g. "Sat 30 Nov, 7:15 AM". */
create or replace function public.ride_pickup_time_text(p_ride public.rides)
returns text
language sql stable set search_path = public, pg_temp
as $$
  select to_char(p_ride.scheduled_for at time zone coalesce(m.timezone, 'UTC'), 'Dy FMDD Mon, FMHH12:MI AM')
    from (select 1) x left join public.markets m on m.code = p_ride.market_code;
$$;

-- ---------------------------------------------------------------------------
-- Booking: request_ride gets p_scheduled_for (null = now).
-- ---------------------------------------------------------------------------
drop function public.request_ride(uuid, text, public.payment_method, text);
create function public.request_ride(p_quote_id uuid, p_ride_type text, p_payment_method public.payment_method,
                                    p_promo_code text default null, p_scheduled_for timestamptz default null)
returns public.rides
language plpgsql security definer set search_path = public, extensions, pg_temp
as $$
declare q public.quotes; v_profile public.profiles; v_fare integer; v_disc integer := 0; v_code text; r public.rides;
        v_later boolean := p_scheduled_for is not null;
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
                            fare, currency, payment_method, search_expires_at, promo_code, promo_discount, scheduled_for)
  values (v_profile.id, q.market_code, q.id, p_ride_type, case when v_later then 'scheduled' else 'searching' end::public.ride_status, q.pickup,
          extensions.st_y(q.pickup::extensions.geometry), extensions.st_x(q.pickup::extensions.geometry), q.pickup_address, q.pickup_note,
          q.dropoff, extensions.st_y(q.dropoff::extensions.geometry), extensions.st_x(q.dropoff::extensions.geometry), q.dropoff_address,
          q.distance_m, q.duration_s, q.polyline, v_fare - v_disc, q.currency, p_payment_method,
          -- For a scheduled ride this is replaced when the search starts.
          coalesce(p_scheduled_for, now()) + make_interval(secs => coalesce(public.setting_int('search_timeout_seconds'), 120)),
          v_code, v_disc, p_scheduled_for)
  returning * into r;

  perform public.log_ride_event(r.id, null, r.status, 'passenger');
  if not v_later then perform public.dispatch_ride(r.id); end if;
  return r;
end $$;
revoke all on function public.request_ride(uuid, text, public.payment_method, text, timestamptz) from public, anon;
grant execute on function public.request_ride(uuid, text, public.payment_method, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Every minute: reminders, then start the search for rides that are due.
-- ---------------------------------------------------------------------------
create or replace function public.scheduled_rides_tick()
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; v_started integer := 0;
        v_remind interval := make_interval(mins => coalesce(public.setting_int('schedule_reminder_minutes'), 60));
        v_lead interval := make_interval(mins => coalesce(public.setting_int('schedule_dispatch_minutes'), 15));
        v_after interval := make_interval(mins => coalesce(public.setting_int('schedule_search_after_minutes'), 5));
begin
  -- Reminder (only when the booking was made well before the reminder time).
  for r in
    update public.rides set scheduled_reminded_at = now()
     where status = 'scheduled' and scheduled_reminded_at is null
       and scheduled_for - v_remind <= now() and scheduled_for - v_lead > now()
       and requested_at < scheduled_for - v_remind
    returning *
  loop
    perform public.push_notify(r.passenger_id, 'Your ride is coming up ⏰',
      'Pickup ' || public.ride_pickup_time_text(r) || ' at ' || r.pickup_address || '. We''ll find your driver shortly before.',
      '/passenger/trip/' || r.id, 'ride-' || r.id);
  end loop;

  for r in
    select * from public.rides where status = 'scheduled' and scheduled_for - v_lead <= now()
     order by scheduled_for for update skip locked
  loop
    if exists (select 1 from public.rides a where a.passenger_id = r.passenger_id
               and a.status in ('searching', 'accepted', 'arrived', 'in_progress')) then
      -- Still on another trip: give up on this one (only one active ride at a time).
      update public.rides set status = 'no_driver_found', cancel_reason = 'passenger_on_another_trip' where id = r.id;
      perform public.log_ride_event(r.id, 'scheduled', 'no_driver_found', 'system', 'passenger_on_another_trip');
    else
      update public.rides
         set status = 'searching',
             search_expires_at = greatest(now() + interval '10 minutes', r.scheduled_for + v_after)
       where id = r.id;
      perform public.log_ride_event(r.id, 'scheduled', 'searching', 'system');
      perform public.dispatch_ride(r.id);
      v_started := v_started + 1;
    end if;
  end loop;
  return v_started;
end $$;
revoke all on function public.scheduled_rides_tick() from public, anon, authenticated;
grant execute on function public.scheduled_rides_tick() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lift-me-scheduled-rides', '* * * * *', 'select public.scheduled_rides_tick()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Notifications: the search for a scheduled ride started; a scheduled ride found no driver;
-- drivers see the pickup time on a booked-ahead request.
-- ---------------------------------------------------------------------------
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
         when t.vehicle_kind = 'motorcycle' then 'New boda request 🏍️' else 'New ride request 🚗' end,
    coalesce(t.display_name, r.ride_type) || ' · ' || public.ride_money(r) || ' · Pickup: ' || r.pickup_address,
    '/driver', 'offer-' || r.id);
  return new;
end $$;

create or replace function public.push_on_ride_status()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_driver text; v_car text; v_trip text := '/passenger/trip/' || new.id;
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
      perform public.push_notify(new.passenger_id, 'Your driver is on the way',
        coalesce(v_driver, 'Your driver') || coalesce(' · ' || v_car, ''), v_trip, 'ride-' || new.id);
    when 'arrived' then
      perform public.push_notify(new.passenger_id, 'Your driver has arrived',
        'Look for ' || coalesce(v_car, 'your Lift Me car') || '.', v_trip, 'ride-' || new.id);
    when 'completed' then
      perform public.push_notify(new.passenger_id, 'You have arrived ✅',
        'Trip total ' || public.ride_money(new) || '. Tap to pay or rate your driver.', v_trip, 'ride-' || new.id);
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
