-- Lift Me — in-app voice calls (over the internet) between the passenger and the driver.
--
-- The database keeps the call record and decides who may call whom; the voice itself goes
-- phone-to-phone with WebRTC (through Cloudflare's relay when networks block a direct link).
-- The two phones exchange connection details on a PRIVATE Realtime channel "call:<call id>"
-- that only the two people on the call can join (policies on realtime.messages below).
--
-- ringing → answered → ended
-- ringing → declined (callee said no) | missed (caller hung up or nobody answered in 45 s)
-- answered/ringing → failed (the connection could not be made)

create table public.ride_calls (
  id uuid primary key default gen_random_uuid(),
  ride_id uuid not null references public.rides (id) on delete cascade,
  caller_id uuid not null references public.profiles (id),
  callee_id uuid not null references public.profiles (id),
  caller_role text not null check (caller_role in ('passenger', 'driver')),
  status text not null default 'ringing' check (status in ('ringing', 'answered', 'declined', 'missed', 'ended', 'failed')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz
);
create index ride_calls_ride_idx on public.ride_calls (ride_id, created_at);
create index ride_calls_ringing_idx on public.ride_calls (created_at) where status = 'ringing';

alter table public.ride_calls enable row level security;
create policy ride_calls_select on public.ride_calls for select to authenticated
  using (auth.uid() in (caller_id, callee_id) or public.is_admin());
revoke all on public.ride_calls from anon, authenticated;
grant select on public.ride_calls to authenticated;

insert into public.settings (key, value, description) values
  ('call_ring_seconds', '45', 'In-app calls: ring this long before it counts as missed')
on conflict (key) do nothing;

/** Who is calling, as the other person sees it: "Joseph (your driver)". */
create or replace function public.call_caller_label(c public.ride_calls)
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(nullif(split_part(p.full_name, ' ', 1), ''), case when c.caller_role = 'driver' then 'Your driver' else 'Your passenger' end)
         || case when c.caller_role = 'driver' then ' (your driver)' else ' (your passenger)' end
    from public.profiles p where p.id = c.caller_id;
$$;

/** The callee's screen for this call. */
create or replace function public.call_url(c public.ride_calls)
returns text
language sql immutable set search_path = public, pg_temp
as $$
  select case when c.caller_role = 'driver' then '/passenger/call/' else '/driver/call/' end || c.id;
$$;

create or replace function public.mark_call_missed(c public.ride_calls)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update public.ride_calls set status = 'missed', ended_at = now() where id = c.id and status = 'ringing';
  if found then
    -- Same tag: replaces the "Incoming call" notification.
    perform public.push_notify(c.callee_id, 'Missed call', public.call_caller_label(c) || ' tried to call you.',
      case when c.caller_role = 'driver' then '/passenger/chat/' else '/driver/chat/' end || c.ride_id, 'call-' || c.id);
  end if;
end $$;

/** Every minute (and before each new call): calls nobody answered become missed. */
create or replace function public.expire_ringing_calls()
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.ride_calls; v_count integer := 0;
begin
  for c in select * from public.ride_calls where status = 'ringing'
             and created_at < now() - make_interval(secs => coalesce(public.setting_int('call_ring_seconds'), 45))
  loop
    perform public.mark_call_missed(c);
    v_count := v_count + 1;
  end loop;
  -- A call left "answered" for hours (both phones died): close it.
  update public.ride_calls set status = 'ended', ended_at = now()
   where status = 'answered' and answered_at < now() - interval '2 hours';
  return v_count;
end $$;

create or replace function public.start_ride_call(p_ride_id uuid)
returns public.ride_calls
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.rides; v_role text; v_to uuid; c public.ride_calls;
begin
  perform public.assert_active_user();
  select * into r from public.rides where id = p_ride_id;
  if r.id is null then raise exception 'ride_not_found'; end if;
  if auth.uid() = r.passenger_id then v_role := 'passenger'; v_to := r.driver_id;
  elsif auth.uid() = r.driver_id then v_role := 'driver'; v_to := r.passenger_id;
  else raise exception 'not_your_ride' using errcode = '42501';
  end if;
  if r.status not in ('accepted', 'arrived', 'in_progress') or v_to is null then raise exception 'call_closed'; end if;

  perform public.expire_ringing_calls();
  if exists (select 1 from public.ride_calls where ride_id = r.id and status in ('ringing', 'answered')) then
    raise exception 'call_in_progress';
  end if;
  if (select count(*) from public.ride_calls where ride_id = r.id and caller_id = auth.uid()
       and created_at > now() - interval '10 minutes') >= 8 then
    raise exception 'too_many_calls';
  end if;

  insert into public.ride_calls (ride_id, caller_id, callee_id, caller_role)
  values (r.id, auth.uid(), v_to, v_role) returning * into c;
  perform public.push_notify(v_to, 'Incoming call 📞', public.call_caller_label(c) || ' is calling you on Lift Me. Tap to answer.',
    public.call_url(c), 'call-' || c.id);
  return c;
end $$;

create or replace function public.answer_ride_call(p_call_id uuid)
returns public.ride_calls
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.ride_calls;
begin
  perform public.assert_active_user();
  select * into c from public.ride_calls where id = p_call_id for update;
  if c.id is null or auth.uid() <> c.callee_id then raise exception 'not_your_call' using errcode = '42501'; end if;
  if c.status <> 'ringing' then raise exception 'call_ended'; end if;
  if c.created_at < now() - make_interval(secs => coalesce(public.setting_int('call_ring_seconds'), 45) + 15) then
    perform public.mark_call_missed(c);
    raise exception 'call_ended';
  end if;
  update public.ride_calls set status = 'answered', answered_at = now() where id = c.id returning * into c;
  return c;
end $$;

/** Hang up / decline / cancel. p_failed: the connection could not be made. */
create or replace function public.end_ride_call(p_call_id uuid, p_failed boolean default false)
returns public.ride_calls
language plpgsql security definer set search_path = public, pg_temp
as $$
declare c public.ride_calls;
begin
  perform public.assert_active_user();
  select * into c from public.ride_calls where id = p_call_id for update;
  if c.id is null or auth.uid() not in (c.caller_id, c.callee_id) then raise exception 'not_your_call' using errcode = '42501'; end if;
  if c.status = 'ringing' and not p_failed then
    if auth.uid() = c.callee_id then
      update public.ride_calls set status = 'declined', ended_at = now() where id = c.id;
    else
      perform public.mark_call_missed(c);
    end if;
  elsif c.status in ('ringing', 'answered') then
    update public.ride_calls set status = case when p_failed then 'failed' else 'ended' end, ended_at = now() where id = c.id;
  end if;
  select * into c from public.ride_calls where id = p_call_id;
  return c;
end $$;

revoke all on function public.call_caller_label(public.ride_calls), public.call_url(public.ride_calls),
  public.mark_call_missed(public.ride_calls), public.expire_ringing_calls() from public, anon, authenticated;
grant execute on function public.expire_ringing_calls() to service_role;
revoke all on function public.start_ride_call(uuid), public.answer_ride_call(uuid), public.end_ride_call(uuid, boolean) from public, anon;
grant execute on function public.start_ride_call(uuid), public.answer_ride_call(uuid), public.end_ride_call(uuid, boolean) to authenticated;

-- Only the two people on a live call can join its private channel "call:<id>" (to exchange connection details).
create or replace function public.can_use_call_channel(p_topic text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select p_topic like 'call:%' and exists (
    select 1 from public.ride_calls c
     where c.id::text = substr(p_topic, 6) and auth.uid() in (c.caller_id, c.callee_id)
       and c.status in ('ringing', 'answered'));
$$;
revoke all on function public.can_use_call_channel(text) from public, anon;
grant execute on function public.can_use_call_channel(text) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$create policy lift_me_call_channel_read on realtime.messages for select to authenticated
      using (realtime.messages.extension = 'broadcast' and public.can_use_call_channel((select realtime.topic())))$p$;
    execute $p$create policy lift_me_call_channel_send on realtime.messages for insert to authenticated
      with check (realtime.messages.extension = 'broadcast' and public.can_use_call_channel((select realtime.topic())))$p$;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.ride_calls;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lift-me-expire-ringing-calls', '* * * * *', 'select public.expire_ringing_calls()');
  end if;
end $$;
