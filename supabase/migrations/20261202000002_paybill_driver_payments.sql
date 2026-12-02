-- Lift Me — drivers pay what they owe through Lift Me's M-Pesa Paybill; the money is recognised automatically.
--
-- The driver pays from their phone: Lipa na M-Pesa → Paybill → business number = Lift Me's Paybill,
-- account number = their own phone number (07…). Safaricom then calls our Edge Function `paybill-confirm`
-- (M-Pesa "C2B" confirmation); record_paybill_payment finds the driver by that phone number, adds a
-- driver_payment to their wallet (so "You owe Lift Me" goes down at once) and tells them.
-- A payment whose account number matches no driver is kept as "unmatched" for an admin to assign.
-- Also: after every cash trip the driver is told the commission added and their new total.

alter table public.markets add column mpesa_paybill text not null default ''
  check (mpesa_paybill = '' or mpesa_paybill ~ '^[0-9]{5,7}$');
comment on column public.markets.mpesa_paybill is 'Lift Me''s M-Pesa Paybill number shown to drivers (account number = their phone). Empty = not shown.';

create table public.paybill_payments (
  id uuid primary key default gen_random_uuid(),
  trans_id text not null unique,           -- M-Pesa transaction code, e.g. RKT3ABC123
  amount integer not null check (amount > 0),
  currency text not null default 'KES',
  account_ref text not null default '',    -- what the payer typed as the account number
  msisdn text,                             -- payer's phone as Safaricom sends it (may be masked)
  payer_name text,
  shortcode text,
  driver_id uuid references public.drivers (id) on delete set null,
  status text not null check (status in ('matched', 'unmatched')),
  matched_by uuid references public.profiles (id),
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index paybill_payments_status_idx on public.paybill_payments (status, created_at desc);
alter table public.paybill_payments enable row level security;
create policy paybill_payments_read on public.paybill_payments for select to authenticated
  using (public.is_admin() or driver_id = auth.uid());
revoke all on public.paybill_payments from anon, authenticated;
grant select on public.paybill_payments to authenticated;

/** "0712 345 678" / "254712345678" / "+254712345678" / "712345678" -> "+254712345678" (Kenyan mobiles). */
create or replace function public.kenyan_phone(p_text text)
returns text language sql immutable set search_path = public, pg_temp
as $$
  select case
    when d ~ '^254[17][0-9]{8}$' then '+' || d
    when d ~ '^0[17][0-9]{8}$' then '+254' || substr(d, 2)
    when d ~ '^[17][0-9]{8}$' then '+254' || d
  end
  from (select regexp_replace(coalesce(p_text, ''), '\D', '', 'g') as d) x;
$$;

/** The money reached the driver's wallet: tell them where they stand now. */
create or replace function public.paybill_credit_driver(p_payment public.paybill_payments, p_driver uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_after integer; v_dec integer;
begin
  insert into public.driver_ledger (driver_id, kind, amount, currency, reference, note)
  values (p_driver, 'driver_payment', p_payment.amount, p_payment.currency, p_payment.trans_id, 'Paid by M-Pesa Paybill')
  returning balance_after into v_after;
  select coalesce(m.currency_decimals, 0) into v_dec from public.drivers d join public.markets m on m.code = d.market_code where d.id = p_driver;
  perform public.push_notify(p_driver, 'Payment received ✅',
    public.format_money(p_payment.amount, p_payment.currency, coalesce(v_dec, 0)) || ' received (' || p_payment.trans_id || '). ' ||
    case when v_after < 0 then 'You now owe Lift Me ' || public.format_money(-v_after, p_payment.currency, coalesce(v_dec, 0)) || '.'
         when v_after = 0 then 'Your balance is cleared.'
         else 'Lift Me now owes you ' || public.format_money(v_after, p_payment.currency, coalesce(v_dec, 0)) || '.' end,
    '/driver/earnings', 'wallet');
end $$;

/**
 * Called by the Edge Function with each Paybill payment Safaricom confirms. Safe to call twice with the same
 * transaction code (the second call changes nothing).
 */
create or replace function public.record_paybill_payment(p_trans_id text, p_amount numeric, p_account text, p_msisdn text,
                                                         p_name text, p_shortcode text, p_raw jsonb)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_phone text; v_driver uuid; p public.paybill_payments;
begin
  if coalesce(trim(p_trans_id), '') = '' or p_amount is null or p_amount <= 0 then raise exception 'bad_payment'; end if;
  if exists (select 1 from public.paybill_payments where trans_id = trim(p_trans_id)) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  -- The account number is the driver's phone; fall back to the paying phone if Safaricom sends it unmasked.
  v_phone := coalesce(public.kenyan_phone(p_account), public.kenyan_phone(p_msisdn));
  if v_phone is not null then
    select d.id into v_driver from public.drivers d join public.profiles pr on pr.id = d.id
     where pr.phone = v_phone and d.market_code in (select code from public.markets where currency = 'KES')
     order by d.status = 'approved' desc limit 1;
  end if;

  insert into public.paybill_payments (trans_id, amount, account_ref, msisdn, payer_name, shortcode, driver_id, status, raw)
  values (trim(p_trans_id), round(p_amount)::integer, left(coalesce(trim(p_account), ''), 40), left(p_msisdn, 40), left(p_name, 80),
          left(p_shortcode, 10), v_driver, case when v_driver is null then 'unmatched' else 'matched' end, coalesce(p_raw, '{}'::jsonb))
  returning * into p;

  if v_driver is not null then perform public.paybill_credit_driver(p, v_driver); end if;
  return jsonb_build_object('ok', true, 'matched', v_driver is not null);
end $$;

/** Admin: give an unmatched payment to the right driver (found by their phone number). */
create or replace function public.admin_assign_paybill_payment(p_id uuid, p_driver_phone text)
returns public.paybill_payments
language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.paybill_payments; v_driver uuid;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into p from public.paybill_payments where id = p_id for update;
  if p.id is null then raise exception 'payment_not_found'; end if;
  if p.status <> 'unmatched' then raise exception 'payment_already_matched'; end if;
  select d.id into v_driver from public.drivers d join public.profiles pr on pr.id = d.id
   where pr.phone = public.kenyan_phone(p_driver_phone);
  if v_driver is null then raise exception 'driver_not_found'; end if;
  update public.paybill_payments set driver_id = v_driver, status = 'matched', matched_by = auth.uid() where id = p.id returning * into p;
  perform public.paybill_credit_driver(p, v_driver);
  perform public.log_admin_action('paybill_payment_assigned', 'paybill_payment', p.id::text,
    jsonb_build_object('trans_id', p.trans_id, 'driver_id', v_driver, 'amount', p.amount));
  return p;
end $$;

-- After each cash trip: "commission added, you now owe …".
create or replace function public.notify_cash_commission()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_limit integer; v_dec integer;
begin
  select m.driver_debt_limit, coalesce(m.currency_decimals, 0) into v_limit, v_dec
    from public.drivers d join public.markets m on m.code = d.market_code where d.id = new.driver_id;
  if new.amount < 0 then
    perform public.push_notify(new.driver_id, 'Cash trip: commission added',
      public.format_money(-new.amount, new.currency, v_dec) || ' commission on your cash trip. ' ||
      case when new.balance_after < 0 then 'You now owe Lift Me ' || public.format_money(-new.balance_after, new.currency, v_dec)
           else 'Your balance: ' || public.format_money(new.balance_after, new.currency, v_dec) || ' in your favour' end ||
      coalesce(' (you can owe up to ' || public.format_money(v_limit, new.currency, v_dec) || ')', '') || '.',
      '/driver/earnings', 'wallet');
  end if;
  return new;
end $$;
create trigger notify_cash_commission after insert on public.driver_ledger
  for each row when (new.kind = 'cash_commission') execute function public.notify_cash_commission();

revoke all on function public.kenyan_phone(text), public.paybill_credit_driver(public.paybill_payments, uuid),
  public.record_paybill_payment(text, numeric, text, text, text, text, jsonb), public.notify_cash_commission() from public, anon, authenticated;
grant execute on function public.record_paybill_payment(text, numeric, text, text, text, text, jsonb) to service_role;
revoke all on function public.admin_assign_paybill_payment(uuid, text) from public, anon;
grant execute on function public.admin_assign_paybill_payment(uuid, text) to authenticated;
