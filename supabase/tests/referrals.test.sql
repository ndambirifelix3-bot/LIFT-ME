-- Lift Me — invite friends (referral codes) and thank-you rewards.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';
update public.markets set cancellation_fee = 0, referral_friend_percent = 0, referral_reward_percent = 0 where code = 'nairobi';

-- a1 (an existing rider) gets their invite code.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table ref as select public.get_my_referral() as j;
select t.ok((select j ->> 'code' from ref) ~ '^[A-Z]{3,9}[0-9]{4}$', 'invite code like PAULA1234');
select t.ok((public.get_my_referral() ->> 'code') = (select j ->> 'code' from ref), 'same code every time');
select t.ok((select count(*) from public.promo_codes) = 1, 'a rider sees only their own code');
reset role;
grant select on ref to authenticated;

-- A brand-new rider (a3) uses it.
insert into auth.users (id, phone, phone_confirmed_at) values ('00000000-0000-0000-0000-0000000000a3', '254700000333', now()) on conflict do nothing;
update public.profiles set role = 'passenger', full_name = 'New Friend' where id = '00000000-0000-0000-0000-0000000000a3';
create or replace function t.book_as(p_user uuid, p_code text) returns uuid language plpgsql as $$
declare q public.quotes; r public.rides;
begin
  reset role;
  q := public.create_quote(p_user, -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null);
  set role authenticated;
  perform t.as_user(p_user);
  r := public.request_ride(q.id, 'lift', 'cash', p_code);
  reset role;
  return r.id;
end $$;
select t.expect_error($$select t.book_as('00000000-0000-0000-0000-0000000000a3', (select j ->> 'code' from ref))$$, '%referrals_off%');
update public.markets set referral_friend_percent = 50, referral_friend_max = 150, referral_reward_percent = 30, referral_reward_max = 100 where code = 'nairobi';
select t.expect_error($$select t.book_as('00000000-0000-0000-0000-0000000000a1', (select j ->> 'code' from ref))$$, '%promo_own_code%');
create temp table fr as select t.book_as('00000000-0000-0000-0000-0000000000a3', lower((select j ->> 'code' from ref))) as id;
grant select on fr to authenticated;
select t.ok((select promo_discount > 0 and promo_discount <= 150 from public.rides where id = (select id from fr)), 'friend gets 50% off (max 150)');

-- Friend's first trip completes → inviter gets a thank-you code, once.
delete from public.push_outbox;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.accept_ride((select id from fr));
select public.driver_arrived((select id from fr));
select public.start_trip((select id from fr));
select public.complete_trip((select id from fr));
reset role;
select t.ok((select count(*) from public.promo_codes where kind = 'reward' and owner_id = '00000000-0000-0000-0000-0000000000a1') = 1, 'inviter rewarded');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1' and title like 'Your friend took%'), 'inviter told');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table rw as select public.get_my_referral() as j;
select t.ok((select (j ->> 'friends_rode')::int from rw) = 1 and jsonb_array_length((select j -> 'rewards' from rw)) = 1, 'inviter sees 1 friend + 1 reward');
reset role;
grant select on rw to authenticated;

-- The reward: only the inviter can use it, once.
select t.expect_error($$select t.book_as('00000000-0000-0000-0000-0000000000a3', (select j -> 'rewards' -> 0 ->> 'code' from rw))$$, '%promo_not_found%');
create temp table rr as select t.book_as('00000000-0000-0000-0000-0000000000a1', (select j -> 'rewards' -> 0 ->> 'code' from rw)) as id;
select t.ok((select promo_discount > 0 and promo_discount <= 100 from public.rides where id = (select id from rr)), 'inviter uses the reward (30%, max 100)');
reset role;
update public.rides set status = 'cancelled' where status in ('searching', 'accepted', 'arrived', 'in_progress');
-- The friend can't use another invite code now (not their first ride any more).
update public.markets set referral_friend_percent = 0, referral_reward_percent = 0 where code = 'nairobi';
\warn 'referrals.test.sql: ALL PASSED'
