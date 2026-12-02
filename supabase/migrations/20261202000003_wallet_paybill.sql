-- Driver wallet also says how to pay by Paybill: Lift Me's Paybill number (markets.mpesa_paybill, empty = not set)
-- and the account number to type = the driver's own phone in local 07… form (what record_paybill_payment matches).
create or replace function public.get_my_wallet()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare d public.drivers; m public.markets; v_phone text;
begin
  perform public.assert_active_user();
  select * into d from public.drivers where id = auth.uid();
  if d.id is null then raise exception 'not_a_driver' using errcode = '42501'; end if;
  select * into m from public.markets where code = d.market_code;
  select public.kenyan_phone(p.phone) into v_phone from public.profiles p where p.id = d.id;
  return jsonb_build_object(
    'balance', d.wallet_balance,
    'currency', coalesce(m.currency, 'KES'),
    'currency_decimals', coalesce(m.currency_decimals, 0),
    'debt_limit', m.driver_debt_limit,
    'over_limit', coalesce(d.wallet_balance < -m.driver_debt_limit, false),
    'payment_instructions', coalesce(m.driver_payment_instructions, ''),
    'launch_offer', public.driver_launch_offer(d.id, d.market_code),
    'can_pay_mpesa', coalesce(m.currency = 'KES' and 'mpesa' = any (m.payment_methods), false),
    'paybill', case when coalesce(m.mpesa_paybill, '') <> '' and m.currency = 'KES' and v_phone is not null
      then jsonb_build_object('number', m.mpesa_paybill, 'account', '0' || substr(v_phone, 5)) end,
    'entries', coalesce((
      select jsonb_agg(to_jsonb(e) - 'driver_id' - 'created_by' order by e.id desc)
        from (select * from public.driver_ledger where driver_id = d.id order by id desc limit 50) e), '[]'::jsonb));
end $$;
