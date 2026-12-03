-- Lost items: a passenger left something in the vehicle.
-- The passenger reports it from the finished trip (within 7 days); the driver is told and answers "found" or "not in my
-- vehicle"; while the report is open the trip chat opens again so they can arrange the return. Admins see every report
-- (a support report is filed too, so the admin email notice fires) and can close it.

create table public.lost_items (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  driver_id uuid references public.profiles (id) on delete set null,
  description text not null check (char_length(description) between 3 and 500),
  status text not null default 'reported' check (status in ('reported', 'found', 'not_found', 'returned', 'closed')),
  driver_note text check (driver_note is null or char_length(driver_note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index lost_items_one_open_per_ride on public.lost_items (ride_id) where status in ('reported', 'found');
create index lost_items_driver_idx on public.lost_items (driver_id, created_at desc);
create index lost_items_status_idx on public.lost_items (status, created_at desc);
alter table public.lost_items enable row level security;
create policy lost_items_read on public.lost_items for select to authenticated
  using ((select auth.uid()) in (passenger_id, driver_id) or (select public.is_admin()));
revoke all on public.lost_items from anon, authenticated;
grant select on public.lost_items to authenticated;

/** True while a lost-item report on this ride is still being sorted out (chat stays open for it). */
create or replace function public.lost_item_open(p_ride_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.lost_items where ride_id = p_ride_id and status in ('reported', 'found')) $$;

create or replace function public.report_lost_item(p_ride_id uuid, p_description text)
returns public.lost_items
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; v_desc text := trim(coalesce(p_description, '')); li public.lost_items;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id;
  if r.id is null or r.passenger_id <> auth.uid() then raise exception 'not_your_ride' using errcode = '42501'; end if;
  if r.status <> 'completed' or r.driver_id is null then raise exception 'lost_item_trip_not_finished'; end if;
  if coalesce(r.completed_at, r.requested_at) < now() - interval '7 days' then raise exception 'lost_item_too_late'; end if;
  if char_length(v_desc) < 3 then raise exception 'lost_item_describe'; end if;
  if char_length(v_desc) > 500 then raise exception 'message_too_long'; end if;
  if public.lost_item_open(r.id) then raise exception 'lost_item_already_reported'; end if;

  insert into public.lost_items (ride_id, passenger_id, driver_id, description)
  values (r.id, r.passenger_id, r.driver_id, v_desc) returning * into li;
  insert into public.support_reports (user_id, ride_id, category, message)
  values (auth.uid(), r.id, 'lost_item', 'Lost item: ' || v_desc);

  perform public.push_notify(r.driver_id, 'Passenger left something behind',
    'Please check your vehicle for: ' || left(v_desc, 120) || '. Tap to answer.',
    '/driver/ride/' || r.id, 'lost-' || li.id);
  return li;
end $$;

/** Driver: "found it" (p_found true) or "not in my vehicle". */
create or replace function public.answer_lost_item(p_id uuid, p_found boolean, p_note text default null)
returns public.lost_items
language plpgsql security definer set search_path = public, pg_temp
as $$
declare li public.lost_items; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.assert_active_user();
  select * into li from public.lost_items where id = p_id for update;
  if li.id is null or li.driver_id is distinct from auth.uid() then raise exception 'not_your_ride' using errcode = '42501'; end if;
  if li.status not in ('reported', 'found') then raise exception 'lost_item_closed'; end if;
  if char_length(coalesce(v_note, '')) > 300 then raise exception 'message_too_long'; end if;
  update public.lost_items set status = case when p_found then 'found' else 'not_found' end,
         driver_note = coalesce(v_note, driver_note), updated_at = now()
   where id = li.id returning * into li;
  perform public.push_notify(li.passenger_id,
    case when p_found then 'Good news: your item was found' else 'Driver checked: not in the vehicle' end,
    case when p_found then 'Your driver found it. Open the chat to arrange how to get it back.'
         else 'Your driver did not find it in the vehicle.' end || coalesce(' Driver: "' || left(v_note, 100) || '"', ''),
    case when p_found then '/passenger/chat/' else '/passenger/trip/' end || li.ride_id, 'lost-' || li.id);
  return li;
end $$;

/** Passenger: "I got it back" — closes the report (and the chat). */
create or replace function public.close_lost_item(p_id uuid)
returns public.lost_items
language plpgsql security definer set search_path = public, pg_temp
as $$
declare li public.lost_items;
begin
  perform public.assert_active_user();
  select * into li from public.lost_items where id = p_id for update;
  if li.id is null or not (li.passenger_id = auth.uid() or public.is_admin()) then raise exception 'not_your_ride' using errcode = '42501'; end if;
  update public.lost_items set status = case when li.status = 'found' then 'returned' else 'closed' end, updated_at = now()
   where id = li.id returning * into li;
  if public.is_admin() then
    perform public.log_admin_action('lost_item_closed', 'lost_item', li.id::text, jsonb_build_object('status', li.status));
  end if;
  return li;
end $$;

-- Chat: also open while a lost-item report on the trip is being sorted out.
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
  if v_to is null or not (r.status in ('accepted', 'arrived', 'in_progress')
                          or (r.status = 'completed' and public.lost_item_open(r.id))) then
    raise exception 'chat_closed';
  end if;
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

revoke all on function public.lost_item_open(uuid), public.report_lost_item(uuid, text),
  public.answer_lost_item(uuid, boolean, text), public.close_lost_item(uuid) from public, anon;
grant execute on function public.lost_item_open(uuid), public.report_lost_item(uuid, text),
  public.answer_lost_item(uuid, boolean, text), public.close_lost_item(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.lost_items;
  end if;
end $$;
