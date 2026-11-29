-- Lift Me — admin business dashboard numbers. Runs last (uses the trips earlier tests created).
\set ON_ERROR_STOP 1
\pset footer off
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.admin_business_stats('nairobi', 'week')$$, '%admin_only%');
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.expect_error($$select public.admin_business_stats('nairobi', 'decade')$$, '%bad_period%');
create temp table s as select public.admin_business_stats('nairobi', 'week') as j;
reset role;
select t.ok(jsonb_array_length((select j -> 'series' from s)) = 7, 'week: 7 daily bars');
select t.ok((select (j -> 'current' ->> 'completed')::int from s)
            = (select count(*) from public.rides where market_code = 'nairobi' and status = 'completed'
                and completed_at >= (select (j ->> 'from')::timestamp at time zone 'Africa/Nairobi' from s)),
            'completed trips match the rides table');
select t.ok((select (j -> 'current' ->> 'completed')::int from s)
            = (select sum((b ->> 'trips')::int) from s, jsonb_array_elements(j -> 'series') b), 'bars add up to the total');
select t.ok((select (j -> 'current' ->> 'trip_value')::bigint from s)
            = (select sum((b ->> 'trip_value')::bigint) from s, jsonb_array_elements(j -> 'series') b), 'trip value adds up');
select t.ok((select jsonb_array_length(j -> 'top_drivers') from s) between 1 and 5, 'top drivers listed (max 5)');
select t.ok((select (j -> 'previous' ->> 'completed')::int from s) = 0, 'nothing in the previous week (all test trips are new)');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.ok(jsonb_array_length(public.admin_business_stats('nairobi', 'year') -> 'series') = 12, 'year: 12 monthly bars');
select t.ok(jsonb_array_length(public.admin_business_stats('nairobi', 'quarter') -> 'series') = 13, 'quarter: 13 weekly bars');
reset role;
\warn 'business_stats.test.sql: ALL PASSED'
