-- ============================================================================
-- Scope Admin Users RPCs to the caller's own organizations (multi-tenant isolation).
-- Users and shops from unrelated organizations are never returned or mutable.
-- If the caller owns/admins multiple organizations, only those shared orgs appear.
-- ============================================================================

create or replace function public.admin_list_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := public._require_platform_admin();
begin
  return jsonb_build_object(
    'users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id,
        'email', nullif(u.email, ''),
        'phone', public._display_phone(nullif(u.phone, '')),
        'name', coalesce(nullif(p.name, ''), u.raw_user_meta_data->>'name', ''),
        'createdAt', u.created_at,
        'lastSignInAt', u.last_sign_in_at,
        'disabled', coalesce(u.banned_until > now(), false),
        'isAdmin', exists (
          select 1 from public.platform_admins a
          where (a.email is not null and a.email = lower(u.email))
             or (a.phone is not null and a.phone = public._auth_phone(u.phone))
        ),
        'shops', coalesce((
          select jsonb_agg(jsonb_build_object('id', b.id, 'orgId', m.org_id, 'name', b.name, 'role', m.role) order by b.name)
          from public.memberships m
          join public.businesses b on b.org_id = m.org_id and b.deleted_at is null
          where m.user_id = u.id
            and exists (
              select 1 from public.memberships my
              where my.org_id = m.org_id
                and my.user_id = v_me
                and my.role in ('owner', 'admin')
            )
        ), '[]'::jsonb)
      ) order by u.created_at desc)
      from auth.users u
      left join public.profiles p on p.id = u.id
      where u.id = v_me
         or exists (
           select 1
           from public.memberships m
           join public.memberships my on my.org_id = m.org_id
           where m.user_id = u.id
             and my.user_id = v_me
             and my.role in ('owner', 'admin')
         )
    ), '[]'::jsonb),
    'shops', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'orgId', b.org_id, 'name', b.name) order by b.name)
      from public.businesses b
      where b.deleted_at is null
        and exists (
          select 1 from public.memberships my
          where my.org_id = b.org_id
            and my.user_id = v_me
            and my.role in ('owner', 'admin')
        )
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_create_user(
  p_contact text,
  p_password text,
  p_name text default '',
  p_org uuid default null,
  p_role public.member_role default 'editor'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public._require_platform_admin();
  r record;
begin
  if p_org is not null and not exists (
    select 1 from public.memberships
    where org_id = p_org and user_id = v_me and role in ('owner', 'admin')
  ) then
    raise exception 'You can only add users to your own organizations';
  end if;

  select * into r from public._ensure_auth_user_contact(p_contact, p_password, p_name);
  if p_org is not null then
    perform public._grant_membership(p_org, r.user_id, p_role);
  end if;
  return jsonb_build_object('user_id', r.user_id, 'created', r.created);
end;
$$;

create or replace function public.admin_set_password(p_user uuid, p_password text)
returns void
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_me uuid := public._require_platform_admin();
begin
  if p_user <> v_me and not exists (
    select 1
    from public.memberships m
    join public.memberships my on my.org_id = m.org_id
    where m.user_id = p_user and my.user_id = v_me and my.role in ('owner', 'admin')
  ) then
    raise exception 'User does not belong to any of your organizations';
  end if;
  if coalesce(length(p_password), 0) < 6 then
    raise exception 'Password must be at least 6 characters';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where id = p_user;
  if not found then raise exception 'User not found'; end if;
end;
$$;

create or replace function public.admin_set_disabled(p_user uuid, p_disabled boolean)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_me uuid := public._require_platform_admin();
begin
  if p_user = v_me then raise exception 'You cannot disable your own account'; end if;
  if not exists (
    select 1
    from public.memberships m
    join public.memberships my on my.org_id = m.org_id
    where m.user_id = p_user and my.user_id = v_me and my.role in ('owner', 'admin')
  ) then
    raise exception 'User does not belong to any of your organizations';
  end if;
  update auth.users
     set banned_until = case when p_disabled then now() + interval '100 years' else null end,
         updated_at = now()
   where id = p_user;
  if not found then raise exception 'User not found'; end if;
  if p_disabled then
    delete from auth.refresh_tokens where user_id::text = p_user::text;
    delete from auth.sessions where user_id = p_user;
  end if;
end;
$$;

revoke all on function public.admin_list_users() from public, anon;
revoke all on function public.admin_create_user(text, text, text, uuid, public.member_role) from public, anon;
revoke all on function public.admin_set_password(uuid, text) from public, anon;
revoke all on function public.admin_set_disabled(uuid, boolean) from public, anon;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_create_user(text, text, text, uuid, public.member_role) to authenticated;
grant execute on function public.admin_set_password(uuid, text) to authenticated;
grant execute on function public.admin_set_disabled(uuid, boolean) to authenticated;
