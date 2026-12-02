-- Lift Me — drivers pay through the Paybill (account = phone); cash-trip commission notice.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
create temp table dph as select phone from public.profiles where id = '00000000-0000-0000-0000-0000000000d1';
grant select on dph to authenticated;
select t.ok((select phone from dph) like '+254%', 'test driver has a Kenyan phone');
select t.ok(public.kenyan_phone('0712 345 678') = '+254712345678' and public.kenyan_phone('254712345678') = '+254712345678'
            and public.kenyan_phone('712345678') = '+254712345678' and public.kenyan_phone('12345') is null, 'account numbers read as phones');

-- Give the driver a debt of 300.
insert into public.driver_ledger (driver_id, kind, amount, currency, note)
values ('00000000-0000-0000-0000-0000000000d1', 'adjustment', -300, 'KES', 'test debt');
create temp table b0 as select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1';
delete from public.push_outbox;

-- Paid 200 with the account number typed the local way (07…).
select public.record_paybill_payment('TEST0001', 200.00, '0' || substr((select phone from dph), 5), '2547XXXXXX', 'TEST DRIVER', '600000', '{}');
select t.ok((select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1') = (select wallet_balance from b0) + 200, 'balance went down by 200');
select t.ok((select status = 'matched' and driver_id = '00000000-0000-0000-0000-0000000000d1' from public.paybill_payments where trans_id = 'TEST0001'), 'payment matched to the driver');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and title like 'Payment received%'), 'driver told');
select t.ok(exists (select 1 from public.driver_ledger where reference = 'TEST0001' and kind = 'driver_payment' and amount = 200), 'ledger entry with the M-Pesa code');

-- Safaricom sends the same confirmation twice: counted once.
select t.ok((public.record_paybill_payment('TEST0001', 200, '0700000000', null, null, null, '{}') ->> 'duplicate')::boolean, 'duplicate ignored');
select t.ok((select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1') = (select wallet_balance from b0) + 200, 'balance unchanged by the duplicate');

-- Wrong account number: kept for the admin, then assigned.
select public.record_paybill_payment('TEST0002', 100, '0799999999', null, 'SOMEONE', '600000', '{}');
select t.ok((select status from public.paybill_payments where trans_id = 'TEST0002') = 'unmatched', 'unknown account kept as unmatched');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from public.paybill_payments) = 1, 'driver sees only their own payments');
select t.expect_error($$select public.admin_assign_paybill_payment((select id from public.paybill_payments limit 1), '0700000000')$$, '%admin_only%');
select t.expect_error($$select public.record_paybill_payment('X', 1, '0700000000', null, null, null, '{}')$$, '%permission denied%');
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.ok((select count(*) from public.paybill_payments) = 2, 'admin sees all payments');
select public.admin_assign_paybill_payment((select id from public.paybill_payments where trans_id = 'TEST0002'), (select phone from dph));
reset role;
select t.ok((select status from public.paybill_payments where trans_id = 'TEST0002') = 'matched', 'admin assigned it');
select t.ok((select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1') = (select wallet_balance from b0) + 300, 'debt fully paid');

-- Cash commission notice.
delete from public.push_outbox;
insert into public.driver_ledger (driver_id, kind, amount, currency, ride_id, note)
values ('00000000-0000-0000-0000-0000000000d1', 'cash_commission', -45, 'KES',
        (select id from public.rides where driver_id = '00000000-0000-0000-0000-0000000000d1'
            and id not in (select ride_id from public.driver_ledger where ride_id is not null) limit 1), 'test commission');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1'
            and title = 'Cash trip: commission added' and body like 'KES 45 commission on your cash trip.%'), 'driver told the commission and the new total');
reset role;

-- The wallet tells the driver the Paybill number and their account number (their phone, 07…).
update public.markets set mpesa_paybill = '600000' where code = (select market_code from public.drivers where id = '00000000-0000-0000-0000-0000000000d1');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((public.get_my_wallet() -> 'paybill' ->> 'number') = '600000', 'wallet shows the Paybill number');
select t.ok((public.get_my_wallet() -> 'paybill' ->> 'account') ~ '^0[17][0-9]{8}$', 'wallet shows the account number (07…)');
reset role;
\warn 'paybill.test.sql: ALL PASSED'
