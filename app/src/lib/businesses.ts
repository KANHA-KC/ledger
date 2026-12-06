// Several shops (businesses) on one account / device, and switching between them.
//
// The shop list merges what is on this phone (db.businesses — works offline) with what the
// signed-in account can open on the server (my_businesses()). Picking a cloud-only shop downloads
// it first. The active shop is the `activeBusiness` setting; AppShell listens for
// BUSINESS_CHANGED_EVENT and swaps the data without a page reload.
//
// Each new shop gets its own organization on the server (create_org), so every shop keeps its
// own owner and staff list. No extra SQL is needed for that.

import { db, getSetting, setSetting } from '../db/db'
import type { Business, BusinessType, Lang, MemberRole } from '../db/types'
import { createBusiness } from '../db/seed'
import { getCurrentCloudUser } from './auth'
import { clearAddDraft } from './addDraft'
import { deleteBusinessCloud, isCloudEnabled, myBusinessesCloud, type CloudBusinessRow } from './supabase'
import { fullSync, isSyncableBusiness, restoreFromCloud } from './sync'

export const BUSINESS_CHANGED_EVENT = 'registerbook_business_changed'
export const ROLE_CHANGED_EVENT = 'registerbook_user_updated'

export interface ShopOption {
  id: string
  name: string
  role: MemberRole
  /** Already on this device. */
  local: boolean
  /** Present when the signed-in account has this shop on the server. */
  cloud?: CloudBusinessRow
}

// ---------------------------------------------------------------------------
// Role per shop. One account can be owner of shop A and viewer of shop B, so the role is
// stored per business id. Shops that only exist on this device are the user's own (owner).
// ---------------------------------------------------------------------------

const roleKey = (businessId: string) => `rb_role_${businessId}`

export function getRole(businessId: string): MemberRole {
  try {
    const r = localStorage.getItem(roleKey(businessId)) as MemberRole | null
    if (r) return r
    // Older builds kept one global role; it applied to whichever shop was open.
    return (localStorage.getItem('hisaab_user_role') as MemberRole | null) || 'owner'
  } catch {
    return 'owner'
  }
}

export function setRole(businessId: string, role: MemberRole) {
  try {
    if (localStorage.getItem(roleKey(businessId)) === role) return
    localStorage.setItem(roleKey(businessId), role)
  } catch {
    return
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ROLE_CHANGED_EVENT))
}

/** owner and admin manage the shop; editor adds entries; viewer only reads. */
export const isManager = (role: MemberRole) => role === 'owner' || role === 'admin'

/** True when roles come from the server and must not be changed on the device. */
export const roleIsCloudManaged = (b: Business) => isCloudEnabled() && !!b.orgId

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

async function cloudShops(): Promise<CloudBusinessRow[]> {
  if (!isCloudEnabled() || typeof navigator === 'undefined' || !navigator.onLine) return []
  try {
    if (!(await getCurrentCloudUser())) return []
    return await myBusinessesCloud()
  } catch {
    return []
  }
}

/** Local shops plus the account's cloud shops, deduped by id. Also refreshes stored roles. */
export async function listShops(): Promise<ShopOption[]> {
  const [locals, remote] = await Promise.all([db.businesses.toArray(), cloudShops()])
  const byId = new Map<string, ShopOption>()
  for (const b of locals) {
    byId.set(b.id, { id: b.id, name: b.name, role: getRole(b.id), local: true })
  }
  for (const r of remote) {
    setRole(r.business_id, r.role)
    const have = byId.get(r.business_id)
    byId.set(r.business_id, { id: r.business_id, name: have?.name || r.name, role: r.role, local: !!have, cloud: r })
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// ---------------------------------------------------------------------------
// Switching
// ---------------------------------------------------------------------------

/** Make a shop the active one; downloads it first if it is only on the server. */
export async function switchBusiness(opt: ShopOption | Business): Promise<Business> {
  let b: Business | undefined
  if ('local' in opt) {
    b = opt.local ? await db.businesses.get(opt.id) : undefined
    if (!b && opt.cloud) b = await restoreFromCloud(opt.cloud)
    if (opt.cloud) setRole(opt.id, opt.cloud.role)
  } else {
    b = opt
  }
  if (!b) throw new Error('Shop not found on this device')
  await activateBusiness(b)
  return b
}

/** Persist + broadcast the active shop. Clears state that belonged to the previous shop. */
export async function activateBusiness(b: Business) {
  await setSetting('activeBusiness', b.id)
  clearAddDraft()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<Business>(BUSINESS_CHANGED_EVENT, { detail: b }))
  }
}

// ---------------------------------------------------------------------------
// Creating another shop while signed in
// ---------------------------------------------------------------------------

export async function createAnotherBusiness(opts: {
  name: string
  type: BusinessType
  language: Lang
  openingCash: number
  ownerPhone?: string
}): Promise<Business> {
  let ownerPhone = (opts.ownerPhone ?? '').replace(/\D/g, '').slice(-10)
  if (!ownerPhone) {
    const u = await getCurrentCloudUser().catch(() => null)
    ownerPhone = (u?.phone ?? '').replace(/\D/g, '').slice(-10)
  }
  const b = await createBusiness({ ...opts, ownerPhone })
  setRole(b.id, 'owner')
  // Created on the device first (works offline); registered as its own org on the server in the background.
  // fullSync only runs when signed in, and its ensureCloudOrg registers the shop first.
  if (isCloudEnabled() && isSyncableBusiness(b.id)) {
    fullSync(b.id).catch((e) => console.warn('[Shops] cloud registration will retry:', e))
  }
  await activateBusiness(b)
  return b
}

// ---------------------------------------------------------------------------
// Deleting a shop
// ---------------------------------------------------------------------------

/**
 * Permanently delete a business from Supabase (when synced) and local IndexedDB.
 * If the deleted business was active, switches to another remaining business or returns 'empty'.
 */
export async function deleteBusiness(b: Pick<Business, 'id' | 'name' | 'orgId'>): Promise<'kept' | 'switched' | 'empty'> {
  if (isCloudEnabled() && b.orgId) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connect to the internet to delete a cloud-synced business')
    }
    const cloudUser = await getCurrentCloudUser().catch(() => null)
    if (cloudUser) {
      await deleteBusinessCloud(b.id)
    }
  }

  const activeId = await getSetting<string>('activeBusiness', '')

  await db.transaction(
    'rw',
    [db.businesses, db.accounts, db.categories, db.parties, db.txns, db.lines, db.photos, db.outbox],
    async () => {
      await db.accounts.where('businessId').equals(b.id).delete()
      await db.categories.where('businessId').equals(b.id).delete()
      await db.parties.where('businessId').equals(b.id).delete()
      await db.txns.where('businessId').equals(b.id).delete()
      await db.lines.where('businessId').equals(b.id).delete()
      await db.photos.where('businessId').equals(b.id).delete()
      await db.outbox.where('businessId').equals(b.id).delete()
      await db.businesses.delete(b.id)
    }
  )

  try {
    localStorage.removeItem(roleKey(b.id))
    localStorage.removeItem(`rb_recent_regs_${b.id}`)
  } catch {
    /* ignore */
  }

  if (activeId !== b.id) {
    return 'kept'
  }

  clearAddDraft()

  const remaining = await listShops()
  if (remaining.length > 0) {
    await switchBusiness(remaining[0])
    return 'switched'
  }

  await setSetting('activeBusiness', '')
  return 'empty'
}
