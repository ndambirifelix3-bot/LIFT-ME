-- Lift Me — in-app chat between the passenger and the driver of a ride.
--
-- Open while a driver is assigned (accepted / arrived / in_progress); read-only afterwards.
-- Only the two people on the ride (and admins, for complaints) can read it. Messages are sent through
-- send_ride_message (checks + a push to the other person); nobody can edit or delete them.

create table public.ride_messages (
  id bigint generated always as identity primary key,
  ride_id uuid not null references public.rides (id) on delete cascade,
  sender_id uuid not null references public.profiles (id),
  sender_role text not null check (sender_role in ('passenger', 'driver')),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index ride_messages_ride_idx on public.ride_messages (ride_id, id);

alter table public.ride_messages enable row level security;
create policy ride_messages_select on public.ride_messages for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.rides r where r.id = ride_id and auth.uid() in (r.passenger_id, r.driver_id)));
revoke all on public.ride_messages from anon, authenticated;
grant select on public.ride_messages to authenticated;

create or replace function public.send_ride_message(p_ride_id uuid, p_body text)
returns public.ride_messages
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; v_role text; v_to uuid; v_body text := trim(coalesce(p_body, '')); v_name text; m public.ride_messages;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id;
  if r.id is null then raise exception 'ride_not_found'; end if;
  if auth.uid() = r.passenger_id then v_role := 'passenger'; v_to := r.driver_id;
  elsif auth.uid() = r.driver_id then v_role := 'driver'; v_to := r.passenger_id;
  else raise exception 'not_your_ride' using errcode = '42501';
  end if;
  if r.status not in ('accepted', 'arrived', 'in_progress') or v_to is null then raise exception 'chat_closed'; end if;
  if v_body = '' then raise exception 'message_empty'; end if;
  if char_length(v_body) > 500 then raise exception 'message_too_long'; end if;
  if (select count(*) from public.ride_messages where ride_id = r.id and sender_id = auth.uid()
       and created_at > now() - interval '1 minute') >= 15 then
    raise exception 'too_many_messages';
  end if;

  insert into public.ride_messages (ride_id, sender_id, sender_role, body)
  values (r.id, auth.uid(), v_role, v_body) returning * into m;

  select split_part(full_name, ' ', 1) into v_name from public.profiles where id = auth.uid();
  perform public.push_notify(v_to,
    coalesce(nullif(v_name, ''), case when v_role = 'driver' then 'Your driver' else 'Your passenger' end)
      || case when v_role = 'driver' then ' (your driver)' else ' (passenger)' end,
    left(v_body, 140),
    case when v_role = 'driver' then '/passenger/chat/' else '/driver/chat/' end || r.id,
    'chat-' || r.id);
  return m;
end $$;

/** Marks the other person's messages as read (shows "Seen" to them). */
create or replace function public.mark_ride_messages_read(p_ride_id uuid)
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_count integer;
begin
  perform public.assert_active_user();
  if not exists (select 1 from public.rides where id = p_ride_id and auth.uid() in (passenger_id, driver_id)) then
    raise exception 'not_your_ride' using errcode = '42501';
  end if;
  update public.ride_messages set read_at = now()
   where ride_id = p_ride_id and sender_id <> auth.uid() and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.send_ride_message(uuid, text), public.mark_ride_messages_read(uuid) from public, anon;
grant execute on function public.send_ride_message(uuid, text), public.mark_ride_messages_read(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.ride_messages;
  end if;
end $$;
