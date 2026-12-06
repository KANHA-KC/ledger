-- ============================================================================
-- Put the per-register permission checks back into sync_push, and stop a wrong phone clock
-- from locking rows.
--
-- What happened: 20261205010000_streamline_txns_schema.sql was run again on production after
-- 20261206000000_register_access.sql. That replaced sync_push with the older version, so any
-- member could add, change or delete entries in registers they may only view (or cannot see),
-- and rename or create registers. This restores the checked version (same as in
-- 20261206000000_register_access.sql).
--
-- Deadlocks: two phones uploading the same rows in a different order could block each other
-- and fail. Rows are now always written in id order, so uploads queue instead.
--
-- Clock skew: devices send their own updated_at and the newest wins. A phone whose clock is
-- a year ahead would win every edit for a year. Times more than 5 minutes ahead of the
-- server are now cut back to the server time.
--
-- Safe to run more than once.
-- ============================================================================

-- Device time, but never more than 5 minutes in the future.
create or replace function public._sync_ts(p text)
returns timestamptz language sql stable set search_path = public as $$
  select least(coalesce(p::timestamptz, now()), now() + interval '5 minutes')
$$;
revoke all on function public._sync_ts(text) from public, anon;
grant execute on function public._sync_ts(text) to authenticated;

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
      updated_at = public._sync_ts(item->>'updated_at')
    where id = p_business_id;
  end if;

  -- accounts
  for item in select value from jsonb_array_elements(coalesce(p_changes->'accounts', '[]'::jsonb)) order by value->>'id' loop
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
        public._sync_ts(item->>'updated_at')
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

  -- categories
  for item in
    select value from jsonb_array_elements(coalesce(p_changes->'categories', '[]'::jsonb))
    order by value->>'id'
  loop
    if not v_admin then
      -- Editor of this register: only its fields.
      if item ? 'fields' and public.register_level((item->>'id')::uuid) = 'editor' then
        update public.categories c set
          fields = item->'fields',
          updated_at = public._sync_ts(item->>'updated_at')
        where c.id = (item->>'id')::uuid and c.business_id = p_business_id
          and c.updated_at <= public._sync_ts(item->>'updated_at');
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
        public._sync_ts(item->>'updated_at')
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
  for item in select value from jsonb_array_elements(coalesce(p_changes->'parties', '[]'::jsonb)) order by value->>'id' loop
    if item ? 'name' then
      insert into public.parties as p (
        id, business_id, org_id, name, name_alt, phone, type, created_at, deleted_at, updated_at
      ) values (
        (item->>'id')::uuid, p_business_id, v_org, item->>'name', coalesce(item->>'name_alt', ''),
        item->>'phone', coalesce(nullif(item->>'type', ''), 'customer'),
        coalesce((item->>'created_at')::timestamptz, now()),
        (item->>'deleted_at')::timestamptz, public._sync_ts(item->>'updated_at')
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
  for item in select value from jsonb_array_elements(coalesce(p_changes->'txns', '[]'::jsonb)) order by value->>'id' loop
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
        (item->>'deleted_at')::timestamptz, public._sync_ts(item->>'updated_at')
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

revoke all on function public.sync_push(uuid, jsonb) from public, anon;
grant execute on function public.sync_push(uuid, jsonb) to authenticated;

-- ============================================================================
-- sync_pull in pages.
--
-- A new phone used to download the whole shop in one answer (about 25 MB for 50,000 entries).
-- On a weak signal that never finishes inside the app's 45 second limit, so the phone could
-- never restore. With p_limit the answer stops after about that many rows (always at a whole
-- server_version), says has_more, and the app asks again from the returned server_version.
-- Older app versions do not send p_limit and still get everything at once.
-- ============================================================================
drop function if exists public.sync_pull(uuid, bigint);

create or replace function public.sync_pull(
  p_business_id uuid,
  p_since bigint default 0,
  p_limit int default null
) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid;
  v_ver bigint;
  v_upto bigint;
  v_more boolean := false;
begin
  select org_id into v_org from public.businesses where id = p_business_id;
  if v_org is null or not public.is_member(v_org, 'viewer') then
    raise exception 'Unauthorized to read business %', p_business_id;
  end if;

  select last_value into v_ver from sync_seq;
  v_upto := v_ver;

  if p_limit is not null and p_limit > 0 then
    -- The p_limit-th changed row across all tables decides where this page ends.
    select v into v_upto from (
      select server_version v from public.accounts   where business_id = p_business_id and server_version > p_since
      union all
      select server_version from public.categories   where business_id = p_business_id and server_version > p_since
      union all
      select server_version from public.parties      where business_id = p_business_id and server_version > p_since
      union all
      select server_version from public.txns         where business_id = p_business_id and server_version > p_since
      order by 1
      offset p_limit - 1 limit 1
    ) x;
    if v_upto is null then
      v_upto := v_ver;
    else
      v_more := v_upto < v_ver;
    end if;
  end if;

  return jsonb_build_object(
    'business', (select row_to_json(b) from public.businesses b where b.id = p_business_id),
    'accounts', coalesce((select jsonb_agg(row_to_json(a)) from public.accounts a
                          where a.business_id = p_business_id and a.server_version > p_since
                            and a.server_version <= v_upto), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(row_to_json(c)) from public.categories c
                            where c.business_id = p_business_id and c.server_version > p_since
                              and c.server_version <= v_upto
                              and public.can_view_register(v_org, c.id)), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(row_to_json(p)) from public.parties p
                         where p.business_id = p_business_id and p.server_version > p_since
                           and p.server_version <= v_upto), '[]'::jsonb),
    'txns', coalesce((select jsonb_agg(row_to_json(t)) from public.txns t
                      where t.business_id = p_business_id and t.server_version > p_since
                        and t.server_version <= v_upto
                        and public.can_view_register(v_org, t.category_id)), '[]'::jsonb),
    'server_version', v_upto,
    'has_more', v_more
  );
end;
$$;

revoke all on function public.sync_pull(uuid, bigint, int) from public, anon;
grant execute on function public.sync_pull(uuid, bigint, int) to authenticated;
