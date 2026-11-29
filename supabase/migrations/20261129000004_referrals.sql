-- Lift Me — "Invite friends": personal referral codes and thank-you rewards. Built on promo codes.
--
--  * Every passenger can get a personal code (kind 'referral', e.g. JOSEPH4821, valid in every country).
--    A friend who uses it gets markets.referral_friend_percent off their FIRST ride (capped at
--    referral_friend_max). Nobody can use their own code.
--  * When that friend completes their first ride, the inviter automatically gets a one-time thank-you code
--    (kind 'reward', only usable by them, in that country, valid 90 days): referral_reward_percent off,
--    capped at referral_reward_max. They're told by notification.
--  * Off until the admin sets the percentages (Admin → Pricing → country card → Invite friends).
--  * As with promo codes, Lift Me pays the discount; drivers earn on the full fare.

alter table public.markets
  add column referral_friend_percent integer not null default 0 check (referral_friend_percent between 0 and 100),
  add column referral_friend_max integer check (referral_friend_max > 0),
  add column referral_reward_percent integer not null default 0 check (referral_reward_percent between 0 and 100),
  add column referral_reward_max integer check (referral_reward_max > 0);

alter table public.promo_codes
  add column kind text not null default 'promo' check (kind in ('promo', 'referral', 'reward')),
  add column owner_id uuid references public.profiles (id) on delete cascade,
  alter column market_code drop not null;
alter table public.promo_codes add constraint promo_codes_market_needed check (kind = 'referral' or market_code is not null);
alter table public.promo_codes add constraint promo_codes_owner_needed check (kind = 'promo' or owner_id is not null);
create unique index promo_codes_one_referral_each on public.promo_codes (owner_id) where kind = 'referral';
-- Passengers see their own referral code and thank-you rewards (never other codes).
create policy promo_codes_own_select on public.promo_codes for select to authenticated using (owner_id = (select auth.uid()));

/** Discount a code gives this passenger on this fare (promo, referral or reward). Raises promo_* if it can't be used. */
create or replace function public.promo_discount_for(p_passenger_id uuid, p_market_code text, p_code text, p_fare integer)
returns integer
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare c public.promo_codes; m public.markets; v_used integer; v_mine integer; v_pct integer; v_cap integer; v_disc integer;
begin
  select * into c from public.promo_codes where code = upper(trim(p_code));
  if c.code is null or not c.is_active then raise exception 'promo_not_found'; end if;
  if c.kind = 'reward' and c.owner_id is distinct from p_passenger_id then raise exception 'promo_not_found'; end if;
  if c.kind = 'referral' and c.owner_id = p_passenger_id then raise exception 'promo_own_code'; end if;
  if now() < c.starts_at or (c.ends_at is not null and now() >= c.ends_at) then raise exception 'promo_expired'; end if;
  if c.market_code is not null and c.market_code <> p_market_code then raise exception 'promo_other_country'; end if;
  select count(*), count(*) filter (where passenger_id = p_passenger_id) into v_used, v_mine
    from public.rides where promo_code = c.code and status not in ('cancelled', 'no_driver_found');
  if c.max_uses is not null and v_used >= c.max_uses then raise exception 'promo_used_up'; end if;
  if v_mine >= c.uses_per_passenger then raise exception 'promo_already_used'; end if;
  if c.first_ride_only and exists (select 1 from public.rides where passenger_id = p_passenger_id and status = 'completed') then
    raise exception 'promo_first_ride_only';
  end if;

  v_pct := c.percent_off; v_cap := c.max_discount;
  if c.kind = 'referral' then
    select * into m from public.markets where code = p_market_code;
    if coalesce(m.referral_friend_percent, 0) = 0 then raise exception 'referrals_off'; end if;
    -- One invite per new rider, whoever's code it is.
    if exists (select 1 from public.rides r join public.promo_codes pc on pc.code = r.promo_code
                where r.passenger_id = p_passenger_id and pc.kind = 'referral' and r.status not in ('cancelled', 'no_driver_found')) then
      raise exception 'promo_already_used';
    end if;
    v_pct := m.referral_friend_percent; v_cap := m.referral_friend_max;
  end if;
  v_disc := round(p_fare * v_pct / 100.0)::integer;
  if v_cap is not null then v_disc := least(v_disc, v_cap); end if;
  return greatest(least(v_disc, p_fare), 0);
end $$;

