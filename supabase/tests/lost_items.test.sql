-- Lift Me — lost items: passenger reports, driver answers, chat reopens while it is sorted out.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
update public.rides set status = 'cancelled' where status in ('scheduled', 'searching', 'accepted', 'arrived', 'in_progress');
update public.drivers set is_online = (id = '00000000-0000-0000-0000-0000000000d1');
update public.driver_locations set location = public.make_point(-1.2870, 36.8180), updated_at = now()
 where driver_id = '00000000-0000-0000-0000-0000000000d1';
update public.markets set cancellation_fee = 0, referral_friend_percent = 0, ride_pin_required = false where code = 'nairobi';

create temp table lq as select id from public.create_quote('00000000-0000-0000-0000-0000000000a1', -1.2864, 36.8172, 'CBD', null, -1.30, 36.79, 'Kilimani', 5000, 900, null);
grant select on lq to authenticated;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
create temp table lr as select id from public.request_ride((select id from lq), 'lift', 'cash');
reset role; grant select on lr to authenticated; set role authenticated;

-- Not finished yet: can't report.
select t.expect_error($$select public.report_lost_item((select id from lr), 'Black umbrella')$$, '%lost_item_trip_not_finished%');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select public.accept_ride((select id from lr));
select public.driver_arrived((select id from lr));
select public.start_trip((select id from lr));
select public.complete_trip((select id from lr));
select t.expect_error($$select public.send_ride_message((select id from lr), 'hi')$$, '%chat_closed%');

-- Passenger reports.
select t.as_user('00000000-0000-0000-0000-0000000000a1');
reset role; delete from public.push_outbox; set role authenticated;
select t.expect_error($$select public.report_lost_item((select id from lr), 'x')$$, '%lost_item_describe%');
select public.report_lost_item((select id from lr), '  Black umbrella on the back seat ');
select t.expect_error($$select public.report_lost_item((select id from lr), 'Another thing')$$, '%lost_item_already_reported%');
select t.ok((select status from public.lost_items where ride_id = (select id from lr)) = 'reported', 'report saved');
select t.expect_error($$update public.lost_items set status = 'returned'$$, '%permission denied%');
reset role;
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000d1'
  and title = 'Passenger left something behind' and body like '%Black umbrella on the back seat%'), 'driver told');
select t.ok(exists (select 1 from public.support_reports where ride_id = (select id from lr) and category = 'lost_item'), 'admin gets a support report');
set role authenticated;

-- Others can't see or answer it.
select t.as_user('00000000-0000-0000-0000-0000000000d2');
select t.ok((select count(*) from public.lost_items) = 0, 'another driver sees nothing');
select t.expect_error($$select public.answer_lost_item((select id from public.lost_items limit 1), true)$$, '%not_your_ride%');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.answer_lost_item((select id from public.lost_items limit 1), true)$$, '%not_your_ride%');

-- Chat reopens; driver found it.
select public.send_ride_message((select id from lr), 'Did you find my umbrella?');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
reset role; delete from public.push_outbox; set role authenticated;
select public.answer_lost_item((select id from public.lost_items where ride_id = (select id from lr)), true, 'Yes, I have it');
reset role;
select t.ok(exists (select 1 from public.push_outbox where user_id = '00000000-0000-0000-0000-0000000000a1'
  and title = 'Good news: your item was found' and url = '/passenger/chat/' || (select id from lr)), 'passenger told it was found');
set role authenticated;
select public.send_ride_message((select id from lr), 'I can drop it at the CBD at 5pm');

-- Passenger got it back: closed, chat closes.
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.close_lost_item((select id from public.lost_items where ride_id = (select id from lr)));
select t.ok((select status from public.lost_items where ride_id = (select id from lr)) = 'returned', 'marked returned');
select t.expect_error($$select public.send_ride_message((select id from lr), 'thanks!')$$, '%chat_closed%');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.answer_lost_item((select id from public.lost_items where ride_id = (select id from lr)), false)$$, '%lost_item_closed%');

-- Too late after 7 days.
reset role;
update public.lost_items set status = 'closed' where ride_id = (select id from lr);
update public.rides set completed_at = now() - interval '8 days' where id = (select id from lr);
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.report_lost_item((select id from lr), 'Phone charger')$$, '%lost_item_too_late%');
reset role;
\warn 'lost_items.test.sql: ALL PASSED'
