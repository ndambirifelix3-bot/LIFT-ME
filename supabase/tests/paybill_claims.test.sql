-- Lift Me — bank Paybill with one fixed account: driver types their M-Pesa code, admin confirms or rejects.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
create temp table mk as select market_code as code from public.drivers where id = '00000000-0000-0000-0000-0000000000d1';
grant select on mk to authenticated;
update public.markets set mpesa_paybill = '247247' where code = (select code from mk);
insert into public.driver_ledger (driver_id, kind, amount, currency, note)
values ('00000000-0000-0000-0000-0000000000d1', 'adjustment', -500, 'KES', 'claims test debt');
create temp table b0 as select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1';
grant select on b0 to authenticated;

-- No account set yet: claims are off; the wallet shows the phone-as-account mode.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.driver_claim_paybill_payment('ABC1234567', 100)$$, '%paybill_claims_off%');
select t.ok((public.get_my_wallet() -> 'paybill' ->> 'manual') = 'false', 'without an account: automatic mode');
-- Drivers can neither read nor set the private account.
select t.ok((select count(*) from public.market_payment_accounts) = 0, 'driver cannot read payment accounts');
select t.expect_error($$insert into public.market_payment_accounts (market_code, paybill_account) values ((select code from mk), '999')$$, '%row-level security%');

-- Admin sets the bank account number.
select t.as_user('00000000-0000-0000-0000-0000000000ad');
insert into public.market_payment_accounts (market_code, paybill_account) values ((select code from mk), '0123456789012');
select t.ok((select updated_by from public.market_payment_accounts where market_code = (select code from mk)) = '00000000-0000-0000-0000-0000000000ad', 'who set it is recorded');
set role anon;
select t.expect_error($$select count(*) from public.market_payment_accounts$$, '%permission denied%');
reset role;

-- The driver sees it in their wallet and claims a payment.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((public.get_my_wallet() -> 'paybill' ->> 'account') = '0123456789012' and (public.get_my_wallet() -> 'paybill' ->> 'manual') = 'true', 'wallet shows the fixed account');
select t.expect_error($$select public.driver_claim_paybill_payment('SHORT', 100)$$, '%bad_mpesa_code%');
select t.expect_error($$select public.driver_claim_paybill_payment('ABC1234567', 0)$$, '%bad_amount%');
select public.driver_claim_paybill_payment(' abc1234567 ', 300);
select t.expect_error($$select public.driver_claim_paybill_payment('ABC1234567', 300)$$, '%mpesa_code_used%');
select public.driver_claim_paybill_payment('XYZ1234567', 200);
select t.ok((select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1') = (select wallet_balance from b0), 'a claim alone does not change the balance');
select t.ok(jsonb_array_length(public.get_my_wallet() -> 'paybill_claims') = 2, 'driver sees their claims');
select t.expect_error($$select public.admin_confirm_paybill_claim((select id from public.paybill_payments where trans_id = 'ABC1234567'))$$, '%admin_only%');
reset role;
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000ad' and title = 'Driver says they paid'), 'admin told about the claim');
select t.ok((select status from public.paybill_payments where trans_id = 'ABC1234567') = 'claimed', 'code stored in capitals as a claim');

-- Admin confirms one (correcting the amount), rejects the other.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select public.admin_confirm_paybill_claim((select id from public.paybill_payments where trans_id = 'ABC1234567'), 250);
select t.expect_error($$select public.admin_confirm_paybill_claim((select id from public.paybill_payments where trans_id = 'ABC1234567'))$$, '%claim_already_reviewed%');
select t.expect_error($$select public.admin_reject_paybill_claim((select id from public.paybill_payments where trans_id = 'XYZ1234567'), ' ')$$, '%reason_required%');
select public.admin_reject_paybill_claim((select id from public.paybill_payments where trans_id = 'XYZ1234567'), 'Not on the bank statement.');
reset role;
select t.ok((select wallet_balance from public.drivers where id = '00000000-0000-0000-0000-0000000000d1') = (select wallet_balance from b0) + 250, 'confirmed amount credited');
select t.ok(exists (select 1 from public.driver_ledger where reference = 'ABC1234567' and kind = 'driver_payment' and amount = 250), 'ledger entry with the code');
select t.ok((select status = 'rejected' and review_note = 'Not on the bank statement.' from public.paybill_payments where trans_id = 'XYZ1234567'), 'rejected with the reason');
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1' and title = 'Payment not confirmed'), 'driver told about the rejection');

-- Clean up so later tests see the market as before.
delete from public.market_payment_accounts;
update public.markets set mpesa_paybill = '' where code = (select code from mk);
\warn 'paybill_claims.test.sql: ALL PASSED'
