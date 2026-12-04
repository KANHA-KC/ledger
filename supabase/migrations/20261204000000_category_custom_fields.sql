-- Custom entry fields per category.
--   categories.fields : the form fields a category asks for, e.g.
--     [{"id":"…","label":"Khasra no.","type":"text","required":true}]
--   txns.extra        : the values entered for those fields, keyed by field id.
-- Older app builds don't send these keys; sync_push then keeps what is stored.

alter table public.categories add column if not exists fields jsonb not null default '[]'::jsonb;
alter table public.txns add column if not exists extra jsonb not null default '{}'::jsonb;

create or replace function public.sync_push(
  p_business_id uuid,
  p_changes jsonb
) returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  item jsonb;
  v_ver bigint;
begin
  select org_id into v_org from public.businesses where id = p_business_id;
  if v_org is null or not public.is_member(v_org, 'editor') then
    raise exception 'Unauthorized to push to business %', p_business_id;
  end if;

  -- business (rename etc.) — admins only, silently ignored for editors
  if p_changes ? 'business' and jsonb_typeof(p_changes->'business') = 'object' and public.is_member(v_org, 'admin') then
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

  -- txns
  for item in select value from jsonb_array_elements(coalesce(p_changes->'txns', '[]'::jsonb)) loop
    if item ? 'date' and item ? 'amount' then
      insert into public.txns as t (
        id, business_id, org_id, date, amount, direction, category_id, account_id, to_account_id,
        party_id, on_credit, note, tags, photo_id, created_by, extra, created_at, deleted_at, updated_at
      ) values (
        (item->>'id')::uuid, p_business_id, v_org, (item->>'date')::date, (item->>'amount')::bigint,
        item->>'direction', (item->>'category_id')::uuid, (item->>'account_id')::uuid,
        (item->>'to_account_id')::uuid, (item->>'party_id')::uuid,
        coalesce((item->>'on_credit')::boolean, false), coalesce(item->>'note', ''),
        coalesce(array(select jsonb_array_elements_text(coalesce(item->'tags', '[]'::jsonb))), '{}'),
        (item->>'photo_id')::uuid, coalesce(item->>'created_by', ''),
        coalesce(item->'extra', '{}'::jsonb),
        coalesce((item->>'created_at')::timestamptz, now()),
        (item->>'deleted_at')::timestamptz, coalesce((item->>'updated_at')::timestamptz, now())
      ) on conflict (id) do update set
        date = excluded.date, amount = excluded.amount, direction = excluded.direction,
        category_id = excluded.category_id, account_id = excluded.account_id,
        to_account_id = excluded.to_account_id, party_id = excluded.party_id,
        on_credit = excluded.on_credit, note = excluded.note, tags = excluded.tags,
        photo_id = excluded.photo_id,
        extra = case when item ? 'extra' then excluded.extra else t.extra end,
        deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
      where t.business_id = excluded.business_id and t.updated_at <= excluded.updated_at;
    else
      -- tombstone from a hard delete on the device
      update public.txns set deleted_at = coalesce((item->>'deleted_at')::timestamptz, now()), updated_at = now()
      where id = (item->>'id')::uuid and business_id = p_business_id;
    end if;
  end loop;

  select last_value into v_ver from sync_seq;
  return v_ver;
end;
$$;

revoke all on function public.sync_push(uuid, jsonb) from public, anon;
grant execute on function public.sync_push(uuid, jsonb) to authenticated;
