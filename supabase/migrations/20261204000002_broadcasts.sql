-- Messages from Lift Me to many people at once ("Busy at JKIA tonight, go online!", "New promo code").
-- The admin picks who (all drivers, online drivers, riders, everyone) and optionally one market. Each person gets a
-- push notification, and the message also shows at the top of their home screen for 7 days until they close it
-- (so people without notifications switched on still see it).

create table public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('drivers', 'online_drivers', 'riders', 'everyone')),
  market_code text references public.markets (code) on delete set null,
  title text not null check (char_length(title) between 3 and 80),
  body text not null check (char_length(body) between 3 and 300),
  recipients integer not null default 0,
  sent_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.broadcast_recipients (
  broadcast_id uuid not null references public.broadcasts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  dismissed_at timestamptz,
  primary key (broadcast_id, user_id)
);
create index broadcast_recipients_user_idx on public.broadcast_recipients (user_id, broadcast_id);
alter table public.broadcasts enable row level security;
alter table public.broadcast_recipients enable row level security;
revoke all on public.broadcasts, public.broadcast_recipients from anon, authenticated;
grant select on public.broadcasts to authenticated;
create policy broadcasts_admin_read on public.broadcasts for select to authenticated using ((select public.is_admin()));

/** The market a person belongs to: a driver's own market; a rider's latest trip, else their phone's country. */
create or replace function public.user_market(p_user_id uuid)
returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(
    (select market_code from public.drivers where id = p_user_id),
    (select market_code from public.rides where passenger_id = p_user_id order by requested_at desc limit 1),
    (select public.market_for_phone(phone) from public.profiles where id = p_user_id));
$$;

/** Who a message would reach. */
create or replace function public.broadcast_audience(p_audience text, p_market text)
returns table (user_id uuid)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id from public.profiles p
    left join public.drivers d on d.id = p.id
   where not p.is_suspended and p.delete_requested_at is null
     and case p_audience
           when 'drivers' then p.role = 'driver' and d.status = 'approved'
           when 'online_drivers' then p.role = 'driver' and d.status = 'approved' and d.is_online
           when 'riders' then p.role = 'passenger'
           when 'everyone' then p.role = 'passenger' or (p.role = 'driver' and d.status = 'approved')
           else false end
     and (p_market is null or public.user_market(p.id) = p_market);
$$;

/** Admin: how many people a message would reach (nothing is sent). */
create or replace function public.admin_broadcast_count(p_audience text, p_market text default null)
returns integer
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  return (select count(*) from public.broadcast_audience(p_audience, nullif(p_market, '')));
end $$;

/** Admin: send a message to many people. */
create or replace function public.admin_send_broadcast(p_audience text, p_market text, p_title text, p_body text)
returns public.broadcasts
language plpgsql security definer set search_path = public, pg_temp
as $$
declare b public.broadcasts; v_title text := trim(coalesce(p_title, '')); v_body text := trim(coalesce(p_body, ''));
        v_market text := nullif(trim(coalesce(p_market, '')), '');
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  if p_audience not in ('drivers', 'online_drivers', 'riders', 'everyone') then raise exception 'broadcast_bad_audience'; end if;
  if char_length(v_title) < 3 or char_length(v_title) > 80 then raise exception 'broadcast_title'; end if;
  if char_length(v_body) < 3 or char_length(v_body) > 300 then raise exception 'broadcast_body'; end if;
  if v_market is not null and not exists (select 1 from public.markets where code = v_market) then raise exception 'market_not_found'; end if;
  -- Guard against a double tap sending the same message twice.
  if exists (select 1 from public.broadcasts where title = v_title and body = v_body and created_at > now() - interval '10 minutes') then
    raise exception 'broadcast_duplicate';
  end if;

  insert into public.broadcasts (audience, market_code, title, body, sent_by)
  values (p_audience, v_market, v_title, v_body, auth.uid()) returning * into b;
  insert into public.broadcast_recipients (broadcast_id, user_id)
  select b.id, a.user_id from public.broadcast_audience(p_audience, v_market) a;
  update public.broadcasts set recipients = (select count(*) from public.broadcast_recipients where broadcast_id = b.id)
   where id = b.id returning * into b;

  perform public.push_notify(r.user_id, v_title, v_body,
                             case when p.role = 'driver' then '/driver' else '/passenger' end, 'broadcast-' || b.id)
     from public.broadcast_recipients r join public.profiles p on p.id = r.user_id
    where r.broadcast_id = b.id;
  perform public.log_admin_action('broadcast_sent', 'broadcast', b.id::text,
    jsonb_build_object('audience', p_audience, 'market', v_market, 'recipients', b.recipients));
  return b;
end $$;

/** The signed-in person's messages from the last 7 days that they have not closed (newest first). */
create or replace function public.my_announcements()
returns table (id uuid, title text, body text, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp
as $$
  select b.id, b.title, b.body, b.created_at
    from public.broadcast_recipients r join public.broadcasts b on b.id = r.broadcast_id
   where r.user_id = auth.uid() and r.dismissed_at is null and b.created_at > now() - interval '7 days'
   order by b.created_at desc
   limit 3;
$$;

create or replace function public.dismiss_announcement(p_id uuid)
returns void
language sql security definer set search_path = public, pg_temp
as $$ update public.broadcast_recipients set dismissed_at = now() where broadcast_id = p_id and user_id = auth.uid() and dismissed_at is null; $$;

revoke all on function public.user_market(uuid), public.broadcast_audience(text, text) from public, anon, authenticated;
revoke all on function public.admin_broadcast_count(text, text), public.admin_send_broadcast(text, text, text, text),
  public.my_announcements(), public.dismiss_announcement(uuid) from public, anon;
grant execute on function public.admin_broadcast_count(text, text), public.admin_send_broadcast(text, text, text, text),
  public.my_announcements(), public.dismiss_announcement(uuid) to authenticated;
