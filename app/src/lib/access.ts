// Who can open which register.
//
// A shop has two roles: Admin (owner / admin: everything) and Member (editor / viewer in the
// database). A Member only sees the registers an admin shared with them, each as
//   Editor: add and change entries, and change the register's fields
//   Viewer: read only
// Access is set on top-level registers; sub-registers follow their parent. Udhaar and owner
// capital registers are shared with every member (editable if they are Editor somewhere).
//
// The grants are cached in the `register_access_<businessId>` setting so this works offline.
// On the cloud the server enforces the same rules (supabase/migrations/*_register_access.sql).

import { getSetting, setSetting } from '../db/db'
import type { Business, Category, MemberRole, OrgMember } from '../db/types'
import { isSystemCategory } from './systemCategory'
import { getRole, isManager, roleIsCloudManaged } from './businesses'
import { fetchRegisterAccessCloud, replaceRegisterAccessCloud, supabase } from './supabase'

export type RegisterAccess = 'editor' | 'viewer'
/** root register id → access */
export type MemberGrants = Record<string, RegisterAccess>
/** member id (cloud user id, or local member id) → their grants */
export type AllGrants = Record<string, MemberGrants>
export type AccessLevel = 'admin' | RegisterAccess | null

export const ACCESS_CHANGED_EVENT = 'registerbook_access_changed'

const grantsKey = (businessId: string) => `register_access_${businessId}`
/** Offline team list (one per org once the shop is on the cloud). */
export const membersKey = (b: Business) => `org_members_${b.orgId ?? b.id}`

/** Registers that are granted one by one: top-level, not udhaar / owner capital. */
export const isGrantableRegister = (c: Category) => !c.parentId && !c.deletedAt && !isSystemCategory(c)

export const getAllGrants = (businessId: string) => getSetting<AllGrants>(grantsKey(businessId), {})

function broadcast() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ACCESS_CHANGED_EVENT))
}

/** Id of the person using the app in this shop: the cloud user, or the local "active" member. */
export async function currentMemberId(b: Business): Promise<string | null> {
  if (roleIsCloudManaged(b) && supabase) {
    const { data } = await supabase.auth.getSession()
    return data.session?.user.id ?? null
  }
  const members = await getSetting<OrgMember[]>(membersKey(b), [])
  return members.find((m) => m.isCurrentUser)?.id ?? null
}

/** Download the shop's grants (admins: everyone's, members: their own). Offline: keeps the cache. */
export async function refreshGrants(b: Business): Promise<AllGrants> {
  const cached = await getAllGrants(b.id)
  if (!roleIsCloudManaged(b) || typeof navigator === 'undefined' || !navigator.onLine) return cached
  const me = await currentMemberId(b)
  if (!me) return cached
  let rows
  try {
    rows = await fetchRegisterAccessCloud(b.id)
  } catch (e) {
    console.warn('[access] could not refresh register access:', e)
    return cached
  }
  const next: AllGrants = { [me]: {} }
  for (const r of rows) (next[r.user_id] ??= {})[r.category_id] = r.access
  const changedForMe = JSON.stringify(sortObj(cached[me])) !== JSON.stringify(sortObj(next[me]))
  if (JSON.stringify(sortAll(cached)) !== JSON.stringify(sortAll(next))) {
    await setSetting(grantsKey(b.id), next)
    broadcast()
  }
  if (changedForMe && !isManager(getRole(b.id))) {
    // Newly shared registers were never sent to this device: pull the shop again from the start.
    await setSetting(`sync_cursor_${b.id}`, 0)
    import('./sync').then(({ fullSync }) => fullSync(b.id)).catch(() => {})
  }
  return next
}

/** Admin: set everything one member can open. Saved on the server first when the shop is on the cloud. */
export async function saveMemberGrants(b: Business, memberId: string, grants: MemberGrants) {
  if (roleIsCloudManaged(b)) await replaceRegisterAccessCloud(b.id, memberId, grants)
  const all = await getAllGrants(b.id)
  await setSetting(grantsKey(b.id), { ...all, [memberId]: grants })
  broadcast()
}

export async function forgetMemberGrants(b: Business, memberId: string) {
  const all = await getAllGrants(b.id)
  if (!(memberId in all)) return
  delete all[memberId]
  await setSetting(grantsKey(b.id), all)
  broadcast()
}

// ---------------------------------------------------------------------------
// Checks used by the screens (built once per data change in DataProvider)
// ---------------------------------------------------------------------------

export interface Access {
  role: MemberRole
  /** Admin: everything, including creating / renaming / deleting registers and the team. */
  isAdmin: boolean
  level: (categoryId: string | null | undefined) => AccessLevel
  canView: (categoryId: string | null | undefined) => boolean
  /** Add / change / delete entries in this register. */
  canEdit: (categoryId: string | null | undefined) => boolean
  /** Change the register's own fields (Admin, or Editor of that register). */
  canEditFields: (categoryId: string | null | undefined) => boolean
  /** Can add entries somewhere (shows the add buttons). */
  canWriteAny: boolean
}

export function buildAccess(role: MemberRole, mine: MemberGrants | undefined, cats: Map<string, Category>): Access {
  const isAdmin = isManager(role)
  // No grants saved for this person yet (older data, offline before the first download):
  // keep what their role allowed before, on every register.
  const legacy: RegisterAccess = role === 'viewer' ? 'viewer' : 'editor'
  const grants = mine
  const canWriteAny = isAdmin || (grants ? Object.values(grants).includes('editor') : legacy === 'editor')

  const level = (id: string | null | undefined): AccessLevel => {
    if (isAdmin) return 'admin'
    if (!id) return canWriteAny ? 'editor' : 'viewer'
    const c = cats.get(id)
    if (!c) return null
    const root = (c.parentId && cats.get(c.parentId)) || c
    if (isSystemCategory(root)) return canWriteAny ? 'editor' : 'viewer'
    if (!grants) return legacy
    return grants[root.id] ?? null
  }
  const canEdit = (id: string | null | undefined) => {
    const l = level(id)
    return l === 'admin' || l === 'editor'
  }
  return {
    role,
    isAdmin,
    level,
    canView: (id) => level(id) !== null,
    canEdit,
    canEditFields: canEdit,
    canWriteAny,
  }
}

function sortObj(o: Record<string, string> | undefined) {
  return Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => a.localeCompare(b)))
}
function sortAll(o: AllGrants) {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortObj(v)]))
}
