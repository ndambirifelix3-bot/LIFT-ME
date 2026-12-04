-- Admin → Downloads: rides, payments, driver money, drivers and tips as rows for a CSV file (opens in Excel).
--   * Admins only; every download is written to admin_actions (the files hold names and phone numbers).
--   * Dates are in each market's own time zone; the date range is inclusive.
--   * Money is shown in normal units (KES 1,050 -> 1050, USD 1250 -> 12.50) so Excel can add it up.
--   * Columns are in a fixed order (json keeps it). At most 20,000 rows per file.

/** Stored amount -> normal units (whole shillings / dollars with cents). */
create or replace function public.money_units(p_amount bigint, p_currency text)
returns numeric
language sql stable set search_path = public, pg_temp
as $$
  select round(p_amount::numeric / power(10::numeric, s.d), s.d)
    from (select coalesce((select m.currency_decimals from public.markets m where m.currency = p_currency order by m.sort_order limit 1),
                          case when p_currency in ('KES', 'UGX', 'TZS', 'RWF') then 0 else 2 end) as d) s
$$;

/** Short ride reference, the same as on the receipt (first 8 characters of the id, upper case). */
create or replace function public.ride_ref(p_id uuid)
returns text
language sql immutable set search_path = public, pg_temp
as $$ select upper(left(replace(p_id::text, '-', ''), 8)) $$;

