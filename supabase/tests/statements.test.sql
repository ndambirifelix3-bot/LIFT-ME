-- Lift Me — weekly driver statements.
\set ON_ERROR_STOP 1
\pset footer off
reset role;
delete from public.driver_statements;
delete from public.push_outbox;
-- Move one completed trip of d1 into last week (Nairobi time).
create temp table lw as select (date_trunc('week', now() at time zone 'Africa/Nairobi') - interval '7 days')::date as wk;
update public.rides set completed_at = ((select wk from lw)::timestamp + interval '2 days 10 hours') at time zone 'Africa/Nairobi'
 where id = (select id from public.rides where driver_id = '00000000-0000-0000-0000-0000000000d1' and status = 'completed'
              order by completed_at desc limit 1);
create temp table expect as
  select count(*) as trips, coalesce(sum(driver_earnings), 0) as earnings from public.rides
   where driver_id = '00000000-0000-0000-0000-0000000000d1' and status = 'completed'
     and completed_at >= (select wk from lw)::timestamp at time zone 'Africa/Nairobi'
     and completed_at < ((select wk from lw) + 7)::timestamp at time zone 'Africa/Nairobi';

select public.weekly_statements_tick();
-- Whether it sends now depends on the time of day (from Monday 08:00); build directly to check the numbers.
select public.build_driver_statement('00000000-0000-0000-0000-0000000000d1', (select wk from lw));
select t.ok((select trips from public.driver_statements where driver_id = '00000000-0000-0000-0000-0000000000d1' and week_start = (select wk from lw))
            = (select trips from expect), 'trip count');
select t.ok((select earnings from public.driver_statements where driver_id = '00000000-0000-0000-0000-0000000000d1' and week_start = (select wk from lw))
            = (select earnings from expect), 'earnings');
-- Made only once.
select public.build_driver_statement('00000000-0000-0000-0000-0000000000d1', (select wk from lw));
select t.ok((select count(*) from public.driver_statements where driver_id = '00000000-0000-0000-0000-0000000000d1') = 1, 'one per week');
select public.weekly_statements_tick();
select t.ok((select count(*) from public.driver_statements where driver_id = '00000000-0000-0000-0000-0000000000d1') = 1, 'the hourly run does not make it twice');

-- Privacy.
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d2');
select t.ok((select count(*) from public.driver_statements) = 0, 'other drivers see nothing');
select t.expect_error($$select public.build_driver_statement('00000000-0000-0000-0000-0000000000d2', current_date)$$, '%permission denied%');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) from public.driver_statements) = 1, 'driver sees their own');
reset role;
select 'statements: ok' as result;
