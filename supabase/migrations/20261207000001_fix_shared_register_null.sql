-- Fix NULL propagation in _is_shared_register when p_key is NULL (custom registers).
-- In SQL, `NULL = 'malik'` evaluates to NULL, causing `NOT _is_shared_register(NULL, NULL)`
-- in register_access_replace and sync_pull to evaluate to NULL (falsy) and silently drop custom registers.
create or replace function public._is_shared_register(p_special text, p_key text)
returns boolean language sql immutable as $$
  select p_special is not null or coalesce(p_key, '') = 'malik' or lower(coalesce(p_key, '')) like 'udhaar%';
$$;
