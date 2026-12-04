'use client'

// Log out of this device: upload anything not yet synced, sign out of the cloud account, and remove
// this account's shops from the device so the next person who signs in sees only their own data.
// The shops stay safe in the cloud and come back when the owner signs in again.

import { db } from '../db/db'
import { fullSync } from './sync'
import { signOut } from './auth'
import { isCloudEnabled } from './supabase'

/** Display preferences that belong to the device, not the account. */
const KEEP_SETTINGS = new Set(['numerals', 'highContrast'])

/** Changes saved on this device that have not reached the cloud yet. */
export async function unsyncedCount(): Promise<number> {
  return db.outbox.count()
}

/**
 * Returns { ok: false, pending } when some changes could not be uploaded (e.g. offline), unless
 * force is true — then they are discarded. On success the page reloads to the sign-in screen.
 */
export async function logOut(opts: { force?: boolean } = {}): Promise<{ ok: boolean; pending?: number }> {
  if (isCloudEnabled()) {
    await fullSync().catch(() => {})
    const pending = await unsyncedCount()
    if (pending > 0 && !opts.force) return { ok: false, pending }
  }

  await signOut().catch(() => {})

  const tables = [db.businesses, db.accounts, db.categories, db.parties, db.txns, db.lines, db.photos, db.outbox]
  await db.transaction('rw', [...tables, db.settings], async () => {
    for (const t of tables) await t.clear()
    const settings = await db.settings.toArray()
    await db.settings.bulkDelete(settings.map((s) => s.key).filter((k) => !KEEP_SETTINGS.has(k)))
  })
  try {
    localStorage.removeItem('hisaab_user_name')
    localStorage.removeItem('hisaab_user_avatar')
    localStorage.removeItem('hisaab_user_role')
    // per-shop roles (rb_role_<businessId>)
    for (const k of Object.keys(localStorage)) if (k.startsWith('rb_role_')) localStorage.removeItem(k)
  } catch {
    /* ignore */
  }

  window.location.href = '/'
  return { ok: true }
}
