-- Lift Me — driver ID both sides + bank details for payouts.
--
-- 1. ID photos: Kenya asks for the National ID FRONT and BACK; the USA for the driver's license FRONT and BACK.
-- 2. Bank details are typed (bank, account name, account number; routing number in the USA; optional M-Pesa
--    number in Kenya). No card photos: the back of a bank card shows its security code, which no business
--    may keep. Only the driver and admins can read these details. Required before an application is submitted.
--    A change after approval is flagged for the admin to check (protects against account takeover).

-- ---------------------------------------------------------------------------
-- ID back
-- ---------------------------------------------------------------------------
update public.document_types set sort_order = sort_order * 10;
update public.document_types set name = 'National ID — front', description = 'Front of your National ID (or the photo page of your passport)'
 where code = 'national_id';
update public.document_types set name = 'Driver''s License — front', description = 'Front of your valid US driver''s license'
 where code = 'us_drivers_license';
insert into public.document_types (code, name, description, required, sort_order, country_iso, has_expiry) values
  ('national_id_back',      'National ID — back',        'Back of your National ID (passport: the page with your signature)', true, 15,  'ke', false),
  ('us_drivers_license_back', 'Driver''s License — back', 'Back of your US driver''s license',                                   true, 115, 'us', false)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Bank details
-- ---------------------------------------------------------------------------
create table public.driver_payout_details (
  driver_id uuid primary key references public.drivers (id) on delete cascade,
  bank_name text not null check (char_length(bank_name) between 2 and 80),
  account_name text not null check (char_length(account_name) between 3 and 100),
  account_number text not null check (account_number ~ '^[0-9A-Z]{5,20}$'),
  branch text check (char_length(branch) <= 80),
  routing_number text check (routing_number ~ '^[0-9]{9}$'),
  mpesa_number text check (mpesa_number ~ '^\+[0-9]{8,15}$'),
  needs_review boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.driver_payout_details enable row level security;
create policy payout_details_read on public.driver_payout_details for select to authenticated
  using (driver_id = auth.uid() or public.is_admin());
revoke all on public.driver_payout_details from anon, authenticated;
grant select on public.driver_payout_details to authenticated;

/** Driver: save (or change) bank details. Checked here; returns the saved row. */
create or replace function public.save_payout_details(
  p_bank_name text, p_account_name text, p_account_number text,
  p_branch text default null, p_routing_number text default null, p_mpesa_number text default null)
returns public.driver_payout_details
language plpgsql security definer set search_path = public, pg_temp
as $$
declare d public.drivers; v_country text; v_acc text; v_routing text; v_mpesa text; r public.driver_payout_details;
begin
  perform public.assert_active_user();
  select * into d from public.drivers where id = auth.uid() for update;
  if d.id is null then raise exception 'not_a_driver' using errcode = '42501'; end if;
  select country_iso into v_country from public.markets where code = d.market_code;

  if char_length(trim(coalesce(p_bank_name, ''))) not between 2 and 80 then raise exception 'bank_name_required'; end if;
  if char_length(trim(coalesce(p_account_name, ''))) not between 3 and 100 then raise exception 'bank_account_name_required'; end if;
  v_acc := upper(regexp_replace(coalesce(p_account_number, ''), '[\s-]', '', 'g'));
  if v_acc !~ '^[0-9A-Z]{5,20}$' then raise exception 'bank_account_number_invalid'; end if;
  v_routing := nullif(regexp_replace(coalesce(p_routing_number, ''), '\D', '', 'g'), '');
  if v_country = 'us' and (v_routing is null or v_routing !~ '^[0-9]{9}$') then raise exception 'bank_routing_number_invalid'; end if;
  if v_routing is not null and v_routing !~ '^[0-9]{9}$' then raise exception 'bank_routing_number_invalid'; end if;
  v_mpesa := nullif(regexp_replace(coalesce(p_mpesa_number, ''), '[^0-9+]', '', 'g'), '');
  if v_mpesa is not null then
    v_mpesa := coalesce(public.kenyan_phone(v_mpesa), '');
    if v_mpesa !~ '^\+[0-9]{8,15}$' then raise exception 'mpesa_number_invalid'; end if;
  end if;

  insert into public.driver_payout_details (driver_id, bank_name, account_name, account_number, branch, routing_number, mpesa_number, needs_review, updated_at)
  values (d.id, trim(p_bank_name), trim(p_account_name), v_acc, nullif(left(trim(coalesce(p_branch, '')), 80), ''), v_routing, v_mpesa,
          d.status = 'approved', now())
  on conflict (driver_id) do update
    set bank_name = excluded.bank_name, account_name = excluded.account_name, account_number = excluded.account_number,
        branch = excluded.branch, routing_number = excluded.routing_number, mpesa_number = excluded.mpesa_number,
        needs_review = excluded.needs_review, updated_at = now()
  returning * into r;
  return r;
end $$;

/** Admin: bank details checked. */
create or replace function public.admin_mark_payout_checked(p_driver_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  update public.driver_payout_details set needs_review = false where driver_id = p_driver_id;
end $$;

-- Submitting an application now also needs bank details.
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
  if not exists (select 1 from public.driver_payout_details where driver_id = d.id) then raise exception 'missing_bank_details'; end if;

  update public.drivers
     set status = 'pending', submitted_at = now(), reject_reason = null, reviewed_by = null, reviewed_at = null
   where id = d.id returning * into d;
  return d;
end $$;

revoke all on function public.save_payout_details(text, text, text, text, text, text), public.admin_mark_payout_checked(uuid) from public, anon;
grant execute on function public.save_payout_details(text, text, text, text, text, text), public.admin_mark_payout_checked(uuid) to authenticated;
