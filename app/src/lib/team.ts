// The shop's team: from the server when the shop is on the cloud (cached for offline use),
// otherwise a list kept on this device.

import { getSetting, setSetting, uuid } from '../db/db'
import type { Business, MemberRole, OrgMember } from '../db/types'
import { forgetMemberGrants, membersKey, saveMemberGrants, type MemberGrants } from './access'
import { isManager, roleIsCloudManaged, setRole } from './businesses'
import { readStoredUserName, writeLocalProfile } from './avatar'
import { normalizePhone } from './auth'
import { fetchOrgMembers, inviteMemberCloud, removeMemberCloud, renameMemberCloud, setMemberRoleCloud } from './supabase'

/** The two roles people pick from. Members get Editor / Viewer per register. */
export type TeamRole = 'admin' | 'member'
export const teamRole = (r: MemberRole): TeamRole => (isManager(r) ? 'admin' : 'member')
/** Members are stored as 'editor' on the server so they can sync the registers they edit. */
export const toMemberRole = (r: TeamRole): MemberRole => (r === 'admin' ? 'admin' : 'editor')

export const getCachedMembers = (b: Business) => getSetting<OrgMember[]>(membersKey(b), [])

function ownerOnly(b: Business): OrgMember[] {
  return [{
    id: 'member-owner',
    name: readStoredUserName(),
    phone: b.ownerPhone ? `+91 ${b.ownerPhone}` : undefined,
    role: 'owner',
    addedAt: b.createdAt,
    isCurrentUser: true,
  }]
}

/** Team list. Cloud shops: fresh from the server when online, else the last copy. */
export async function loadMembers(b: Business): Promise<OrgMember[]> {
  if (roleIsCloudManaged(b) && b.orgId && typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const cloud = await fetchOrgMembers(b.orgId)
      if (cloud && cloud.members.length) {
        const list: OrgMember[] = cloud.members.map((m) => ({
          id: m.userId,
          name: m.name,
          phone: m.phone,
          avatarUrl: m.avatarUrl,
          role: m.role,
          addedAt: new Date().toISOString(),
          isCurrentUser: m.isCurrentUser,
        }))
        const me = list.find((m) => m.isCurrentUser)
        if (me) {
          setRole(b.id, me.role)
          writeLocalProfile({ name: me.name, avatarUrl: me.avatarUrl || undefined })
        }
        await setSetting(membersKey(b), list)
        return list
      }
    } catch (e) {
      console.warn('[team] using the saved team list:', e)
    }
  }
  const saved = await getCachedMembers(b)
  return saved.length ? saved : ownerOnly(b)
}

export async function saveLocalMembers(b: Business, list: OrgMember[]) {
  await setSetting(membersKey(b), list)
}

/** Add a person. On the cloud their mobile number is their login (new people get the starting password). */
export async function addMember(b: Business, o: {
  name: string
  mobile10: string
  password?: string
  role: TeamRole
  grants: MemberGrants
}): Promise<{ member: OrgMember; created?: boolean }> {
  const role = toMemberRole(o.role)
  const mobile = o.mobile10.length === 10 ? normalizePhone(o.mobile10) : ''
  let id = uuid()
  let created: boolean | undefined
  if (roleIsCloudManaged(b) && b.orgId) {
    if (!mobile) throw new Error('Enter their 10-digit mobile number (it is their login)')
    const r = await inviteMemberCloud(b.orgId, mobile, role, o.password, o.name)
    if (r.user_id) id = r.user_id
    created = r.created
  }
  const member: OrgMember = {
    id,
    name: o.name,
    phone: mobile ? mobile.replace(/^\+91/, '+91 ') : undefined,
    role,
    addedAt: new Date().toISOString(),
  }
  const list = (await getCachedMembers(b)).filter((m) => m.id !== id)
  await saveLocalMembers(b, [...(list.length ? list : ownerOnly(b)), member])
  if (o.role === 'member') await saveMemberGrants(b, id, o.grants)
  return { member, created }
}

export async function changeMemberRole(b: Business, m: OrgMember, role: TeamRole) {
  const next = toMemberRole(role)
  if (roleIsCloudManaged(b) && b.orgId) await setMemberRoleCloud(b.orgId, m.id, next)
  const list = await getCachedMembers(b)
  await saveLocalMembers(b, list.map((x) => (x.id === m.id ? { ...x, role: next } : x)))
  if (role === 'admin') await forgetMemberGrants(b, m.id)
  else await saveMemberGrants(b, m.id, {}) // starts with no registers; the admin picks them next
  if (m.isCurrentUser && !roleIsCloudManaged(b)) setRole(b.id, next)
}

export async function renameMember(b: Business, m: OrgMember, name: string) {
  const clean = name.trim()
  if (!clean) throw new Error('Name cannot be empty')
  if (roleIsCloudManaged(b) && b.orgId) await renameMemberCloud(b.orgId, m.id, clean)
  const list = await getCachedMembers(b)
  await saveLocalMembers(b, list.map((x) => (x.id === m.id ? { ...x, name: clean } : x)))
  if (m.isCurrentUser) writeLocalProfile({ name: clean })
}

export async function removeMember(b: Business, m: OrgMember) {
  if (roleIsCloudManaged(b) && b.orgId) await removeMemberCloud(b.orgId, m.id)
  const list = await getCachedMembers(b)
  await saveLocalMembers(b, list.filter((x) => x.id !== m.id))
  await forgetMemberGrants(b, m.id)
}

/** Device-only shops: use the app as another person (to try what they will see). */
export async function actAsMember(b: Business, m: OrgMember) {
  const list = await loadMembers(b)
  await saveLocalMembers(b, list.map((x) => ({ ...x, isCurrentUser: x.id === m.id })))
  localStorage.setItem('hisaab_user_name', m.name)
  setRole(b.id, m.role)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('registerbook_access_changed'))
}
