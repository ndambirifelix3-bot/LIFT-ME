-- Only accounts on this list can be admin. The owner asked that ONLY his email account
-- (nderitondungu@gmail.com) can open the admin dashboard. Nobody can add to this list from the app:
-- no grants, RLS on and no policies — only the database owner (Supabase SQL editor) can change it.
create table if not exists public.admin_allowlist (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  note text,
  added_at timestamptz not null default now()
);
alter table public.admin_allowlist enable row level security;
revoke all on public.admin_allowlist from anon, authenticated;

create or replace function public.guard_admin_role()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.role = 'admin' and not exists (select 1 from public.admin_allowlist a where a.user_id = new.id) then
    raise exception 'admin_not_allowed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_admin_role() from public, anon, authenticated;

drop trigger if exists profiles_guard_admin_role on public.profiles;
create trigger profiles_guard_admin_role
  before insert or update of role on public.profiles
  for each row execute function public.guard_admin_role();

-- The owner's account (live project only: on any other database this inserts nothing).
insert into public.admin_allowlist (user_id, note)
select p.id, 'Owner: Joseph Ndungu (email login)' from public.profiles p
where p.id = '3591afb0-db46-4fde-b089-228247a3f81d'
on conflict do nothing;

-- Every other admin becomes a passenger.
update public.profiles set role = 'passenger'
where role = 'admin' and id not in (select user_id from public.admin_allowlist);
