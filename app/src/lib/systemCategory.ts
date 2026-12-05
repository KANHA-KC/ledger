import type { Category } from '../db/types'

/** Kept as categories (udhaar entries, owner's capital) but not listed in the menu. */
export const HIDDEN_IN_MENU = new Set(['udhaar_mila', 'udhaar_liya', 'udhaar_diya', 'udhaar_chukaya', 'malik'])

/** Udhaar and owner-capital categories: still used by the app, but not listed in menus or on the Categories page. */
export function isSystemCategory(c: Category): boolean {
  if (c.key && (HIDDEN_IN_MENU.has(c.key) || c.key.toLowerCase().startsWith('udhaar'))) return true
  if (c.special?.startsWith('udhaar')) return true
  return false
}
