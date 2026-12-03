-- Fraud checks for the admin: patterns worth a closer look (nothing is blocked automatically).
--   pair_repeat     the same rider and driver keep riding together (fake trips for bonuses, promos or ratings)
--   short_trips     a driver has many trips that ended within 2 minutes or were under 300 m
--   fee_farming     a driver collects many cancellation / no-show fees
--   driver_cancels  a driver cancels a large share of the trips they accept
--   referral_ring   friends invited by one person mostly ride with the same driver
--   promo_driver    a driver's trips are mostly promo-code trips

create or replace function public.admin_fraud_flags(p_market text default null, p_days integer default 30)
returns table (kind text, severity text, title text, detail text, driver_id uuid, driver_name text, passenger_id uuid,
               passenger_name text, hits integer, last_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  return query
  with r as (
    select * from public.rides x
     where x.requested_at >= v_since and (p_market is null or x.market_code = p_market) and x.driver_id is not null
  ), flags as (
    -- Same rider and driver again and again.
    select 'pair_repeat'::text as kind, case when count(*) >= 8 then 'high' else 'medium' end as severity,
           'Same rider and driver keep riding together'::text as title,
           count(*) || ' completed trips together' as detail, r.driver_id, r.passenger_id, count(*)::integer as hits, max(r.completed_at) as last_at
      from r where r.status = 'completed' group by r.driver_id, r.passenger_id having count(*) >= 4
    union all
    -- Very short trips.
    select 'short_trips', case when count(*) >= 6 then 'high' else 'medium' end,
           'Many very short trips',
           count(*) || ' trips ended within 2 minutes or were under 300 m', r.driver_id, null::uuid, count(*)::integer, max(r.completed_at)
      from r where r.status = 'completed'
       and ((r.started_at is not null and r.completed_at - r.started_at < interval '2 minutes') or r.distance_m < 300)
     group by r.driver_id having count(*) >= 3
    union all
    -- Cancellation / no-show fees.
    select 'fee_farming', case when count(*) >= 6 then 'high' else 'medium' end,
           'Collects many cancellation fees',
           count(*) || ' trips ended with a cancellation or no-show fee', r.driver_id, null::uuid, count(*)::integer, max(r.cancelled_at)
      from r where r.status = 'cancelled' and coalesce(r.cancellation_fee, 0) > 0
     group by r.driver_id having count(*) >= 3
    union all
    -- Driver cancels a lot of what they accept.
    select 'driver_cancels', 'medium',
           'Cancels many accepted trips',
           count(*) filter (where r.cancelled_by = 'driver') || ' of ' || count(*) || ' accepted trips cancelled by the driver',
           r.driver_id, null::uuid, (count(*) filter (where r.cancelled_by = 'driver'))::integer, max(r.cancelled_at)
      from r where r.accepted_at is not null
     group by r.driver_id
    having count(*) filter (where r.cancelled_by = 'driver') >= 5
       and count(*) filter (where r.cancelled_by = 'driver') >= 0.4 * count(*)
    union all
    -- Invited friends riding with the same driver.
    select 'referral_ring', case when count(*) >= 3 then 'high' else 'medium' end,
           'Invited friends ride with the same driver',
           count(*) || ' riders invited by ' || coalesce(nullif(o.full_name, ''), 'one person') || ' took their first trip with this driver',
           r.driver_id, pc.owner_id, count(*)::integer, max(r.completed_at)
      from r join public.promo_codes pc on pc.code = r.promo_code and pc.kind = 'referral'
      left join public.profiles o on o.id = pc.owner_id
     where r.status = 'completed'
     group by r.driver_id, pc.owner_id, o.full_name having count(*) >= 2
    union all
    -- Mostly promo-code trips.
    select 'promo_driver', 'medium',
           'Most trips use a promo code',
           count(*) filter (where r.promo_code is not null) || ' of ' || count(*) || ' completed trips used a promo or invite code',
           r.driver_id, null::uuid, (count(*) filter (where r.promo_code is not null))::integer, max(r.completed_at)
      from r where r.status = 'completed'
     group by r.driver_id
    having count(*) filter (where r.promo_code is not null) >= 5
       and count(*) filter (where r.promo_code is not null) > 0.5 * count(*)
  )
  select f.kind, f.severity, f.title, f.detail, f.driver_id, dp.full_name || coalesce(' · ' || dp.phone, ''),
         f.passenger_id, pp.full_name || coalesce(' · ' || pp.phone, ''), f.hits, f.last_at
    from flags f
    left join public.profiles dp on dp.id = f.driver_id
    left join public.profiles pp on pp.id = f.passenger_id
   order by (f.severity = 'high') desc, f.hits desc, f.last_at desc nulls last
   limit 200;
end $$;

revoke all on function public.admin_fraud_flags(text, integer) from public, anon;
grant execute on function public.admin_fraud_flags(text, integer) to authenticated;
