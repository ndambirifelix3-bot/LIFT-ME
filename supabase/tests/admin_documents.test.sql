-- Lift Me — the admin's own private documents: only that admin can reach them.
\set ON_ERROR_STOP 1
\pset footer off
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000ad');
insert into storage.objects (bucket_id, name) values ('admin-documents', '00000000-0000-0000-0000-0000000000ad/card_front-1.jpg');
select t.ok((select count(*) from storage.objects where bucket_id = 'admin-documents') = 1, 'admin sees own document');
select t.expect_error($$insert into storage.objects (bucket_id, name) values ('admin-documents', '00000000-0000-0000-0000-0000000000d1/card_front-1.jpg')$$, '%row-level security%');

select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from storage.objects where bucket_id = 'admin-documents') = 0, 'driver cannot see admin documents');
select t.expect_error($$insert into storage.objects (bucket_id, name) values ('admin-documents', '00000000-0000-0000-0000-0000000000d1/card_front-1.jpg')$$, '%row-level security%');
delete from storage.objects where bucket_id = 'admin-documents';  -- RLS: 0 rows

select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((select count(*) from storage.objects where bucket_id = 'admin-documents') = 0, 'passenger cannot see admin documents');
reset role;
select t.ok((select count(*) from storage.objects where bucket_id = 'admin-documents') = 1, 'admin document still there');
\warn 'admin_documents.test.sql: ALL PASSED'
