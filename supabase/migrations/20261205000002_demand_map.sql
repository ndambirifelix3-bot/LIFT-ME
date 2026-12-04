-- Admin → Demand map: where and when people ask for rides, and where nobody took them ("missed").
--   * Pickups are grouped into squares of about 110 m (3 decimal places), so single homes don't stand out.
--   * Missed = no driver found, or the rider gave up before any driver accepted.
--   * Hours are the market's local time. Also returns drivers online now, to compare supply with demand.

create or replace function public.admin_demand(p_market text, p_days integer default 30)
returns json
language plpgsql stable security definer set search_path = public, extensions, pg_temp
as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  v_tz text;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select timezone into v_tz from public.markets where code = p_market;
  if v_tz is null then raise exception 'unknown_market'; end if;

  return (
    with r as (
      select x.pickup_lat, x.pickup_lng, x.pickup_address, x.requested_at, x.status,
             (x.status = 'no_driver_found' or (x.status = 'cancelled' and x.accepted_at is null and x.scheduled_for is null)) as missed
        from public.rides x
       where x.market_code = p_market and x.requested_at >= v_since
         and x.pickup_lat is not null and x.pickup_lng is not null
    )
    select json_build_object(
      'totals', (select json_build_object('requests', count(*), 'missed', count(*) filter (where missed),
                                          'completed', count(*) filter (where status = 'completed')) from r),
      'cells', coalesce((select json_agg(c order by c.requests desc) from (
          select round(pickup_lat::numeric, 3) as lat, round(pickup_lng::numeric, 3) as lng,
                 count(*) as requests, count(*) filter (where missed) as missed
            from r group by 1, 2 order by 3 desc limit 2000) c), '[]'),
      'hours', (select json_agg(h order by h.hour) from (
          select g.hour, count(r.*) as requests, count(r.*) filter (where r.missed) as missed
            from generate_series(0, 23) g(hour)
            left join r on extract(hour from r.requested_at at time zone v_tz) = g.hour
           group by g.hour) h),
      'places', coalesce((select json_agg(p order by p.requests desc) from (
          select split_part(pickup_address, ',', 1) as place, count(*) as requests, count(*) filter (where missed) as missed
            from r group by 1 order by 2 desc, 1 limit 10) p), '[]'),
      'drivers_online', coalesce((select json_agg(json_build_object('lat', st_y(l.location::geometry), 'lng', st_x(l.location::geometry)))
          from public.drivers d join public.driver_locations l on l.driver_id = d.id
         where d.is_online and d.market_code = p_market and l.updated_at > now() - interval '10 minutes'), '[]')
    )
  );
end $$;

revoke all on function public.admin_demand(text, integer) from public, anon;
grant execute on function public.admin_demand(text, integer) to authenticated;
