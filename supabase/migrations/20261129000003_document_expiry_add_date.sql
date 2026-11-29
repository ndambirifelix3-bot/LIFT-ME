-- Lift Me — approved drivers whose documents were uploaded before expiry dates existed add the date
-- themselves (once; the admin is asked to check it against the document).
create or replace function public.set_my_document_expiry(p_doc_type text, p_expires_on date)
returns public.driver_documents
language plpgsql security definer set search_path = public, pg_temp
as $$
declare r public.driver_documents;
begin
  perform public.assert_active_user();
  if p_expires_on is null or p_expires_on <= current_date then raise exception 'expiry_must_be_future'; end if;
  update public.driver_documents dd set expires_on = p_expires_on, needs_review = true
    from public.document_types t
   where dd.driver_id = auth.uid() and dd.doc_type = p_doc_type and t.code = dd.doc_type and t.has_expiry and dd.expires_on is null
  returning dd.* into r;
  if r.id is null then raise exception 'cannot_set_expiry'; end if;
  return r;
end $$;
revoke all on function public.set_my_document_expiry(text, date) from public, anon;
grant execute on function public.set_my_document_expiry(text, date) to authenticated;
