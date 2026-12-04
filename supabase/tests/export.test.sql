-- Lift Me — Admin → Downloads (CSV export).
\set ON_ERROR_STOP 1
\pset footer off
reset role;
select t.ok(public.money_units(1050, 'KES') = 1050, 'KES has no decimals');
select t.ok(public.money_units(1250, 'USD') = 12.50, 'USD in dollars and cents');
select t.ok(public.ride_ref('aa842614-10b6-41fd-8926-2af8fb214944') = 'AA842614', 'ride reference like the receipt');

set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.admin_export('rides', null, current_date - 30, current_date)$$, '%admin_only%');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.expect_error($$select public.admin_export('drivers', null, current_date - 30, current_date)$$, '%admin_only%');

select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.expect_error($$select public.admin_export('rides', null, current_date, current_date - 1)$$, '%bad_date_range%');
select t.expect_error($$select public.admin_export('rides', null, current_date - 500, current_date)$$, '%date_range_too_long%');
select t.expect_error($$select public.admin_export('secrets', null, current_date - 1, current_date)$$, '%unknown_export%');
select t.ok(json_typeof(public.admin_export(k, null, current_date - 365, current_date + 1)) = 'array', 'export works: ' || k)
  from unnest(array['rides', 'payments', 'driver_money', 'drivers', 'tips']) k;
select t.ok(json_array_length(public.admin_export('rides', 'nairobi', current_date - 365, current_date + 1)) > 0, 'rides found');
-- Columns come out in the fixed order, with money in normal units.
select t.ok((select string_agg(k, ',') from json_object_keys(public.admin_export('rides', 'nairobi', current_date - 365, current_date + 1) -> 0) k)
            like 'Ride,Requested,Completed,Status,%', 'column order kept');
select t.ok(exists (select 1 from json_array_elements(public.admin_export('drivers', 'nairobi', current_date - 365, current_date + 1)) e
                     where e ->> 'Driver' is not null), 'drivers listed');
select t.ok(json_array_length(public.admin_export('rides', 'no_such_market', current_date - 365, current_date + 1)) = 0, 'market filter');
reset role;
select t.ok(exists (select 1 from public.admin_actions where action = 'export' and target_id = 'drivers'), 'download logged');
select 'export: ok' as result;
