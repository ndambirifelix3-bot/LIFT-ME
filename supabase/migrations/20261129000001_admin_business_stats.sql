-- Lift Me — business dashboard numbers for the admin (Admin → Overview → "Business").
-- One call returns, for a market and a period (last 7 days / 30 days / 13 weeks / 12 months, in the
-- market's own time zone): totals with the previous period for comparison, a series per day/week/month
-- for the chart, trips by ride type, and the top drivers.
--
-- Definitions:
--   trip value   = what completed trips were worth (fare + any promo discount Lift Me paid)
--   Lift Me earns = commission on completed trips + commission on paid cancellation fees − promo costs
--                  (platform_commission already has the promo discount taken off)
--   new riders   = passengers whose first ride in this market was requested in the period

/** Totals for one market between two local times [p_from, p_to). */
create or replace function public.admin_stats_summary(p_market text, p_tz text, p_from timestamp, p_to timestamp)
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  with r as (
    select *, requested_at at time zone p_tz as req_l, completed_at at time zone p_tz as done_l, cancelled_at at time zone p_tz as can_l
      from public.rides where market_code = p_market
  ), fees as (
    select r.* from r join public.payments p on p.ride_id = r.id
     where r.status = 'cancelled' and r.cancellation_fee > 0 and p.status = 'paid' and r.can_l >= p_from and r.can_l < p_to
  ), done as (
    select * from r where status = 'completed' and done_l >= p_from and done_l < p_to
  )
  select jsonb_build_object(
    'requested', (select count(*) from r where req_l >= p_from and req_l < p_to),
    'completed', (select count(*) from done),
    'cancelled', (select count(*) from r where status = 'cancelled' and can_l >= p_from and can_l < p_to),
    'no_driver', (select count(*) from r where status = 'no_driver_found' and req_l >= p_from and req_l < p_to),
    'trip_value', (select coalesce(sum(fare + promo_discount), 0) from done),
    'lift_me_earnings', (select coalesce(sum(platform_commission), 0) from done) + (select coalesce(sum(platform_commission), 0) from fees),
    'driver_earnings', (select coalesce(sum(driver_earnings), 0) from done) + (select coalesce(sum(driver_earnings), 0) from fees),
    'promo_cost', (select coalesce(sum(promo_discount), 0) from done),
    'cancellation_fees', (select coalesce(sum(cancellation_fee), 0) from fees),
    'active_drivers', (select count(distinct driver_id) from done),
    'new_riders', (select count(*) from (select passenger_id, min(req_l) as first from r group by passenger_id) f
                    where f.first >= p_from and f.first < p_to),
    'new_drivers', (select count(*) from public.drivers d
                     where d.market_code = p_market and (d.first_approved_at at time zone p_tz) >= p_from and (d.first_approved_at at time zone p_tz) < p_to)
  )
$$;

create or replace function public.admin_business_stats(p_market_code text, p_period text default 'week')
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare m public.markets; v_unit text; v_n integer; v_step interval; v_end timestamp; v_start timestamp; v_prev timestamp;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into m from public.markets where code = p_market_code;
  if m.code is null then raise exception 'market_not_found'; end if;
  case p_period
    when 'week' then v_unit := 'day'; v_n := 7;
    when 'month' then v_unit := 'day'; v_n := 30;
    when 'quarter' then v_unit := 'week'; v_n := 13;
    when 'year' then v_unit := 'month'; v_n := 12;
    else raise exception 'bad_period';
  end case;
  v_step := ('1 ' || v_unit)::interval;
  -- Periods end with the current (unfinished) day/week/month, in the market's local time.
  v_end := date_trunc(v_unit, now() at time zone m.timezone) + v_step;
  v_start := v_end - v_n * v_step;
  v_prev := v_start - v_n * v_step;

  return jsonb_build_object(
    'currency', m.currency,
    'currency_decimals', m.currency_decimals,
    'unit', v_unit,
    'from', v_start,
    'to', v_end,
    'current', public.admin_stats_summary(m.code, m.timezone, v_start, v_end),
    'previous', public.admin_stats_summary(m.code, m.timezone, v_prev, v_start),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'start', b.s,
               'trips', coalesce(x.trips, 0),
               'trip_value', coalesce(x.trip_value, 0),
               'lift_me_earnings', coalesce(x.earn, 0)) order by b.s), '[]'::jsonb)
        from generate_series(v_start, v_end - v_step, v_step) b(s)
        left join lateral (
          select count(*) as trips, sum(fare + promo_discount) as trip_value, sum(platform_commission) as earn
            from public.rides
           where market_code = m.code and status = 'completed'
             and (completed_at at time zone m.timezone) >= b.s and (completed_at at time zone m.timezone) < b.s + v_step
        ) x on true),
    'by_ride_type', (
      select coalesce(jsonb_agg(jsonb_build_object('ride_type', t.ride_type, 'name', coalesce(pr.display_name, t.ride_type),
                                                  'trips', t.trips, 'trip_value', t.val) order by t.trips desc), '[]'::jsonb)
        from (select ride_type, count(*) as trips, sum(fare + promo_discount) as val from public.rides
               where market_code = m.code and status = 'completed'
                 and (completed_at at time zone m.timezone) >= v_start and (completed_at at time zone m.timezone) < v_end
               group by ride_type) t
        left join public.pricing pr on pr.ride_type = t.ride_type),
    'top_drivers', (
      select coalesce(jsonb_agg(jsonb_build_object('driver_id', t.driver_id, 'name', coalesce(p.full_name, 'Driver'),
                                                  'trips', t.trips, 'earnings', t.earn) order by t.trips desc, t.earn desc), '[]'::jsonb)
        from (select driver_id, count(*) as trips, sum(driver_earnings) as earn from public.rides
               where market_code = m.code and status = 'completed'
                 and (completed_at at time zone m.timezone) >= v_start and (completed_at at time zone m.timezone) < v_end
               group by driver_id order by count(*) desc, sum(driver_earnings) desc limit 5) t
        left join public.profiles p on p.id = t.driver_id)
  );
end $$;

revoke all on function public.admin_stats_summary(text, text, timestamp, timestamp) from public, anon, authenticated;
revoke all on function public.admin_business_stats(text, text) from public, anon;
grant execute on function public.admin_business_stats(text, text) to authenticated;