/** Passenger: my invite code (made on first use), how many friends rode with it, my unused rewards. */
create or replace function public.get_my_referral()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_profile public.profiles; c public.promo_codes; v_base text; v_code text; v_try integer := 0;
begin
  v_profile := public.assert_active_user();
  if v_profile.role <> 'passenger' then raise exception 'passengers_only' using errcode = '42501'; end if;
  select * into c from public.promo_codes where owner_id = v_profile.id and kind = 'referral';
  if c.code is null then
    v_base := left(upper(regexp_replace(split_part(coalesce(v_profile.full_name, ''), ' ', 1), '[^A-Za-z]', '', 'g')), 8);
    if length(v_base) < 3 then v_base := 'LIFT'; end if;
    loop
      v_code := v_base || lpad((floor(random() * 10000))::int::text, 4, '0');
      exit when not exists (select 1 from public.promo_codes where code = v_code);
      v_try := v_try + 1;
      if v_try > 20 then v_base := v_base || 'X'; end if;
    end loop;
    insert into public.promo_codes (code, kind, owner_id, market_code, description, percent_off, first_ride_only, uses_per_passenger)
    values (v_code, 'referral', v_profile.id, null,
            'Invite from ' || coalesce(nullif(split_part(v_profile.full_name, ' ', 1), ''), 'a friend'), 1, true, 1)
    returning * into c;
  end if;
  return jsonb_build_object(
    'code', c.code,
    'friends_rode', (select count(distinct passenger_id) from public.rides where promo_code = c.code and status = 'completed'),
    'rewards', coalesce((
      select jsonb_agg(jsonb_build_object('code', p.code, 'market_code', p.market_code, 'percent_off', p.percent_off,
                                          'max_discount', p.max_discount, 'ends_at', p.ends_at) order by p.created_at)
        from public.promo_codes p
       where p.owner_id = v_profile.id and p.kind = 'reward' and p.is_active and (p.ends_at is null or p.ends_at > now())
         and not exists (select 1 from public.rides r where r.promo_code = p.code and r.status not in ('cancelled', 'no_driver_found'))), '[]'::jsonb),
    'markets', coalesce((
      select jsonb_agg(jsonb_build_object('code', m.code, 'name', m.name, 'currency', m.currency, 'currency_decimals', m.currency_decimals,
                                          'friend_percent', m.referral_friend_percent, 'friend_max', m.referral_friend_max,
                                          'reward_percent', m.referral_reward_percent, 'reward_max', m.referral_reward_max) order by m.sort_order)
        from public.markets m where m.is_active and m.referral_friend_percent > 0), '[]'::jsonb));
end $$;

/** A friend's first completed ride with a referral code → a thank-you code for the inviter. */
create or replace function public.referral_reward_on_complete()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.promo_codes; m public.markets; v_code text;
begin
  if new.status <> 'completed' or old.status = 'completed' or new.promo_code is null then return new; end if;
  select * into c from public.promo_codes where code = new.promo_code and kind = 'referral';
  if c.code is null then return new; end if;
  select * into m from public.markets where code = new.market_code;
  if coalesce(m.referral_reward_percent, 0) = 0 then return new; end if;
  if exists (select 1 from public.promo_codes where kind = 'reward' and owner_id = c.owner_id and description like '%' || new.id::text) then return new; end if;
  loop
    v_code := 'THANKS' || lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.promo_codes where code = v_code);
  end loop;
  insert into public.promo_codes (code, kind, owner_id, market_code, description, percent_off, max_discount,
                                  max_uses, uses_per_passenger, ends_at)
  values (v_code, 'reward', c.owner_id, m.code, 'Thank-you reward for inviting a friend · ride ' || new.id::text,
          m.referral_reward_percent, m.referral_reward_max, 1, 1, now() + interval '90 days');
  perform public.push_notify(c.owner_id, 'Your friend took their first ride 🎉',
    'Thank you for inviting them! Use code ' || v_code || ' for ' || m.referral_reward_percent || '% off your next ride.',
    '/passenger/invite', 'referral');
  return new;
exception when others then
  raise warning 'referral reward failed: %', sqlerrm;
  return new;
end $$;
create trigger referral_reward_on_complete after update of status on public.rides
  for each row execute function public.referral_reward_on_complete();

revoke all on function public.referral_reward_on_complete() from public, anon, authenticated;
revoke all on function public.get_my_referral() from public, anon;
grant execute on function public.get_my_referral() to authenticated;
