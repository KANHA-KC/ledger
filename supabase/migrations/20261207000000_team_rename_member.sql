-- Admin (or self): rename a team member's display name in public.profiles.
create or replace function public.team_rename_member(p_org uuid, p_user uuid, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_my_role public.member_role;
  v_clean text := trim(coalesce(p_name, ''));
begin
  if v_clean = '' then
    raise exception 'Name cannot be empty';
  end if;

  if auth.uid() <> p_user then
    select role into v_my_role from public.memberships where org_id = p_org and user_id = auth.uid();
    if v_my_role is null or v_my_role not in ('owner', 'admin') then
      raise exception 'Only an admin can rename team members';
    end if;
    if not exists (select 1 from public.memberships where org_id = p_org and user_id = p_user) then
      raise exception 'Not a member of this shop';
    end if;
  end if;

  update public.profiles set name = v_clean where id = p_user;
end;
$$;

revoke all on function public.team_rename_member(uuid, uuid, text) from public, anon;
grant execute on function public.team_rename_member(uuid, uuid, text) to authenticated;
