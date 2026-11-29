-- Lift Me — driver document expiry dates, reminders and renewals.
--
--  * Documents that expire (licence, PSV badge, insurance, US registration…) need an expiry date.
--    An application can't be submitted without it, or with an expired document.
--  * Every morning (Kenya 09:00): drivers get a reminder 14 days and 3 days before a document expires;
--    on the day it expires they are taken offline and can't go online until they upload the new one;
--    the admin team gets one email listing documents expired or expiring within 14 days.
--  * Approved drivers renew a document themselves (Account → My documents): the new copy replaces the old
--    one at once and is flagged "renewed — please check" for the admin.
--  * Documents uploaded before this change have no date: they keep working, and the driver is asked to add it.

alter table public.document_types add column has_expiry boolean not null default false;
update public.document_types set has_expiry = true
 where code in ('driving_licence', 'psv_badge', 'insurance', 'us_drivers_license', 'us_vehicle_registration', 'us_insurance');

alter table public.driver_documents
  add column expires_on date,
  add column needs_review boolean not null default false,
  add column reminded_on date;
grant insert (expires_on) on public.driver_documents to authenticated;
grant update (expires_on) on public.driver_documents to authenticated;

-- Approved drivers may upload renewal files into their own folder (names start with "renewal-").
create or replace function public.driver_can_renew_documents()
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from public.drivers where id = auth.uid() and status in ('approved', 'suspended')) $$;
create policy driver_docs_insert_renewal on storage.objects for insert to authenticated
  with check (
    bucket_id = 'driver-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and storage.filename(name) like 'renewal-%'
    and (select public.driver_can_renew_documents())
  );

/** Documents of a driver (with their type) that have an expiry date in the past. */
create or replace function public.driver_expired_documents(p_driver_id uuid)
returns table (doc_type text, name text, expires_on date)
language sql stable security definer set search_path = public, pg_temp
as $$
  select dd.doc_type, t.name, dd.expires_on
    from public.driver_documents dd join public.document_types t on t.code = dd.doc_type
   where dd.driver_id = p_driver_id and t.has_expiry and dd.expires_on is not null
     and dd.expires_on < (now() at time zone coalesce((select m.timezone from public.drivers d join public.markets m on m.code = d.market_code
                                                        where d.id = p_driver_id), 'UTC'))::date
$$;

/** Approved driver: replace an expiring/expired document with the renewed one. */
create or replace function public.renew_driver_document(p_doc_type text, p_file_path text, p_mime_type text, p_expires_on date)
returns public.driver_documents
language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.drivers; t public.document_types; r public.driver_documents; v_old text;
begin
  perform public.assert_active_user();
  select * into d from public.drivers where id = auth.uid();
  if d.id is null then raise exception 'not_a_driver' using errcode = '42501'; end if;
  if d.status not in ('approved', 'suspended') then raise exception 'use_application_form'; end if;
  select * into t from public.document_types where code = p_doc_type;
  if t.code is null or not t.has_expiry then raise exception 'document_has_no_expiry'; end if;
  if p_file_path is null or split_part(p_file_path, '/', 1) <> d.id::text or split_part(p_file_path, '/', 2) not like 'renewal-%' then
    raise exception 'bad_file';
  end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf') then raise exception 'bad_file'; end if;
  if p_expires_on is null or p_expires_on <= current_date then raise exception 'expiry_must_be_future'; end if;

  select file_path into v_old from public.driver_documents where driver_id = d.id and doc_type = p_doc_type;
  insert into public.driver_documents (driver_id, doc_type, file_path, mime_type, expires_on, needs_review, uploaded_at)
  values (d.id, p_doc_type, p_file_path, p_mime_type, p_expires_on, true, now())
  on conflict (driver_id, doc_type) do update
    set file_path = excluded.file_path, mime_type = excluded.mime_type, expires_on = excluded.expires_on,
        needs_review = true, uploaded_at = now(), reminded_on = null
  returning * into r;
  -- The old file is kept until an admin has checked the new one (handy if it turns out unreadable).
  return r;
end $$;

