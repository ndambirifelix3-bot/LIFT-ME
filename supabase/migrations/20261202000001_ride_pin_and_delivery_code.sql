-- Lift Me — safety codes.
--
-- Ride PIN: every ride gets a 4-digit PIN that only the passenger sees. The driver must enter it to start
--   the trip, so nobody gets into the wrong car (and a driver can't start someone else's trip).
-- Delivery code: package deliveries also get a 4-digit code for the RECEIVER. The driver must enter it to
--   complete the delivery, so a parcel can't be marked delivered without reaching the receiver.
-- The codes live in ride_secrets, readable only by the passenger (and admins) — never by the driver.
-- Wrong codes are counted; after 10 wrong tries that code is locked (the driver contacts support).
-- Each can be switched off per country: markets.ride_pin_required / delivery_code_required.

alter table public.markets
  add column ride_pin_required boolean not null default false,
  add column delivery_code_required boolean not null default false;
update public.markets set ride_pin_required = true, delivery_code_required = true;

create table public.ride_secrets (
  ride_id uuid primary key references public.rides (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  start_pin text not null check (start_pin ~ '^[0-9]{4}$'),
  delivery_code text check (delivery_code ~ '^[0-9]{4}$'),
  pin_attempts integer not null default 0,
  code_attempts integer not null default 0
);
alter table public.ride_secrets enable row level security;
create policy ride_secrets_passenger on public.ride_secrets for select to authenticated
  using (passenger_id = auth.uid() or public.is_admin());
revoke all on public.ride_secrets from anon, authenticated;
grant select on public.ride_secrets to authenticated;

create or replace function public.random_code4()
returns text language sql volatile set search_path = public, pg_temp
as $$ select lpad((floor(random() * 10000))::int::text, 4, '0'); $$;

create or replace function public.ride_secrets_create()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into public.ride_secrets (ride_id, passenger_id, start_pin, delivery_code)
  values (new.id, new.passenger_id, public.random_code4(), case when new.service = 'delivery' then public.random_code4() end)
  on conflict (ride_id) do nothing;
  return new;
end $$;
create trigger ride_secrets_create after insert on public.rides for each row execute function public.ride_secrets_create();

-- Rides already under way get codes too.
insert into public.ride_secrets (ride_id, passenger_id, start_pin, delivery_code)
select id, passenger_id, public.random_code4(), case when service = 'delivery' then public.random_code4() end
  from public.rides where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress')
on conflict (ride_id) do nothing;

-- ---------------------------------------------------------------------------
-- Start: start_trip(id) only works where no PIN is needed; otherwise start_trip_with_pin.
-- ---------------------------------------------------------------------------
create or replace function public.ride_pin_needed(r public.rides)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select ride_pin_required from public.markets where code = r.market_code), false)
     and exists (select 1 from public.ride_secrets where ride_id = r.id);
$$;

create or replace function public.start_trip(p_ride_id uuid)
returns public.rides
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid();
  if r.id is not null and public.ride_pin_needed(r) then raise exception 'ride_pin_needed'; end if;
  return public.driver_step(p_ride_id, 'arrived', 'in_progress');
end $$;

/** Driver: start the trip with the passenger's PIN. Returns {ok} or {ok:false, reason, attempts_left}. */
create or replace function public.start_trip_with_pin(p_ride_id uuid, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; s public.ride_secrets;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid() and status = 'arrived';
  if r.id is null then raise exception 'transition_not_allowed'; end if;
  if public.ride_pin_needed(r) then
    select * into s from public.ride_secrets where ride_id = r.id for update;
    if s.pin_attempts >= 10 then return jsonb_build_object('ok', false, 'reason', 'too_many_attempts', 'attempts_left', 0); end if;
    if coalesce(regexp_replace(p_pin, '\D', '', 'g'), '') <> s.start_pin then
      update public.ride_secrets set pin_attempts = pin_attempts + 1 where ride_id = r.id;
      return jsonb_build_object('ok', false, 'reason', 'wrong_pin', 'attempts_left', 9 - s.pin_attempts);
    end if;
  end if;
  perform public.driver_step(p_ride_id, 'arrived', 'in_progress');
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Complete: deliveries need the receiver's code (complete_delivery); the old body becomes internal.
-- ---------------------------------------------------------------------------
alter function public.complete_trip(uuid) rename to complete_trip_unchecked;
revoke all on function public.complete_trip_unchecked(uuid) from public, anon, authenticated;

create or replace function public.delivery_code_needed(r public.rides)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select r.service = 'delivery'
     and coalesce((select delivery_code_required from public.markets where code = r.market_code), false)
     and exists (select 1 from public.ride_secrets where ride_id = r.id and delivery_code is not null);
$$;

create function public.complete_trip(p_ride_id uuid)
returns public.rides
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid();
  if r.id is not null and public.delivery_code_needed(r) then raise exception 'delivery_code_needed'; end if;
  return public.complete_trip_unchecked(p_ride_id);
end $$;

/** Driver: finish a delivery with the receiver's code. Returns {ok} or {ok:false, reason, attempts_left}. */
create or replace function public.complete_delivery(p_ride_id uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; s public.ride_secrets;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id and driver_id = auth.uid() and status = 'in_progress';
  if r.id is null then raise exception 'transition_not_allowed'; end if;
  if public.delivery_code_needed(r) then
    select * into s from public.ride_secrets where ride_id = r.id for update;
    if s.code_attempts >= 10 then return jsonb_build_object('ok', false, 'reason', 'too_many_attempts', 'attempts_left', 0); end if;
    if coalesce(regexp_replace(p_code, '\D', '', 'g'), '') <> s.delivery_code then
      update public.ride_secrets set code_attempts = code_attempts + 1 where ride_id = r.id;
      return jsonb_build_object('ok', false, 'reason', 'wrong_code', 'attempts_left', 9 - s.code_attempts);
    end if;
  end if;
  perform public.complete_trip_unchecked(p_ride_id);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.random_code4(), public.ride_pin_needed(public.rides), public.delivery_code_needed(public.rides) from public, anon, authenticated;
revoke all on function public.start_trip(uuid), public.start_trip_with_pin(uuid, text), public.complete_trip(uuid), public.complete_delivery(uuid, text) from public, anon;
grant execute on function public.start_trip(uuid), public.start_trip_with_pin(uuid, text), public.complete_trip(uuid), public.complete_delivery(uuid, text) to authenticated;