create or replace function public.admin_export(p_kind text, p_market text, p_from date, p_to date)
returns json
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v json; v_rows integer;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'bad_date_range'; end if;
  if p_to - p_from > 400 then raise exception 'date_range_too_long'; end if;

  if p_kind = 'rides' then
    select coalesce(json_agg(x.j order by x.t desc), '[]') into v from (
      select r.requested_at as t, json_build_object(
        'Ride', public.ride_ref(r.id),
        'Requested', to_char(r.requested_at at time zone m.timezone, 'YYYY-MM-DD HH24:MI'),
        'Completed', to_char(r.completed_at at time zone m.timezone, 'YYYY-MM-DD HH24:MI'),
        'Status', r.status,
        'Service', r.service,
        'Ride type', coalesce(pr.display_name, r.ride_type),
        'Market', m.name,
        'Passenger', pp.full_name,
        'Passenger phone', pp.phone,
        'Driver', dp.full_name,
        'Driver phone', dp.phone,
        'From', r.pickup_address,
        'To', r.dropoff_address,
        'Distance (km)', round(r.distance_m / 1000.0, 1),
        'Minutes', round(r.duration_s / 60.0),
        'Currency', r.currency,
        'Fare', public.money_units(r.fare, r.currency),
        'Promo code', r.promo_code,
        'Promo discount', public.money_units(r.promo_discount, r.currency),
        'Busy-time multiplier', r.surge_multiplier,
        'Lift Me commission', public.money_units(r.platform_commission, r.currency),
        'Driver earnings', public.money_units(r.driver_earnings, r.currency),
        'Cancellation fee', public.money_units(r.cancellation_fee, r.currency),
        'Payment method', r.payment_method,
        'Payment status', pay.status,
        'M-Pesa receipt', pay.mpesa_receipt) as j
      from public.rides r
      join public.markets m on m.code = r.market_code
      left join public.profiles pp on pp.id = r.passenger_id
      left join public.profiles dp on dp.id = r.driver_id
      left join public.pricing pr on pr.ride_type = r.ride_type
      left join public.payments pay on pay.ride_id = r.id
      where (p_market is null or r.market_code = p_market)
        and (r.requested_at at time zone m.timezone)::date between p_from and p_to
      order by r.requested_at desc limit 20000) x;

  elsif p_kind = 'payments' then
    select coalesce(json_agg(x.j order by x.t desc), '[]') into v from (
      select pay.created_at as t, json_build_object(
        'Created', to_char(pay.created_at at time zone m.timezone, 'YYYY-MM-DD HH24:MI'),
        'Paid', to_char(pay.paid_at at time zone m.timezone, 'YYYY-MM-DD HH24:MI'),
        'Ride', public.ride_ref(r.id),
        'Market', m.name,
        'Passenger', pp.full_name,
        'Method', pay.method,
        'Status', pay.status,
        'Currency', pay.currency,
        'Amount', public.money_units(pay.amount, pay.currency),
        'M-Pesa receipt', pay.mpesa_receipt,
        'M-Pesa phone', pay.mpesa_phone,
        'Card', case when pay.card_last4 is not null then coalesce(pay.card_brand, 'card') || ' ' || pay.card_last4 end,
        'Problem', case when pay.status = 'failed' then pay.result_desc end) as j
      from public.payments pay
      join public.rides r on r.id = pay.ride_id
      join public.markets m on m.code = r.market_code
      left join public.profiles pp on pp.id = r.passenger_id
      where (p_market is null or r.market_code = p_market)
        and (pay.created_at at time zone m.timezone)::date between p_from and p_to
      order by pay.created_at desc limit 20000) x;

  elsif p_kind = 'driver_money' then
    select coalesce(json_agg(x.j order by x.t desc), '[]') into v from (
      select l.created_at as t, json_build_object(
        'Date', to_char(l.created_at at time zone coalesce(m.timezone, 'UTC'), 'YYYY-MM-DD HH24:MI'),
        'Driver', p.full_name,
        'Driver phone', p.phone,
        'Market', m.name,
        'Entry', case l.kind
                   when 'cash_commission' then 'Commission owed (cash trip)'
                   when 'trip_earnings' then 'Driver share (M-Pesa/card trip)'
                   when 'payout' then 'Payout to driver'
                   when 'driver_payment' then 'Driver paid Lift Me'
                   when 'adjustment' then 'Correction'
                   when 'tip' then 'Tip from passenger (owed to driver)'
                   else l.kind end,
        'Currency', l.currency,
        'Amount', public.money_units(l.amount, l.currency),
        'Balance after', public.money_units(l.balance_after, l.currency),
        'Ride', case when l.ride_id is not null then public.ride_ref(l.ride_id) end,
        'Reference', l.reference,
        'Note', l.note) as j
      from public.driver_ledger l
      join public.drivers d on d.id = l.driver_id
      left join public.markets m on m.code = d.market_code
      left join public.profiles p on p.id = l.driver_id
      where (p_market is null or d.market_code = p_market)
        and (l.created_at at time zone coalesce(m.timezone, 'UTC'))::date between p_from and p_to
      order by l.created_at desc limit 20000) x;

  elsif p_kind = 'drivers' then
    -- Every driver (the dates only limit the trip counts and earnings).
    select coalesce(json_agg(x.j order by x.t), '[]') into v from (
      select p.full_name as t, json_build_object(
        'Driver', p.full_name,
        'Phone', p.phone,
        'Email', coalesce(d.email, p.email),
        'Market', m.name,
        'Status', d.status,
        'Online now', case when d.is_online then 'yes' else 'no' end,
        'Applied', to_char(d.submitted_at at time zone coalesce(m.timezone, 'UTC'), 'YYYY-MM-DD'),
        'First approved', to_char(d.first_approved_at at time zone coalesce(m.timezone, 'UTC'), 'YYYY-MM-DD'),
        'Vehicle', nullif(trim(concat_ws(' ', v.colour, v.make, v.model, v.year)), ''),
        'Plate', v.plate,
        'Ride type', coalesce(pr.display_name, v.ride_type),
        'Trips in period', coalesce(t.trips, 0),
        'Currency', m.currency,
        'Fares in period', public.money_units(coalesce(t.fares, 0), m.currency),
        'Earnings in period', public.money_units(coalesce(t.earnings, 0), m.currency),
        'Wallet balance', public.money_units(d.wallet_balance, m.currency)) as j
      from public.drivers d
      join public.profiles p on p.id = d.id
      left join public.markets m on m.code = d.market_code
      left join lateral (select * from public.vehicles vv where vv.driver_id = d.id order by vv.updated_at desc limit 1) v on true
      left join public.pricing pr on pr.ride_type = v.ride_type
      left join lateral (
        select count(*) as trips, sum(r.fare) as fares, sum(r.driver_earnings) as earnings
          from public.rides r
         where r.driver_id = d.id and r.status = 'completed'
           and (r.completed_at at time zone coalesce(m.timezone, 'UTC'))::date between p_from and p_to) t on true
      where p_market is null or d.market_code = p_market
      order by p.full_name limit 20000) x;

  elsif p_kind = 'tips' then
    select coalesce(json_agg(x.j order by x.t desc), '[]') into v from (
      select tp.created_at as t, json_build_object(
        'Date', to_char(tp.created_at at time zone m.timezone, 'YYYY-MM-DD HH24:MI'),
        'Ride', public.ride_ref(tp.ride_id),
        'Market', m.name,
        'Passenger', pp.full_name,
        'Driver', dp.full_name,
        'Method', tp.method,
        'Status', tp.status,
        'Currency', tp.currency,
        'Amount', public.money_units(tp.amount, tp.currency),
        'M-Pesa receipt', tp.mpesa_receipt) as j
      from public.ride_tips tp
      join public.rides r on r.id = tp.ride_id
      join public.markets m on m.code = r.market_code
      left join public.profiles pp on pp.id = tp.passenger_id
      left join public.profiles dp on dp.id = tp.driver_id
      where (p_market is null or r.market_code = p_market)
        and (tp.created_at at time zone m.timezone)::date between p_from and p_to
      order by tp.created_at desc limit 20000) x;

  else
    raise exception 'unknown_export';
  end if;

  v_rows := json_array_length(v);
  perform public.log_admin_action('export', 'export', p_kind,
    jsonb_build_object('market', p_market, 'from', p_from, 'to', p_to, 'rows', v_rows));
  return v;
end $$;

revoke all on function public.admin_export(text, text, date, date), public.money_units(bigint, text), public.ride_ref(uuid)
  from public, anon;
grant execute on function public.admin_export(text, text, date, date) to authenticated;
grant execute on function public.money_units(bigint, text), public.ride_ref(uuid) to authenticated;
