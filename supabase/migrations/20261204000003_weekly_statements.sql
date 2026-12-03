-- Weekly statement for drivers. Every Monday from 08:00 (each market's own time) each driver who drove last week
-- gets a notification with a summary (trips, earnings, commission, tips, what they owe), and the statement is kept
-- so they can look back at it in Earnings → Weekly statements.

create table public.driver_statements (
  driver_id uuid not null references public.drivers (id) on delete cascade,
  week_start date not null,                   -- Monday, in the market's time zone
  currency text not null,
  currency_decimals integer not null default 0,
  trips integer not null default 0,
  cash_trips integer not null default 0,
  fares integer not null default 0,           -- what riders paid for the trips
  earnings integer not null default 0,        -- the driver's share
  commission integer not null default 0,      -- Lift Me's commission
  tips integer not null default 0,
  balance integer not null default 0,         -- balance when the statement was made (negative = owes Lift Me)
  created_at timestamptz not null default now(),
  primary key (driver_id, week_start)
);
alter table public.driver_statements enable row level security;
revoke all on public.driver_statements from anon, authenticated;
grant select on public.driver_statements to authenticated;
create policy driver_statements_read on public.driver_statements for select to authenticated
  using (driver_id = (select auth.uid()) or (select public.is_admin()));

/** Makes (once) the statement of one driver for the week starting p_week_start (a Monday, market time). */
create or replace function public.build_driver_statement(p_driver_id uuid, p_week_start date)
returns public.driver_statements
language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.drivers; m public.markets; s public.driver_statements;
        v_from timestamptz; v_to timestamptz;
begin
  select * into d from public.drivers where id = p_driver_id;
  select * into m from public.markets where code = d.market_code;
  if d.id is null or m.code is null then return null; end if;
  v_from := p_week_start::timestamp at time zone m.timezone;
  v_to := (p_week_start + 7)::timestamp at time zone m.timezone;

  insert into public.driver_statements (driver_id, week_start, currency, currency_decimals, trips, cash_trips, fares,
                                        earnings, commission, tips, balance)
  select d.id, p_week_start, m.currency, m.currency_decimals,
         count(r.id), count(r.id) filter (where r.payment_method = 'cash'),
         coalesce(sum(r.fare), 0), coalesce(sum(r.driver_earnings), 0), coalesce(sum(r.platform_commission), 0),
         coalesce((select sum(amount) from public.driver_ledger l
                    where l.driver_id = d.id and l.kind = 'tip' and l.created_at >= v_from and l.created_at < v_to), 0),
         d.wallet_balance
    from public.rides r
   where r.driver_id = d.id and r.status = 'completed' and r.completed_at >= v_from and r.completed_at < v_to
  on conflict (driver_id, week_start) do nothing
  returning * into s;
  return s;
end $$;

/** Sends last week's statements once it is Monday 08:00 or later in each market. Runs every hour. */
create or replace function public.weekly_statements_tick()
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare m public.markets; v_local timestamp; v_week date; d record; s public.driver_statements; v_sent integer := 0; v_text text;
begin
  for m in select * from public.markets where is_active loop
    v_local := now() at time zone m.timezone;
    -- Last week's Monday; wait until Monday 08:00 local before sending.
    v_week := (date_trunc('week', v_local) - interval '7 days')::date;
    if v_local < date_trunc('week', v_local) + interval '8 hours' then continue; end if;
    for d in
      select distinct r.driver_id from public.rides r join public.drivers dr on dr.id = r.driver_id
       where dr.market_code = m.code and r.status = 'completed'
         and r.completed_at >= (v_week::timestamp at time zone m.timezone)
         and r.completed_at < ((v_week + 7)::timestamp at time zone m.timezone)
         and not exists (select 1 from public.driver_statements x where x.driver_id = r.driver_id and x.week_start = v_week)
       limit 500
    loop
      s := public.build_driver_statement(d.driver_id, v_week);
      if s.driver_id is null then continue; end if;
      v_text := s.trips || case when s.trips = 1 then ' trip' else ' trips' end
        || ' · you earned ' || public.format_money(s.earnings, s.currency, s.currency_decimals)
        || case when s.tips > 0 then ' + ' || public.format_money(s.tips, s.currency, s.currency_decimals) || ' tips' else '' end
        || case when s.balance < 0 then '. You owe Lift Me ' || public.format_money(-s.balance, s.currency, s.currency_decimals) || '.'
                when s.balance > 0 then '. Lift Me owes you ' || public.format_money(s.balance, s.currency, s.currency_decimals) || '.'
                else '.' end;
      perform public.push_notify(s.driver_id, 'Your week on Lift Me', v_text, '/driver/statements', 'statement-' || s.week_start);
      v_sent := v_sent + 1;
    end loop;
  end loop;
  return v_sent;
end $$;

revoke all on function public.build_driver_statement(uuid, date), public.weekly_statements_tick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lift-me-weekly-statements', '7 * * * *', 'select public.weekly_statements_tick()');
  end if;
end $$;
