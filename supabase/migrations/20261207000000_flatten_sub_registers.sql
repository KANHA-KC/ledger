-- ============================================================================
-- No more sub-registers: every register stands on its own.
--
-- Existing sub-registers become normal registers. Each keeps its entries, takes over its
-- parent's entry-form fields (it used to inherit them) and its parent's per-member access.
-- A trigger keeps parent_id empty from now on, so older app versions cannot nest again.
-- Safe to run more than once.
-- ============================================================================

-- 1. Members who could open the parent can open the former sub-register the same way.
insert into public.register_access (org_id, business_id, category_id, user_id, access)
select ra.org_id, ra.business_id, c.id, ra.user_id, ra.access
  from public.categories c
  join public.register_access ra on ra.category_id = c.parent_id
 where c.parent_id is not null
on conflict (category_id, user_id) do nothing;

-- 2. Parent's fields first, then the sub-register's own; detach. updated_at moves forward so
--    every device takes the change on its next sync.
update public.categories c set
  fields = coalesce(p.fields, '[]'::jsonb) || coalesce(c.fields, '[]'::jsonb),
  parent_id = null,
  updated_at = greatest(now(), c.updated_at + interval '1 millisecond')
  from public.categories p
 where p.id = c.parent_id;

-- Any left with a missing parent.
update public.categories set parent_id = null, updated_at = greatest(now(), updated_at + interval '1 millisecond')
 where parent_id is not null;

-- 3. Keep it flat.
create or replace function public.fn_categories_no_parent()
returns trigger language plpgsql as $$
begin
  new.parent_id := null;
  return new;
end;
$$;

drop trigger if exists trg_categories_no_parent on public.categories;
create trigger trg_categories_no_parent before insert or update on public.categories
  for each row execute function public.fn_categories_no_parent();