/** Admin: a renewed document has been checked. */
create or replace function public.admin_mark_document_checked(p_document_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  update public.driver_documents set needs_review = false where id = p_document_id;
  perform public.log_admin_action('document_checked', 'driver_document', p_document_id::text, '{}'::jsonb);
end $$;

-- Applications: documents that expire need a date, in the future.
create or replace function public.submit_driver_application()
returns public.drivers
language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.drivers; v_missing text;
begin
  perform public.assert_active_user();
  select * into d from public.drivers where id = auth.uid() for update;
  if d.id is null then raise exception 'not_a_driver' using errcode = '42501'; end if;
  if d.status not in ('pending', 'rejected') then raise exception 'cannot_submit_in_status_%', d.status; end if;
  if coalesce((select full_name from public.profiles where id = d.id), '') = '' then raise exception 'missing_name'; end if;
  if coalesce((select phone from public.profiles where id = d.id), '') = '' then raise exception 'missing_phone'; end if;
  if d.market_code is null then raise exception 'driver_market_required'; end if;
  if d.id_number is null or d.licence_number is null then raise exception 'missing_personal_details'; end if;
  if d.photo_path is null then raise exception 'missing_photo'; end if;
  if not exists (select 1 from public.vehicles where driver_id = d.id) then raise exception 'missing_vehicle'; end if;
  select string_agg(t.name, ', ' order by t.sort_order) into v_missing
    from public.required_document_types_for(d.id) t
   where not exists (select 1 from public.driver_documents dd where dd.driver_id = d.id and dd.doc_type = t.code);
  if v_missing is not null then raise exception 'missing_documents: %', v_missing; end if;
  select string_agg(t.name, ', ' order by t.sort_order) into v_missing
    from public.required_document_types_for(d.id) t join public.driver_documents dd on dd.driver_id = d.id and dd.doc_type = t.code
   where t.has_expiry and dd.expires_on is null;
  if v_missing is not null then raise exception 'missing_expiry_dates: %', v_missing; end if;
  select string_agg(name, ', ') into v_missing from public.driver_expired_documents(d.id);
  if v_missing is not null then raise exception 'document_expired: %', v_missing; end if;

  update public.drivers
     set status = 'pending', submitted_at = now(), reject_reason = null, reviewed_by = null, reviewed_at = null
   where id = d.id returning * into d;
  return d;
end $$;

-- Going online: not with an expired document.
create or replace function public.set_driver_online(p_online boolean)
returns public.drivers
language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.drivers; v_expired text;
begin
  perform public.assert_active_user();
  select * into d from public.drivers where id = auth.uid();
  if d.id is null then raise exception 'not_a_driver' using errcode = '42501'; end if;
  if p_online and d.status <> 'approved' then raise exception 'driver_not_approved' using errcode = '42501'; end if;
  if p_online and public.driver_over_debt_limit(d.id) then raise exception 'balance_due' using errcode = '42501'; end if;
  if p_online then
    select string_agg(name, ', ') into v_expired from public.driver_expired_documents(d.id);
    if v_expired is not null then raise exception 'document_expired: %', v_expired using errcode = '42501'; end if;
  end if;
  update public.drivers set is_online = p_online, last_seen = now() where id = d.id returning * into d;
  return d;
end $$;

-- Admin emails: a new kind for the daily expiry list.
alter table public.admin_email_outbox drop constraint admin_email_outbox_kind_check;
alter table public.admin_email_outbox add constraint admin_email_outbox_kind_check
  check (kind in ('driver_application', 'support_report', 'test', 'documents_expiring'));

/** Daily: reminders, taking expired drivers offline, one email to the admin team. Returns reminders sent. */
create or replace function public.document_expiry_check()
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare x record; v_sent integer := 0; v_list jsonb;
begin
  for x in
    select dd.id, dd.driver_id, dd.expires_on, t.name, d.is_online,
           (now() at time zone coalesce(m.timezone, 'UTC'))::date as today
      from public.driver_documents dd
      join public.document_types t on t.code = dd.doc_type and t.has_expiry
      join public.drivers d on d.id = dd.driver_id and d.status = 'approved'
      left join public.markets m on m.code = d.market_code
     where dd.expires_on is not null and (dd.reminded_on is null or dd.reminded_on < (now() at time zone coalesce(m.timezone, 'UTC'))::date)
  loop
    if x.expires_on < x.today then
      -- Expired: off the road until renewed (reminded once).
      if x.is_online then update public.drivers set is_online = false where id = x.driver_id; end if;
      if not exists (select 1 from public.driver_documents where id = x.id and reminded_on >= x.expires_on) then
        perform public.push_notify(x.driver_id, 'Document expired',
          'Your ' || x.name || ' expired on ' || to_char(x.expires_on, 'DD Mon YYYY') || '. Upload the new one in Account → My documents to drive again.',
          '/driver/documents', 'documents');
        update public.driver_documents set reminded_on = x.today where id = x.id;
        v_sent := v_sent + 1;
      end if;
    elsif x.expires_on - x.today in (14, 3) then
      perform public.push_notify(x.driver_id, 'Document expiring soon',
        'Your ' || x.name || ' expires on ' || to_char(x.expires_on, 'DD Mon YYYY') || '. Upload the renewed one in Account → My documents.',
        '/driver/documents', 'documents');
      update public.driver_documents set reminded_on = x.today where id = x.id;
      v_sent := v_sent + 1;
    end if;
  end loop;

  -- One email for the admin team: everything expired or expiring within 14 days (approved drivers).
  select jsonb_agg(jsonb_build_object('driver_id', d.id, 'name', p.full_name, 'phone', p.phone, 'document', t.name,
                                      'expires_on', dd.expires_on, 'expired', dd.expires_on < current_date)
                   order by dd.expires_on)
    into v_list
    from public.driver_documents dd
    join public.document_types t on t.code = dd.doc_type and t.has_expiry
    join public.drivers d on d.id = dd.driver_id and d.status = 'approved'
    join public.profiles p on p.id = d.id
   where dd.expires_on is not null and dd.expires_on <= current_date + 14;
  if v_list is not null then perform public.admin_notify('documents_expiring', jsonb_build_object('items', v_list)); end if;
  return v_sent;
end $$;

revoke all on function public.driver_expired_documents(uuid), public.document_expiry_check() from public, anon, authenticated;
revoke all on function public.renew_driver_document(text, text, text, date), public.admin_mark_document_checked(uuid),
  public.driver_can_renew_documents() from public, anon;
grant execute on function public.renew_driver_document(text, text, text, date), public.admin_mark_document_checked(uuid),
  public.driver_can_renew_documents() to authenticated;
grant execute on function public.document_expiry_check() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('lift-me-document-expiry', '0 6 * * *', 'select public.document_expiry_check()');  -- 09:00 Kenya
  end if;
end $$;
