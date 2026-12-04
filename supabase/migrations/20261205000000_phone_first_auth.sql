-- ============================================================================
-- Mobile number is the default login (email stays optional).
--
-- Phone format, used everywhere in SQL and JS:
--   * auth.users.phone       → '91' + 10 digits, no '+'   (what Supabase GoTrue stores)
--   * profiles.phone          → '+91' + 10 digits
--   * platform_admins.phone   → '91' + 10 digits
--   * unused email / phone    → NULL, never '' (so unique indexes never collide)
--
-- Requires: Supabase Dashboard → Authentication → Providers → Phone switched ON, otherwise
-- GoTrue rejects signInWithPassword({ phone }). Mobile + password works without any SMS
-- provider; mobile OTP / "forgot password" by SMS additionally needs an SMS provider
-- (Twilio, MSG91, or a Send-SMS auth hook with DLT registration in India).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Phone normalisation
-- ---------------------------------------------------------------------------

-- '98765 43210', '+91 98765-43210', '09876543210', '919876543210' → '919876543210'. Anything else → NULL.
create or replace function public._auth_phone(p text)
returns text language plpgsql immutable set search_path = public as $$
declare
  d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if length(d) = 10 and d ~ '^[6-9]' then return '91' || d; end if;
  if length(d) = 11 and d like '0%' and substr(d, 2) ~ '^[6-9]' then return '91' || substr(d, 2); end if;
  if length(d) = 12 and d like '91%' and substr(d, 3) ~ '^[6-9]' then return d; end if;
  return null;
end;
$$;

-- Display / profiles form: '+919876543210'.
create or replace function public._display_phone(p text)
returns text language sql immutable set search_path = public as $$
  select case
    when public._auth_phone(p) is not null then '+' || public._auth_phone(p)
    else nullif(trim(coalesce(p, '')), '')
  end;
$$;

-- ---------------------------------------------------------------------------
-- profiles.phone always '+91…'
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, phone, email, name)
  values (
    new.id,
    public._display_phone(new.phone),
    nullif(lower(new.email), ''),
    coalesce(new.raw_user_meta_data->>'name', '')
  )
  on conflict (id) do update
    set phone = coalesce(excluded.phone, public.profiles.phone),
        email = coalesce(excluded.email, public.profiles.email);
  return new;
end;
$$;

create or replace function public.ensure_profile()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Not authenticated';
  end if;
  insert into public.profiles (id, phone, email)
  select u.id, public._display_phone(u.phone), nullif(lower(u.email), '') from auth.users u where u.id = v_user
  on conflict (id) do nothing;
  return v_user;
end;
$$;

-- Older rows were copied from auth.users as '91…' or ''.
update public.profiles set phone = null where phone = '';
update public.profiles p set phone = public._display_phone(p.phone)
where p.phone is not null and public._auth_phone(p.phone) is not null and p.phone <> public._display_phone(p.phone)
  and not exists (select 1 from public.profiles q where q.phone = public._display_phone(p.phone) and q.id <> p.id);

-- ---------------------------------------------------------------------------
-- platform_admins: by email OR mobile number
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'platform_admins' and column_name = 'id'
  ) then
    alter table public.platform_admins drop constraint if exists platform_admins_pkey;
    alter table public.platform_admins add column id uuid not null default gen_random_uuid();
    alter table public.platform_admins add constraint platform_admins_pkey primary key (id);
  end if;
end;
$$;
alter table public.platform_admins alter column email drop not null;
alter table public.platform_admins add column if not exists phone text;
create unique index if not exists platform_admins_email_key on public.platform_admins (email) where email is not null;
create unique index if not exists platform_admins_phone_key on public.platform_admins (phone) where phone is not null;
alter table public.platform_admins drop constraint if exists platform_admins_contact_check;
alter table public.platform_admins add constraint platform_admins_contact_check check (email is not null or phone is not null);

-- Lets you type any format in the SQL editor: insert into platform_admins (phone) values ('98765 43210');
create or replace function public._platform_admins_normalise()
returns trigger language plpgsql set search_path = public as $$
begin
  new.email := nullif(lower(trim(coalesce(new.email, ''))), '');
  if coalesce(trim(new.phone), '') = '' then
    new.phone := null;
  else
    new.phone := public._auth_phone(new.phone);
    if new.phone is null then raise exception 'Invalid mobile number for platform admin'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_platform_admins_normalise on public.platform_admins;
create trigger trg_platform_admins_normalise
  before insert or update on public.platform_admins
  for each row execute function public._platform_admins_normalise();

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from auth.users u
    join public.platform_admins a
      on (a.email is not null and a.email = lower(u.email))
      or (a.phone is not null and a.phone = public._auth_phone(u.phone))
    where u.id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- Logins by mobile number (email still accepted when the contact contains '@')
