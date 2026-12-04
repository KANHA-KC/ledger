// Keeps an unfinished new entry for this tab, so leaving the add screen to create a register
// (or change its fields) and coming back doesn't lose the amount and details already typed.

import type { Direction } from '../db/types'

const KEY = 'rb_add_draft'

export interface AddDraft {
  /** Shop the draft was typed in; a draft never carries over to another shop. */
  businessId?: string
  dir: Direction
  amount: string
  catId: string | null
  note: string
  partyId: string | null
  partyText?: string
  date: string
  extra: Record<string, string>
}

export function readAddDraft(dir: Direction, businessId: string): AddDraft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as AddDraft | null
    return d && d.dir === dir && d.businessId === businessId ? d : null
  } catch {
    return null
  }
}

export function writeAddDraft(d: AddDraft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(d))
  } catch {
    /* storage full or blocked: drafts are a convenience only */
  }
}

export function clearAddDraft() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

/** Called after a register is created from the add screen: pre-select it when the user returns. */
export function pickInAddDraft(catId: string, dir: Direction) {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as AddDraft | null
    if (d) writeAddDraft({ ...d, dir, catId })
  } catch {
    /* ignore */
  }
}
