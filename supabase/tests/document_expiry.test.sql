-- Lift Me — driver document expiry dates, renewals, reminders.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
set timezone = 'Africa/Nairobi'; -- dates below are Kenyan dates, like the daily check
update public.rides set status = 'cancelled' where status in ('searching', 'accepted', 'arrived', 'in_progress');
-- d1 is an approved Nairobi driver with a licence on file.
insert into public.driver_documents (driver_id, doc_type, file_path, mime_type)
values ('00000000-0000-0000-0000-0000000000d1', 'driving_licence', '00000000-0000-0000-0000-0000000000d1/driving_licence-1.jpg', 'image/jpeg')
on conflict (driver_id, doc_type) do nothing;
update public.driver_documents set expires_on = null, needs_review = false, reminded_on = null
 where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence';
update public.drivers set wallet_balance = wallet_balance where id = '00000000-0000-0000-0000-0000000000d1';

set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
-- No date yet (uploaded before this change): still allowed online.
select t.ok((public.set_driver_online(true)).is_online, 'no expiry date yet: can still go online');
reset role;

-- Expired → can't go online; the daily job takes them offline and reminds them once.
update public.driver_documents set expires_on = current_date - 1 where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence';
delete from public.push_outbox;
select public.document_expiry_check();
select t.ok(not (select is_online from public.drivers where id = '00000000-0000-0000-0000-0000000000d1'), 'expired: taken offline by the daily check');
select t.ok((select count(*) from public.push_outbox where title = 'Document expired') = 1, 'driver told it expired');
select public.document_expiry_check();
select t.ok((select count(*) from public.push_outbox where title = 'Document expired') = 1, 'told only once');
select t.ok(exists (select 1 from public.admin_email_outbox where kind = 'documents_expiring'), 'admin team gets the expiry list');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.set_driver_online(true)$$, '%document_expired%');

-- Renewal by the approved driver.
select t.expect_error($$select public.renew_driver_document('driving_licence', '00000000-0000-0000-0000-0000000000d1/renewal-x.jpg', 'image/jpeg', current_date - 5)$$, '%expiry_must_be_future%');
select t.expect_error($$select public.renew_driver_document('driving_licence', '00000000-0000-0000-0000-0000000000d2/renewal-x.jpg', 'image/jpeg', current_date + 365)$$, '%bad_file%');
select t.expect_error($$select public.renew_driver_document('national_id', '00000000-0000-0000-0000-0000000000d1/renewal-x.jpg', 'image/jpeg', current_date + 365)$$, '%document_has_no_expiry%');
select t.ok((public.renew_driver_document('driving_licence', '00000000-0000-0000-0000-0000000000d1/renewal-dl.jpg', 'image/jpeg', current_date + 365)).needs_review,
            'renewed: flagged for the admin to check');
select t.ok((public.set_driver_online(true)).is_online, 'renewed: can drive again straight away');
select t.expect_error($$select public.admin_mark_document_checked((select id from public.driver_documents where doc_type = 'driving_licence' limit 1))$$, '%admin_only%');
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select public.admin_mark_document_checked((select id from public.driver_documents where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence'));
reset role;
select t.ok(not (select needs_review from public.driver_documents where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence'), 'admin marked it checked');

-- Reminders 14 and 3 days before; nothing on other days.
delete from public.push_outbox;
update public.driver_documents set expires_on = current_date + 14, reminded_on = null where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence';
select public.document_expiry_check();
select t.ok((select count(*) from public.push_outbox where title = 'Document expiring soon') = 1, '14 days before: reminder');
update public.driver_documents set expires_on = current_date + 10, reminded_on = null where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence';
select public.document_expiry_check();
select t.ok((select count(*) from public.push_outbox where title = 'Document expiring soon') = 1, '10 days before: no extra reminder');
update public.driver_documents set expires_on = current_date + 3 where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence';
select public.document_expiry_check();
select t.ok((select count(*) from public.push_outbox where title = 'Document expiring soon') = 2, '3 days before: second reminder');
update public.driver_documents set expires_on = current_date + 365 where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence';
-- Adding a missing date (documents uploaded before dates existed): once only.
update public.driver_documents set expires_on = null, needs_review = false where driver_id = '00000000-0000-0000-0000-0000000000d1' and doc_type = 'driving_licence';
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((public.set_my_document_expiry('driving_licence', current_date + 200)).needs_review, 'date added, flagged for checking');
select t.expect_error($$select public.set_my_document_expiry('driving_licence', current_date + 300)$$, '%cannot_set_expiry%');
reset role;
\warn 'document_expiry.test.sql: ALL PASSED'
