create or replace function public.prevent_last_active_admin_demotion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin' and new.role <> 'admin' then
    perform pg_advisory_xact_lock(hashtext('public.profiles:last-active-admin'));

    if not exists (
      select 1
      from public.profiles as profile
      join auth.users as auth_user on auth_user.id = profile.id
      where profile.role = 'admin'
        and profile.id <> old.id
        and (auth_user.banned_until is null or auth_user.banned_until <= now())
    ) then
      raise exception using
        errcode = '23514',
        message = 'The last active administrator cannot be demoted.';
    end if;
  end if;

  return new;
end;
$$;

create trigger protect_last_active_admin_demotion
  before update of role on public.profiles
  for each row
  when (old.role is distinct from new.role)
  execute function public.prevent_last_active_admin_demotion();
