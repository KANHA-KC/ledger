-- ============================================================================
-- Per-register access.
--
-- Roles in a shop are now just two:
--   * Admin  (memberships.role owner / admin): full access, the only ones who create,
--     rename, hide or delete registers and who manage the team.
--   * Member (memberships.role editor / viewer): sees only the registers an admin has
--     shared with them, as Editor (add / change entries, change the register's fields)
--     or Viewer (read only).
--
-- Access is stored per top-level register; sub-registers follow their parent.
-- Udhaar and owner-capital registers (categories.special / key) are shared with every member: editable for anyone
-- who is Editor on at least one register, read-only otherwise.
-- Safe to run more than once.
-- ============================================================================

create table if not exists public.register_access (
  org_id uuid not null,
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  user_id uuid not null,
  access text not null check (access in ('editor', 'viewer')),
  updated_at timestamptz not null default now(),
  primary key (category_id, user_id),
  foreign key (org_id, user_id) references public.memberships(org_id, user_id) on delete cascade
);
create index if not exists register_access_user_idx on public.register_access (user_id, business_id);

alter table public.register_access enable row level security;
drop policy if exists p_regacc_read on public.register_access;
create policy p_regacc_read on public.register_access for select
  using (user_id = auth.uid() or public.is_member(org_id, 'admin'));
-- No write policies: changed only through register_access_replace().
grant select on public.register_access to authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public._has_editor_grant(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.register_access
    where org_id = p_org and user_id = auth.uid() and access = 'editor'
  );
$$;

-- Udhaar and owner-capital registers: used by every member, never granted one by one.
create or replace function public._is_shared_register(p_special text, p_key text)
returns boolean language sql immutable as $$
  select p_special is not null or p_key = 'malik' or lower(coalesce(p_key, '')) like 'udhaar%';
$$;

-- 'admin' | 'editor' | 'viewer' | null (no access) for the signed-in user on a register.
create or replace function public.register_level(p_cat uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid;
  v_root uuid;
  v_shared boolean;
  v_acc text;
begin
  if p_cat is null then return null; end if;
  select r.org_id, r.id, public._is_shared_register(r.special, r.key) into v_org, v_root, v_shared
    from public.categories c
    join public.categories r on r.id = coalesce(c.parent_id, c.id)
   where c.id = p_cat;
  if v_org is null then return null; end if;
  if public.is_member(v_org, 'admin') then return 'admin'; end if;
  if not public.is_member(v_org) then return null; end if;
  if v_shared then
    return case when public._has_editor_grant(v_org) then 'editor' else 'viewer' end;
  end if;
  select access into v_acc from public.register_access where category_id = v_root and user_id = auth.uid();
  return v_acc;
end;
$$;

create or replace function public.can_view_register(p_org uuid, p_cat uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member(p_org, 'admin')
      or (public.is_member(p_org) and (p_cat is null or public.register_level(p_cat) is not null));
$$;

create or replace function public.can_edit_register(p_org uuid, p_cat uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member(p_org, 'admin')
      or (p_cat is null and public._has_editor_grant(p_org))
      or (p_cat is not null and public.register_level(p_cat) in ('admin', 'editor'));
$$;

-- ---------------------------------------------------------------------------
-- Backfill: existing editors / viewers keep what they could do before, on every register.
-- ---------------------------------------------------------------------------
insert into public.register_access (org_id, business_id, category_id, user_id, access)
select m.org_id, c.business_id, c.id, m.user_id, m.role::text
  from public.memberships m
  join public.categories c on c.org_id = m.org_id
 where m.role in ('editor', 'viewer')
   and c.parent_id is null and not public._is_shared_register(c.special, c.key) and c.deleted_at is null
on conflict (category_id, user_id) do nothing;

-- ---------------------------------------------------------------------------
-- Row-level security on the data itself
-- ---------------------------------------------------------------------------
drop policy if exists p_cat_read on public.categories;
create policy p_cat_read on public.categories for select
  using (public.can_view_register(org_id, id));
drop policy if exists p_cat_write on public.categories;
create policy p_cat_write on public.categories for all using (public.is_member(org_id, 'admin'));

drop policy if exists p_txns_read on public.txns;
create policy p_txns_read on public.txns for select
  using (public.can_view_register(org_id, category_id));
drop policy if exists p_txns_insert on public.txns;
create policy p_txns_insert on public.txns for insert
  with check (public.can_edit_register(org_id, category_id));
drop policy if exists p_txns_update on public.txns;
create policy p_txns_update on public.txns for update
  using (public.can_edit_register(org_id, category_id));

-- ---------------------------------------------------------------------------
-- Admin: set everything one member can open in one shop (replaces their old list).
-- p_grants: {"<register id>": "editor" | "viewer", ...}
-- ---------------------------------------------------------------------------
create or replace function public.register_access_replace(p_business uuid, p_user uuid, p_grants jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_role public.member_role;
  v_n int;
begin
  select org_id into v_org from public.businesses where id = p_business;
  if v_org is null or not public.is_member(v_org, 'admin') then
    raise exception 'Only an admin can change register access';
  end if;
  select role into v_role from public.memberships where org_id = v_org and user_id = p_user;
  if v_role is null then raise exception 'Not a member of this shop'; end if;
  if v_role in ('owner', 'admin') then raise exception 'Admins already have access to every register'; end if;

  delete from public.register_access where business_id = p_business and user_id = p_user;
  insert into public.register_access (org_id, business_id, category_id, user_id, access)
  select v_org, p_business, c.id, p_user, g.value
    from jsonb_each_text(coalesce(p_grants, '{}'::jsonb)) g
    join public.categories c on c.id = g.key::uuid
   where c.business_id = p_business and c.parent_id is null and not public._is_shared_register(c.special, c.key)
     and g.value in ('editor', 'viewer');
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Admin: make a member an Admin or a Member. The owner cannot be changed.
create or replace function public.team_set_role(p_org uuid, p_user uuid, p_role public.member_role)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_my_role public.member_role;
  v_role public.member_role;
begin
  select role into v_my_role from public.memberships where org_id = p_org and user_id = auth.uid();
  if v_my_role is null or v_my_role not in ('owner', 'admin') then
    raise exception 'Only an admin can change roles';
  end if;
  if p_role = 'owner' then raise exception 'A shop has only one owner'; end if;
  select role into v_role from public.memberships where org_id = p_org and user_id = p_user;
  if v_role is null then raise exception 'Not a member of this shop'; end if;
  if v_role = 'owner' then raise exception 'The owner''s role cannot be changed'; end if;
  if (p_role = 'admin' or v_role = 'admin') and v_my_role <> 'owner' then
    raise exception 'Only the owner can add or remove an admin';
  end if;
  update public.memberships set role = p_role where org_id = p_org and user_id = p_user;
  if p_role = 'admin' then
    delete from public.register_access where org_id = p_org and user_id = p_user;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- sync_pull: members only receive the registers (and their entries) shared with them.
-- ---------------------------------------------------------------------------
create or replace function public.sync_pull(
  p_business_id uuid,
  p_since bigint default 0
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid;
  v_ver bigint;
begin
  select org_id into v_org from public.businesses where id = p_business_id;
  if v_org is null or not public.is_member(v_org, 'viewer') then
    raise exception 'Unauthorized to read business %', p_business_id;
  end if;

  select last_value into v_ver from sync_seq;

  return jsonb_build_object(
    'business', (select row_to_json(b) from public.businesses b where b.id = p_business_id),
    'accounts', coalesce((select jsonb_agg(row_to_json(a)) from public.accounts a
                          where a.business_id = p_business_id and a.server_version > p_since), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(row_to_json(c)) from public.categories c
                            where c.business_id = p_business_id and c.server_version > p_since
                              and public.can_view_register(v_org, c.id)), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(row_to_json(p)) from public.parties p
                         where p.business_id = p_business_id and p.server_version > p_since), '[]'::jsonb),
    'txns', coalesce((select jsonb_agg(row_to_json(t)) from public.txns t
                      where t.business_id = p_business_id and t.server_version > p_since
                        and public.can_view_register(v_org, t.category_id)), '[]'::jsonb),
    'server_version', v_ver
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- sync_push: same as before, plus
--   * registers: only admins create / rename / hide / delete; an Editor of a register may
--     change just its fields
--   * entries: only in registers you can edit (old and new register when moving one)
--   * wallets / parties: admins, or members who are Editor somewhere
-- Rows you may not change are skipped, not rejected, so one stale edit never blocks a sync.
-- ---------------------------------------------------------------------------
create or replace function public.sync_push(
  p_business_id uuid,
  p_changes jsonb
) returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_admin boolean;
  v_writer boolean;
  item jsonb;
  v_ver bigint;
begin
  select org_id into v_org from public.businesses where id = p_business_id;
  if v_org is null or not public.is_member(v_org, 'viewer') then
    raise exception 'Unauthorized to push to business %', p_business_id;
  end if;
  v_admin := public.is_member(v_org, 'admin');
  v_writer := v_admin or public._has_editor_grant(v_org);
  if not v_writer then
    raise exception 'View-only access: you cannot change this shop';
  end if;

  -- business (rename etc.) — admins only, silently ignored for others
  if v_admin and p_changes ? 'business' and jsonb_typeof(p_changes->'business') = 'object' then
    item := p_changes->'business';
    update public.businesses set
      name = coalesce(item->>'name', name),
      type = coalesce(item->>'type', type),
      language = coalesce(item->>'language', language),
      fy_start_month = coalesce((item->>'fy_start_month')::int, fy_start_month),
      owner_phone = coalesce(item->>'owner_phone', owner_phone),
      updated_at = coalesce((item->>'updated_at')::timestamptz, now())
    where id = p_business_id;
  end if;

  -- accounts
  for item in select value from jsonb_array_elements(coalesce(p_changes->'accounts', '[]'::jsonb)) loop
    if item ? 'kind' then
      insert into public.accounts as a (
        id, business_id, org_id, kind, name_en, name_hi, icon, opening, system, details,
        is_default, hidden, deleted_at, updated_at
      ) values (
        (item->>'id')::uuid, p_business_id, v_org, item->>'kind',
        coalesce(item->>'name_en', ''), coalesce(item->>'name_hi', ''), coalesce(item->>'icon', '💳'),
        coalesce((item->>'opening')::bigint, 0), coalesce((item->>'system')::boolean, false),
        coalesce(item->'details', '{}'::jsonb), coalesce((item->>'is_default')::boolean, false),
        coalesce((item->>'hidden')::boolean, false), (item->>'deleted_at')::timestamptz,
        coalesce((item->>'updated_at')::timestamptz, now())
      ) on conflict (id) do update set
        kind = excluded.kind, name_en = excluded.name_en, name_hi = excluded.name_hi, icon = excluded.icon,
        opening = excluded.opening, system = excluded.system, is_default = excluded.is_default,
        hidden = excluded.hidden, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
      where a.business_id = excluded.business_id and a.updated_at <= excluded.updated_at;
    else
      update public.accounts set deleted_at = coalesce((item->>'deleted_at')::timestamptz, now()), updated_at = now()
      where id = (item->>'id')::uuid and business_id = p_business_id;
    end if;
  end loop;

  -- categories (parents first)
  for item in
    select value from jsonb_array_elements(coalesce(p_changes->'categories', '[]'::jsonb))
    order by (value->>'parent_id') is not null
  loop
    if not v_admin then
      -- Editor of this register: only its fields.
      if item ? 'fields' and public.register_level((item->>'id')::uuid) = 'editor' then
        update public.categories c set
          fields = item->'fields',
          updated_at = coalesce((item->>'updated_at')::timestamptz, now())
        where c.id = (item->>'id')::uuid and c.business_id = p_business_id
          and c.updated_at <= coalesce((item->>'updated_at')::timestamptz, now());
      end if;
      continue;
    end if;
    if item ? 'direction' then
      insert into public.categories as c (
        id, business_id, org_id, direction, name_en, name_hi, icon, color, parent_id, is_default,
        sort, hidden, special, key, fields, deleted_at, updated_at
      ) values (
        (item->>'id')::uuid, p_business_id, v_org, item->>'direction',
        coalesce(item->>'name_en', ''), coalesce(item->>'name_hi', ''),
        coalesce(item->>'icon', '🏷️'), coalesce(item->>'color', '#007AFF'),
        (item->>'parent_id')::uuid, coalesce((item->>'is_default')::boolean, false),
        coalesce((item->>'sort')::int, 0), coalesce((item->>'hidden')::boolean, false),
        item->>'special', item->>'key', coalesce(item->'fields', '[]'::jsonb),
        (item->>'deleted_at')::timestamptz,
        coalesce((item->>'updated_at')::timestamptz, now())
      ) on conflict (id) do update set
        direction = excluded.direction, name_en = excluded.name_en, name_hi = excluded.name_hi,
        icon = excluded.icon, color = excluded.color, parent_id = excluded.parent_id,
        is_default = excluded.is_default, sort = excluded.sort, hidden = excluded.hidden,
        special = excluded.special, key = excluded.key,
        fields = case when item ? 'fields' then excluded.fields else c.fields end,
        deleted_at = excluded.deleted_at,
        updated_at = excluded.updated_at
      where c.business_id = excluded.business_id and c.updated_at <= excluded.updated_at;
    else
      update public.categories set deleted_at = coalesce((item->>'deleted_at')::timestamptz, now()), updated_at = now()
      where id = (item->>'id')::uuid and business_id = p_business_id;
    end if;
  end loop;

  -- parties
  for item in select value from jsonb_array_elements(coalesce(p_changes->'parties', '[]'::jsonb)) loop
    if item ? 'name' then
      insert into public.parties as p (
        id, business_id, org_id, name, name_alt, phone, type, created_at, deleted_at, updated_at
      ) values (
        (item->>'id')::uuid, p_business_id, v_org, item->>'name', coalesce(item->>'name_alt', ''),
        item->>'phone', coalesce(nullif(item->>'type', ''), 'customer'),
        coalesce((item->>'created_at')::timestamptz, now()),
        (item->>'deleted_at')::timestamptz, coalesce((item->>'updated_at')::timestamptz, now())
      ) on conflict (id) do update set
        name = excluded.name, name_alt = excluded.name_alt, phone = excluded.phone, type = excluded.type,
        deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
      where p.business_id = excluded.business_id and p.updated_at <= excluded.updated_at;
    else
      update public.parties set deleted_at = coalesce((item->>'deleted_at')::timestamptz, now()), updated_at = now()
      where id = (item->>'id')::uuid and business_id = p_business_id;
    end if;
  end loop;

  -- txns: only in registers this user may edit
  for item in select value from jsonb_array_elements(coalesce(p_changes->'txns', '[]'::jsonb)) loop
    if item ? 'date' and item ? 'amount' then
      if not public.can_edit_register(v_org, (item->>'category_id')::uuid) then continue; end if;
      insert into public.txns as t (
        id, business_id, org_id, date, amount, direction, category_id, account_id,
        party_id, note, photo_id, created_by, extra, created_at, deleted_at, updated_at
      ) values (
        (item->>'id')::uuid, p_business_id, v_org, (item->>'date')::date, (item->>'amount')::bigint,
        item->>'direction', (item->>'category_id')::uuid, (item->>'account_id')::uuid,
        (item->>'party_id')::uuid, coalesce(item->>'note', ''),
        (item->>'photo_id')::uuid, coalesce(item->>'created_by', ''),
        coalesce(item->'extra', '{}'::jsonb),
        coalesce((item->>'created_at')::timestamptz, now()),
        (item->>'deleted_at')::timestamptz, coalesce((item->>'updated_at')::timestamptz, now())
      ) on conflict (id) do update set
        date = excluded.date, amount = excluded.amount, direction = excluded.direction,
        category_id = excluded.category_id, account_id = excluded.account_id,
        party_id = excluded.party_id, note = excluded.note,
        photo_id = excluded.photo_id,
        extra = case when item ? 'extra' then excluded.extra else t.extra end,
        deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
      where t.business_id = excluded.business_id and t.updated_at <= excluded.updated_at
        and public.can_edit_register(v_org, t.category_id);
    else
      update public.txns t set deleted_at = coalesce((item->>'deleted_at')::timestamptz, now()), updated_at = now()
      where t.id = (item->>'id')::uuid and t.business_id = p_business_id
        and public.can_edit_register(v_org, t.category_id);
    end if;
  end loop;

  select last_value into v_ver from sync_seq;
  return v_ver;
end;
$$;

revoke all on function public._has_editor_grant(uuid) from public, anon;
revoke all on function public.register_level(uuid) from public, anon;
revoke all on function public.can_view_register(uuid, uuid) from public, anon;
revoke all on function public.can_edit_register(uuid, uuid) from public, anon;
revoke all on function public.register_access_replace(uuid, uuid, jsonb) from public, anon;
revoke all on function public.team_set_role(uuid, uuid, public.member_role) from public, anon;
revoke all on function public.sync_push(uuid, jsonb) from public, anon;
revoke all on function public.sync_pull(uuid, bigint) from public, anon;
grant execute on function public._has_editor_grant(uuid) to authenticated;
grant execute on function public.register_level(uuid) to authenticated;
grant execute on function public.can_view_register(uuid, uuid) to authenticated;
grant execute on function public.can_edit_register(uuid, uuid) to authenticated;
grant execute on function public.register_access_replace(uuid, uuid, jsonb) to authenticated;
grant execute on function public.team_set_role(uuid, uuid, public.member_role) to authenticated;
grant execute on function public.sync_push(uuid, jsonb) to authenticated;
grant execute on function public.sync_pull(uuid, bigint) to authenticated;
