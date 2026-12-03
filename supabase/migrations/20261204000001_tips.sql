-- Tips: after a finished trip the rider can add a tip. ALL of it goes to the driver (no commission).
-- Paid by card (saved card, charged at once) or M-Pesa (PIN prompt on the rider's phone). Cash tips need no app.
-- Flow: create_tip() checks the rules and makes a 'pending' tip → the tip-pay Edge Function charges it →
-- when it is marked 'paid', a 'tip' entry credits the driver's balance and the driver is notified.

alter table public.markets
  add column tip_presets integer[] not null default '{}'::integer[];
comment on column public.markets.tip_presets is 'Quick tip amounts shown to riders, in the smallest money unit (e.g. KES 50 = 50, $2 = 200). Empty = tipping off.';
update public.markets set tip_presets = '{50,100,200}' where currency = 'KES';
update public.markets set tip_presets = '{200,300,500}' where currency = 'USD';

create table public.ride_tips (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  driver_id uuid not null references public.drivers (id) on delete cascade,
  amount integer not null check (amount > 0),
  currency text not null,
  method public.payment_method not null check (method in ('card', 'mpesa')),
  status public.payment_status not null default 'pending',
  phone text,
  checkout_request_id text unique,
  merchant_request_id text,
  mpesa_receipt text unique,
  stripe_payment_intent_id text,
  result_code text,
  result_desc text,
  mpesa_checked_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One tip per trip (a failed attempt can be tried again).
create unique index ride_tips_one_per_ride on public.ride_tips (ride_id) where status in ('pending', 'paid');
create index ride_tips_driver_idx on public.ride_tips (driver_id, created_at desc);
alter table public.ride_tips enable row level security;
revoke all on public.ride_tips from anon, authenticated;
grant select on public.ride_tips to authenticated;
grant all on public.ride_tips to service_role;
create policy ride_tips_read on public.ride_tips for select to authenticated
  using ((select auth.uid()) in (passenger_id, driver_id) or (select public.is_admin()));

alter table public.driver_ledger drop constraint driver_ledger_kind_check;
alter table public.driver_ledger add constraint driver_ledger_kind_check
  check (kind in ('cash_commission', 'trip_earnings', 'payout', 'driver_payment', 'adjustment', 'tip'));
create unique index driver_ledger_one_tip_per_ride on public.driver_ledger (ride_id) where kind = 'tip';

/** Largest tip allowed on a trip: the fare, or 4× the biggest quick amount on small fares. */
create or replace function public.tip_max(p_fare integer, p_presets integer[])
returns integer language sql immutable set search_path = public, pg_temp
as $$ select greatest(coalesce(p_fare, 0), 4 * coalesce((select max(x) from unnest(p_presets) x), 0)) $$;

/** Rider: start a tip on a finished trip. Returns the pending tip; the app then calls tip-pay. */
create or replace function public.create_tip(p_ride_id uuid, p_amount integer, p_method public.payment_method)
returns public.ride_tips
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; m public.markets; t public.ride_tips;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id for update;
  if r.id is null or r.passenger_id <> auth.uid() then raise exception 'not_your_ride' using errcode = '42501'; end if;
  if r.status <> 'completed' or r.driver_id is null then raise exception 'tip_trip_not_finished'; end if;
  if coalesce(r.completed_at, r.requested_at) < now() - interval '3 days' then raise exception 'tip_too_late'; end if;
  select * into m from public.markets where code = r.market_code;
  if coalesce(cardinality(m.tip_presets), 0) = 0 then raise exception 'tips_not_available'; end if;
  if p_amount is null or p_amount < 1 or p_amount > public.tip_max(r.fare, m.tip_presets) then raise exception 'tip_bad_amount'; end if;
  if p_method is null or p_method not in ('card', 'mpesa') or not (p_method = any (m.payment_methods)) then
    raise exception 'payment_method_not_available';
  end if;
  if p_method = 'card' and not exists (select 1 from public.stripe_customers where user_id = auth.uid() and payment_method_id is not null) then
    raise exception 'no_card';
  end if;
  if exists (select 1 from public.ride_tips where ride_id = r.id and status = 'paid') then raise exception 'tip_already_paid'; end if;
  -- A newer attempt replaces one still waiting (e.g. the rider ignored the M-Pesa prompt).
  if exists (select 1 from public.ride_tips where ride_id = r.id and status = 'pending' and updated_at > now() - interval '90 seconds') then
    raise exception 'payment_in_progress';
  end if;
  update public.ride_tips set status = 'failed', result_code = 'replaced', result_desc = 'Replaced by a new attempt', updated_at = now()
   where ride_id = r.id and status = 'pending';

  insert into public.ride_tips (ride_id, passenger_id, driver_id, amount, currency, method)
  values (r.id, r.passenger_id, r.driver_id, p_amount, r.currency, p_method)
  returning * into t;
  return t;
end $$;

-- Paid → credit the driver once and tell them.
create or replace function public.ride_tip_paid()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_decimals integer; v_name text;
begin
  if new.status <> 'paid' or old.status = 'paid' then return new; end if;
  if exists (select 1 from public.driver_ledger where ride_id = new.ride_id and kind = 'tip') then return new; end if;
  insert into public.driver_ledger (driver_id, kind, amount, currency, ride_id, reference, note)
  values (new.driver_id, 'tip', new.amount, new.currency, new.ride_id,
          coalesce(new.mpesa_receipt, new.stripe_payment_intent_id), 'Tip from your passenger');
  select m.currency_decimals into v_decimals from public.rides r join public.markets m on m.code = r.market_code where r.id = new.ride_id;
  select split_part(full_name, ' ', 1) into v_name from public.profiles where id = new.passenger_id;
  perform public.push_notify(new.driver_id, 'You got a tip! 🎉',
    coalesce(nullif(v_name, ''), 'Your passenger') || ' tipped you ' ||
    public.format_money(new.amount, new.currency, coalesce(v_decimals, 0)) || '. It is added to your balance.',
    '/driver/ride/' || new.ride_id, 'tip-' || new.ride_id);
  return new;
end $$;
create trigger ride_tip_paid after update of status on public.ride_tips
  for each row execute function public.ride_tip_paid();

/** M-Pesa tips waiting over 90 seconds, not checked in the last minute (for the every-minute re-check). */
create or replace function public.tip_mpesa_to_recheck(p_limit integer default 10)
returns setof public.ride_tips
language sql stable security definer set search_path = public, pg_temp
as $$
  select * from public.ride_tips
   where status = 'pending' and method = 'mpesa' and checkout_request_id is not null
     and updated_at < now() - interval '90 seconds'
     and updated_at > now() - interval '2 days'
     and (mpesa_checked_at is null or mpesa_checked_at < now() - interval '60 seconds')
   order by updated_at
   limit p_limit
$$;

create or replace function public.mpesa_recheck_dispatch()
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare cfg public.push_config;
begin
  if not exists (select 1 from public.mpesa_payments_to_recheck(1))
     and not exists (select 1 from public.driver_mpesa_to_recheck(1))
     and not exists (select 1 from public.tip_mpesa_to_recheck(1)) then return; end if;
  select * into cfg from public.push_config where id;
  if cfg.function_url is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  perform net.http_post(
    url := regexp_replace(cfg.function_url, '/push-send/?$', '/mpesa-reconcile'),
    body := '{}'::jsonb,
    params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', cfg.trigger_secret),
    timeout_milliseconds := 30000
  );
exception when others then
  raise warning 'mpesa recheck dispatch failed: %', sqlerrm;
end $$;

revoke all on function public.create_tip(uuid, integer, public.payment_method), public.tip_max(integer, integer[]) from public, anon;
grant execute on function public.create_tip(uuid, integer, public.payment_method), public.tip_max(integer, integer[]) to authenticated;
revoke all on function public.ride_tip_paid(), public.tip_mpesa_to_recheck(integer) from public, anon, authenticated;
grant execute on function public.tip_mpesa_to_recheck(integer) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.ride_tips;
  end if;
end $$;
