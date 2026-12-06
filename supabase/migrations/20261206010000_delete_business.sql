-- ============================================================================
-- Allow an organization admin/owner to permanently delete a business
-- (and its parent organization if no other businesses remain in it).
-- ============================================================================

create or replace function public.delete_business(p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid;
begin
  select org_id into v_org from public.businesses where id = p_business_id;
  if v_org is null then
    return;
  end if;

  if not public.is_member(v_org, 'admin') then
    raise exception 'Only admins can delete a business';
  end if;

  -- Cascades to accounts, categories, parties, txns, ledger_lines, photos, register_access.
  delete from public.businesses where id = p_business_id;

  -- Clean up the parent organization if this was its only business.
  if not exists (select 1 from public.businesses where org_id = v_org) then
    delete from public.organizations where id = v_org;
  end if;
end;
$$;

revoke all on function public.delete_business(uuid) from public, anon;
grant execute on function public.delete_business(uuid) to authenticated;
