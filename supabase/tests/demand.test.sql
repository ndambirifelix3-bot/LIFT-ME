-- Lift Me — Admin → Demand map.
\set ON_ERROR_STOP 1
\pset footer off
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.expect_error($$select public.admin_demand('nairobi', 30)$$, '%admin_only%');
select t.as_user('00000000-0000-0000-0000-0000000000ad');
select t.expect_error($$select public.admin_demand('atlantis', 30)$$, '%unknown_market%');
select t.ok(json_array_length(public.admin_demand('nairobi', 365) -> 'hours') = 24, 'all 24 hours');
select t.ok((public.admin_demand('nairobi', 365) -> 'totals' ->> 'requests')::int > 0, 'requests counted');
select t.ok(json_array_length(public.admin_demand('nairobi', 365) -> 'cells') > 0, 'map squares');
-- Squares are rounded to about 110 m (3 decimals).
select t.ok(not exists (select 1 from json_array_elements(public.admin_demand('nairobi', 365) -> 'cells') c
                         where (c ->> 'lat')::numeric <> round((c ->> 'lat')::numeric, 3)), 'squares rounded');
select t.ok((select sum((h ->> 'requests')::int) from json_array_elements(public.admin_demand('nairobi', 365) -> 'hours') h)
            = (public.admin_demand('nairobi', 365) -> 'totals' ->> 'requests')::int, 'hours add up');
select t.ok((public.admin_demand('nairobi', 365) -> 'totals' ->> 'missed')::int
            <= (public.admin_demand('nairobi', 365) -> 'totals' ->> 'requests')::int, 'missed within requests');
reset role;
select 'demand: ok' as result;
