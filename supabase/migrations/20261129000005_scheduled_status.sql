-- A ride booked for later waits as 'scheduled' until it is time to find a driver.
-- (Its own migration: a new enum value can only be used after this one commits.)
alter type public.ride_status add value if not exists 'scheduled' before 'searching';
