-- Lift Me — Kenya, for now: drivers pay commission through a bank Paybill (e.g. Equity 247247) into ONE fixed
-- account number (the owner's bank account), then type their M-Pesa confirmation code in the app ("I've paid").
-- The bank does not tell us about the payment, so the admin checks the bank statement and confirms or rejects
-- each claim. Confirming credits the driver's wallet exactly like an automatic Paybill payment.
--
-- The bank account number is private: it lives in market_payment_accounts (admin-only), never in the public
-- markets table. Drivers see it only through get_my_wallet, and only while they owe money.

create table public.market_payment_accounts (
  market_code text primary key references public.markets (code) on delete cascade,
  paybill_account text not null default '' check (paybill_account = '' or paybill_account ~ '^[A-Za-z0-9]{4,20}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);
comment on table public.market_payment_accounts is 'Private payment details per market. paybill_account set = drivers pay markets.mpesa_paybill with this fixed account number and type their M-Pesa code; an admin confirms.';
alter table public.market_payment_accounts enable row level security;
revoke all on public.market_payment_accounts from anon, authenticated;
grant select, insert, update on public.market_payment_accounts to authenticated;   -- admins only (RLS)
grant all on public.market_payment_accounts to service_role;
create policy market_payment_accounts_admin on public.market_payment_accounts for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create or replace function public.market_payment_accounts_stamp()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger market_payment_accounts_stamp before insert or update on public.market_payment_accounts
  for each row execute function public.market_payment_accounts_stamp();

-- Claims: 'claimed' (driver says they paid, waiting for the admin) and 'rejected' (admin could not find it).
alter table public.paybill_payments drop constraint paybill_payments_status_check;
alter table public.paybill_payments add constraint paybill_payments_status_check
  check (status in ('matched', 'unmatched', 'claimed', 'rejected'));
alter table public.paybill_payments add column reviewed_at timestamptz;
alter table public.paybill_payments add column review_note text;

/** Driver: "I've paid" — the M-Pesa confirmation code and the amount sent. */
create or replace function public.driver_claim_paybill_payment(p_trans_id text, p_amount integer)
returns public.paybill_payments
language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.drivers; m public.markets; v_account text; v_code text; p public.paybill_payments; v_phone text; v_admin uuid;
begin
  perform public.assert_active_user();
  select * into d from public.drivers where id = auth.uid();
  if d.id is null then raise exception 'not_a_driver' using errcode = '42501'; end if;
  select * into m from public.markets where code = d.market_code;
  select a.paybill_account into v_account from public.market_payment_accounts a where a.market_code = d.market_code;
  if m.currency is distinct from 'KES' or coalesce(m.mpesa_paybill, '') = '' or coalesce(v_account, '') = '' then
    raise exception 'paybill_claims_off';
  end if;
  v_code := upper(regexp_replace(coalesce(p_trans_id, ''), '\s', '', 'g'));
  if v_code !~ '^[A-Z0-9]{10}$' then raise exception 'bad_mpesa_code'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 300000 then raise exception 'bad_amount'; end if;
  if exists (select 1 from public.paybill_payments where trans_id = v_code) then raise exception 'mpesa_code_used'; end if;
  if (select count(*) from public.paybill_payments where driver_id = d.id and status = 'claimed') >= 5 then
    raise exception 'too_many_claims';
  end if;
  select pr.phone into v_phone from public.profiles pr where pr.id = d.id;

  insert into public.paybill_payments (trans_id, amount, currency, account_ref, msisdn, shortcode, driver_id, status, raw)
  values (v_code, p_amount, m.currency, v_account, v_phone, m.mpesa_paybill, d.id, 'claimed', '{"source":"driver_claim"}'::jsonb)
  returning * into p;

  for v_admin in select id from public.profiles where role = 'admin' loop
    perform public.push_notify(v_admin, 'Driver says they paid',
      public.format_money(p.amount, p.currency, coalesce(m.currency_decimals, 0)) || ' · M-Pesa code ' || p.trans_id ||
      '. Check your bank statement, then confirm it.', '/admin/paybill', 'paybill');
  end loop;
  return p;
end $$;

/** Admin: the money is in the bank — credit the driver. The amount can be corrected to what really arrived. */
create or replace function public.admin_confirm_paybill_claim(p_id uuid, p_amount integer default null)
returns public.paybill_payments
language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.paybill_payments;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into p from public.paybill_payments where id = p_id for update;
  if p.id is null then raise exception 'payment_not_found'; end if;
  if p.status <> 'claimed' then raise exception 'claim_already_reviewed'; end if;
  if p_amount is not null and (p_amount < 1 or p_amount > 300000) then raise exception 'bad_amount'; end if;
  update public.paybill_payments
     set status = 'matched', matched_by = auth.uid(), reviewed_at = now(), amount = coalesce(p_amount, amount),
         review_note = case when p_amount is not null and p_amount <> p.amount then 'Driver typed ' || p.amount else review_note end
   where id = p.id returning * into p;
  perform public.paybill_credit_driver(p, p.driver_id);
  perform public.log_admin_action('paybill_claim_confirmed', 'paybill_payment', p.id::text,
    jsonb_build_object('trans_id', p.trans_id, 'driver_id', p.driver_id, 'amount', p.amount));
  return p;
end $$;

/** Admin: no such payment in the bank (or the wrong amount) — tell the driver why. */
create or replace function public.admin_reject_paybill_claim(p_id uuid, p_reason text)
returns public.paybill_payments
language plpgsql security definer set search_path = public, pg_temp
as $$
declare p public.paybill_payments; v_reason text := left(nullif(trim(coalesce(p_reason, '')), ''), 200);
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  if v_reason is null then raise exception 'reason_required'; end if;
  select * into p from public.paybill_payments where id = p_id for update;
  if p.id is null then raise exception 'payment_not_found'; end if;
  if p.status <> 'claimed' then raise exception 'claim_already_reviewed'; end if;
  update public.paybill_payments set status = 'rejected', matched_by = auth.uid(), reviewed_at = now(), review_note = v_reason
   where id = p.id returning * into p;
  perform public.push_notify(p.driver_id, 'Payment not confirmed',
    'We could not confirm M-Pesa code ' || p.trans_id || ': ' || v_reason || ' Contact support if you did pay.',
    '/driver/earnings', 'wallet');
  perform public.log_admin_action('paybill_claim_rejected', 'paybill_payment', p.id::text,
    jsonb_build_object('trans_id', p.trans_id, 'driver_id', p.driver_id, 'reason', v_reason));
  return p;
end $$;

revoke all on function public.market_payment_accounts_stamp() from public, anon, authenticated;
revoke all on function public.driver_claim_paybill_payment(text, integer), public.admin_confirm_paybill_claim(uuid, integer),
  public.admin_reject_paybill_claim(uuid, text) from public, anon;
grant execute on function public.driver_claim_paybill_payment(text, integer), public.admin_confirm_paybill_claim(uuid, integer),
  public.admin_reject_paybill_claim(uuid, text) to authenticated;

-- Wallet: with a fixed account the driver sees that account (manual = type your code after paying) and their recent claims.
create or replace function public.get_my_wallet()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare d public.drivers; m public.markets; v_phone text; v_account text;
begin
  perform public.assert_active_user();
  select * into d from public.drivers where id = auth.uid();
  if d.id is null then raise exception 'not_a_driver' using errcode = '42501'; end if;
  select * into m from public.markets where code = d.market_code;
  select public.kenyan_phone(p.phone) into v_phone from public.profiles p where p.id = d.id;
  select nullif(a.paybill_account, '') into v_account from public.market_payment_accounts a where a.market_code = d.market_code;
  return jsonb_build_object(
    'balance', d.wallet_balance,
    'currency', coalesce(m.currency, 'KES'),
    'currency_decimals', coalesce(m.currency_decimals, 0),
    'debt_limit', m.driver_debt_limit,
    'over_limit', coalesce(d.wallet_balance < -m.driver_debt_limit, false),
    'payment_instructions', coalesce(m.driver_payment_instructions, ''),
    'launch_offer', public.driver_launch_offer(d.id, d.market_code),
    'can_pay_mpesa', coalesce(m.currency = 'KES' and 'mpesa' = any (m.payment_methods), false),
    'paybill', case when coalesce(m.mpesa_paybill, '') <> '' and m.currency = 'KES' then
      case when v_account is not null then jsonb_build_object('number', m.mpesa_paybill, 'account', v_account, 'manual', true)
           when v_phone is not null then jsonb_build_object('number', m.mpesa_paybill, 'account', '0' || substr(v_phone, 5), 'manual', false)
      end end,
    'paybill_claims', coalesce((
      select jsonb_agg(jsonb_build_object('trans_id', c.trans_id, 'amount', c.amount, 'status', c.status,
                                          'review_note', c.review_note, 'created_at', c.created_at) order by c.created_at desc)
        from (select * from public.paybill_payments where driver_id = d.id and raw ->> 'source' = 'driver_claim'
                and created_at > now() - interval '30 days' order by created_at desc limit 5) c), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(to_jsonb(e) - 'driver_id' - 'created_by' order by e.id desc)
        from (select * from public.driver_ledger where driver_id = d.id order by id desc limit 50) e), '[]'::jsonb));
end $$;
