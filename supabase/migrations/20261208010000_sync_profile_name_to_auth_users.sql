-- ============================================================================
-- Automatically sync public.profiles.name -> auth.users.raw_user_meta_data
-- so Supabase Authentication → Users "Display name" always stays populated.
-- ============================================================================

create or replace function public.fn_sync_profile_name_to_auth()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if coalesce(trim(new.name), '') <> '' then
    update auth.users
    set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object('name', trim(new.name), 'full_name', trim(new.name)),
        updated_at = now()
    where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists tr_profiles_sync_auth_name on public.profiles;
create trigger tr_profiles_sync_auth_name
after insert or update of name on public.profiles
for each row execute function public.fn_sync_profile_name_to_auth();

-- Backfill existing profiles that already have a name into auth.users
update auth.users u
set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb)
  || jsonb_build_object('name', trim(p.name), 'full_name', trim(p.name)),
    updated_at = now()
from public.profiles p
where p.id = u.id
  and coalesce(trim(p.name), '') <> ''
  and coalesce(u.raw_user_meta_data->>'full_name', '') <> trim(p.name);
