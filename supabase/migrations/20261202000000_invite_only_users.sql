-- ============================================================================
-- Invite-only user management, done inside the database (no service-role key needed).
--
--  * platform_admins: emails allowed to manage every user (the /admin page).
--  * admin_*  RPCs:   list users, add a user (email + starting password, optionally into a shop),
--                     reset a password, disable / enable a login.
--  * team_add_member: a shop owner/admin adds staff; creates their login if it does not exist.
--
-- Logins are written the same way Supabase Auth writes them (auth.users + auth.identities,
-- bcrypt password, email already confirmed), so they sign in with email + password straight away.
-- ============================================================================

create table if not exists public.platform_admins (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security; -- no policies: only the functions below read it

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from auth.users u
    join public.platform_admins a on a.email = lower(u.email)
    where u.id = auth.uid()
  );
$$;

create or replace function public._require_platform_admin()
returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not public.is_platform_admin() then raise exception 'Only the platform admin can do this'; end if;
  return auth.uid();
end;
$$;

-- Find the login for an email, or create it (confirmed, with this password). Internal only.
create or replace function public._ensure_auth_user(p_email text, p_password text, p_name text default '')
returns table (user_id uuid, created boolean)
language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_id uuid;
  v_now timestamptz := now();
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid email address'; end if;

  select u.id into v_id from auth.users u where lower(u.email) = v_email limit 1;
  if v_id is not null then
    return query select v_id, false;
    return;
  end if;

  if coalesce(length(p_password), 0) < 6 then raise exception 'Password must be at least 6 characters'; end if;

  v_id := gen_random_uuid();
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)), v_now,
    '', '', '', '',
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
    jsonb_build_object('email_verified', true) || case when coalesce(p_name, '') <> '' then jsonb_build_object('name', p_name) else '{}'::jsonb end,
    v_now, v_now
  );
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (
    gen_random_uuid(), v_id, v_id::text, 'email',
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    v_now, v_now
  );
  if coalesce(p_name, '') <> '' then
    update public.profiles set name = p_name where id = v_id and name = '';
  end if;
  return query select v_id, true;
end;
$$;

-- Add (or change) a membership without ever demoting the shop owner. Internal only.
create or replace function public._grant_membership(p_org uuid, p_user uuid, p_role public.member_role)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_role = 'owner' then raise exception 'A shop has only one owner'; end if;
  if not exists (select 1 from public.organizations where id = p_org) then raise exception 'Shop not found'; end if;
  insert into public.memberships (org_id, user_id, role) values (p_org, p_user, p_role)
  on conflict (org_id, user_id) do update set role = excluded.role
  where public.memberships.role <> 'owner';
end;
$$;

-- ---------------------------------------------------------------------------
-- Platform admin
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_users()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_platform_admin();
  return jsonb_build_object(
    'users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'phone', nullif(u.phone, ''),
        'name', coalesce(nullif(p.name, ''), u.raw_user_meta_data->>'name', ''),
        'createdAt', u.created_at,
        'lastSignInAt', u.last_sign_in_at,
        'disabled', coalesce(u.banned_until > now(), false),
        'isAdmin', exists (select 1 from public.platform_admins a where a.email = lower(u.email)),
        'shops', coalesce((
          select jsonb_agg(jsonb_build_object('id', b.id, 'orgId', m.org_id, 'name', b.name, 'role', m.role) order by b.name)
          from public.memberships m join public.businesses b on b.org_id = m.org_id and b.deleted_at is null
          where m.user_id = u.id
        ), '[]'::jsonb)
      ) order by u.created_at desc)
      from auth.users u left join public.profiles p on p.id = u.id
    ), '[]'::jsonb),
    'shops', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'orgId', b.org_id, 'name', b.name) order by b.name)
      from public.businesses b where b.deleted_at is null
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_create_user(
  p_email text, p_password text, p_name text default '', p_org uuid default null, p_role public.member_role default 'editor'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  perform public._require_platform_admin();
  select * into r from public._ensure_auth_user(p_email, p_password, p_name);
  if p_org is not null then perform public._grant_membership(p_org, r.user_id, p_role); end if;
  return jsonb_build_object('user_id', r.user_id, 'created', r.created);
end;
$$;

create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  perform public._require_platform_admin();
  if coalesce(length(p_password), 0) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = p_user;
  if not found then raise exception 'User not found'; end if;
end;
$$;

create or replace function public.admin_set_disabled(p_user uuid, p_disabled boolean)
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_me uuid := public._require_platform_admin();
begin
  if p_user = v_me then raise exception 'You cannot disable your own account'; end if;
  update auth.users
     set banned_until = case when p_disabled then now() + interval '100 years' else null end, updated_at = now()
   where id = p_user;
  if not found then raise exception 'User not found'; end if;
  if p_disabled then
    delete from auth.refresh_tokens where user_id::text = p_user::text; -- sign them out everywhere
    delete from auth.sessions where user_id = p_user;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shop owner / admin adds a team member
-- ---------------------------------------------------------------------------
create or replace function public.team_add_member(
  p_org uuid, p_email text, p_role public.member_role, p_password text default null, p_name text default ''
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.ensure_profile();
  v_my_role public.member_role;
  r record;
begin
  select role into v_my_role from public.memberships where org_id = p_org and user_id = v_me;
  if v_my_role is null or v_my_role not in ('owner', 'admin') then
    raise exception 'Only the shop owner or an admin can add members';
  end if;
  if p_role = 'admin' and v_my_role <> 'owner' then raise exception 'Only the owner can add another admin'; end if;

  if not exists (select 1 from auth.users where lower(email) = lower(trim(p_email))) and coalesce(length(p_password), 0) < 6 then
    raise exception 'New person: set a starting password (at least 6 characters) for them';
  end if;
  select * into r from public._ensure_auth_user(p_email, p_password, p_name);
  if r.user_id = v_me then raise exception 'That is your own account'; end if;
  perform public._grant_membership(p_org, r.user_id, p_role);
  return jsonb_build_object('user_id', r.user_id, 'created', r.created);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: internal helpers are not callable from the app; the rest need a signed-in user.
-- ---------------------------------------------------------------------------
revoke all on function public._require_platform_admin() from public, anon, authenticated;
revoke all on function public._ensure_auth_user(text, text, text) from public, anon, authenticated;
revoke all on function public._grant_membership(uuid, uuid, public.member_role) from public, anon, authenticated;

revoke all on function public.is_platform_admin() from public, anon;
revoke all on function public.admin_list_users() from public, anon;
revoke all on function public.admin_create_user(text, text, text, uuid, public.member_role) from public, anon;
revoke all on function public.admin_set_password(uuid, text) from public, anon;
revoke all on function public.admin_set_disabled(uuid, boolean) from public, anon;
revoke all on function public.team_add_member(uuid, text, public.member_role, text, text) from public, anon;

grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_create_user(text, text, text, uuid, public.member_role) to authenticated;
grant execute on function public.admin_set_password(uuid, text) to authenticated;
grant execute on function public.admin_set_disabled(uuid, boolean) to authenticated;
grant execute on function public.team_add_member(uuid, text, public.member_role, text, text) to authenticated;