-- ---------------------------------------------------------------------------

-- The login for a mobile number or email, or NULL. Internal only.
create or replace function public._find_auth_user(p_contact text)
returns uuid language plpgsql stable security definer set search_path = public, auth as $$
declare
  v_phone text;
  v_id uuid;
begin
  if position('@' in coalesce(p_contact, '')) > 0 then
    select u.id into v_id from auth.users u where lower(u.email) = lower(trim(p_contact)) limit 1;
    return v_id;
  end if;
  v_phone := public._auth_phone(p_contact);
  if v_phone is null then return null; end if;
  select u.id into v_id from auth.users u
  where u.phone = v_phone or u.phone = '+' || v_phone
  limit 1;
  return v_id;
end;
$$;

-- Find or create a confirmed login for a mobile number (or email). Internal only.
create or replace function public._ensure_auth_user_contact(p_contact text, p_password text, p_name text default '')
returns table (user_id uuid, created boolean)
language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  v_phone text;
  v_id uuid;
  v_now timestamptz := now();
begin
  if position('@' in coalesce(p_contact, '')) > 0 then
    return query select * from public._ensure_auth_user(p_contact, p_password, p_name);
    return;
  end if;

  v_phone := public._auth_phone(p_contact);
  if v_phone is null then raise exception 'Invalid mobile number: enter a 10-digit Indian mobile number'; end if;

  v_id := public._find_auth_user(v_phone);
  if v_id is not null then
    return query select v_id, false;
    return;
  end if;

  if coalesce(length(p_password), 0) < 6 then raise exception 'Password must be at least 6 characters'; end if;

  v_id := gen_random_uuid();
  insert into auth.users (
    instance_id, id, aud, role, email, phone, encrypted_password, phone_confirmed_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', null, v_phone,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)), v_now,
    '', '', '', '',
    jsonb_build_object('provider', 'phone', 'providers', jsonb_build_array('phone')),
    jsonb_build_object('phone_verified', true) || case when coalesce(p_name, '') <> '' then jsonb_build_object('name', p_name) else '{}'::jsonb end,
    v_now, v_now
  );
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at)
  values (
    gen_random_uuid(), v_id, v_id::text, 'phone',
    jsonb_build_object('sub', v_id::text, 'phone', v_phone, 'email_verified', false, 'phone_verified', true),
    v_now, v_now
  );
  update public.profiles
     set phone = coalesce(phone, '+' || v_phone),
         name = case when name = '' and coalesce(p_name, '') <> '' then p_name else name end
   where id = v_id;
  return query select v_id, true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Platform admin: list (phone-aware) and create by mobile number
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_users()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_platform_admin();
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

drop function if exists public.admin_create_user(text, text, text, uuid, public.member_role);
create or replace function public.admin_create_user(
  p_contact text, p_password text, p_name text default '', p_org uuid default null, p_role public.member_role default 'editor'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  perform public._require_platform_admin();
  select * into r from public._ensure_auth_user_contact(p_contact, p_password, p_name);
  if p_org is not null then perform public._grant_membership(p_org, r.user_id, p_role); end if;
  return jsonb_build_object('user_id', r.user_id, 'created', r.created);
end;
$$;

-- ---------------------------------------------------------------------------
-- Shop owner / admin adds a team member by mobile number
-- ---------------------------------------------------------------------------
drop function if exists public.team_add_member(uuid, text, public.member_role, text, text);
create or replace function public.team_add_member(
  p_org uuid, p_contact text, p_role public.member_role, p_password text default null, p_name text default ''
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

  if public._find_auth_user(p_contact) is null and coalesce(length(p_password), 0) < 6 then
    raise exception 'New person: set a starting password (at least 6 characters) for them';
  end if;
  select * into r from public._ensure_auth_user_contact(p_contact, p_password, p_name);
  if r.user_id = v_me then raise exception 'That is your own account'; end if;
  perform public._grant_membership(p_org, r.user_id, p_role);
  return jsonb_build_object('user_id', r.user_id, 'created', r.created);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public._auth_phone(text) from public, anon, authenticated;
revoke all on function public._display_phone(text) from public, anon, authenticated;
revoke all on function public._platform_admins_normalise() from public, anon, authenticated;
revoke all on function public._find_auth_user(text) from public, anon, authenticated;
revoke all on function public._ensure_auth_user_contact(text, text, text) from public, anon, authenticated;

revoke all on function public.admin_create_user(text, text, text, uuid, public.member_role) from public, anon;
revoke all on function public.team_add_member(uuid, text, public.member_role, text, text) from public, anon;
grant execute on function public.admin_create_user(text, text, text, uuid, public.member_role) to authenticated;
grant execute on function public.team_add_member(uuid, text, public.member_role, text, text) to authenticated;
