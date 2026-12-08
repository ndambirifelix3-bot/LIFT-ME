-- Lift Me — the owner's own private documents (driving licence and bank card, front and back).
-- Asked for by the owner. PRIVATE bucket: each admin can only see, add, replace or delete files in
-- their OWN folder. Drivers, passengers and other admins cannot open them.
-- Path layout: <admin_id>/<slot>-<timestamp>.<ext>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('admin-documents', 'admin-documents', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy admin_docs_select_own on storage.objects for select to authenticated
  using (bucket_id = 'admin-documents' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_admin()));

create policy admin_docs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'admin-documents' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_admin()));

create policy admin_docs_update_own on storage.objects for update to authenticated
  using (bucket_id = 'admin-documents' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_admin()));

create policy admin_docs_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'admin-documents' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_admin()));
