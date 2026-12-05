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

const EDIT_TOKEN_KEY = 'rb_edit_tokens'
const MAX_EDIT_TOKENS = 24
const memoryTokens = new Map<string, string>()

function randomToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const buf = new Uint8Array(8)
    crypto.getRandomValues(buf)
    return Array.from(buf, (b) => alphabet[b % alphabet.length]).join('')
  }
  return Math.random().toString(36).slice(2, 10)
}

function readTokenMap(): Record<string, string> {
  try {
    return JSON.parse(sessionStorage.getItem(EDIT_TOKEN_KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/**
 * Create (or reuse) a short session-scoped opaque token for an internal record ID
 * so raw database UUIDs never appear in URLs or browser history.
 */
export function createEditToken(kind: 'txn' | 'cat', id: string): string {
  const key = `${kind}:${id}`
  const existingMem = memoryTokens.get(key)
  if (existingMem) return existingMem

  const map = readTokenMap()
  for (const [tok, val] of Object.entries(map)) {
    if (val === key) {
      memoryTokens.set(key, tok)
      return tok
    }
  }

  const token = randomToken()
  memoryTokens.set(key, token)
  const entries = Object.entries(map).slice(-(MAX_EDIT_TOKENS - 1))
  entries.push([token, key])
  try {
    sessionStorage.setItem(EDIT_TOKEN_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    /* fallback to in-memory map if sessionStorage is unavailable */
  }
  return token
}

export function resolveEditToken(kind: 'txn' | 'cat', token: string | null): string | null {
  if (!token) return null
  const prefix = `${kind}:`
  for (const [k, tok] of memoryTokens.entries()) {
    if (tok === token && k.startsWith(prefix)) return k.slice(prefix.length)
  }
  const val = readTokenMap()[token]
  if (val && val.startsWith(prefix)) return val.slice(prefix.length)
  return null
}

export const editTxnHref = (txn: { id: string; direction: Direction }): string =>
  `/add/${txn.direction}?e=${createEditToken('txn', txn.id)}`

export const editCatHref = (catId: string, from?: string): string =>
  `/categories?e=${createEditToken('cat', catId)}${from ? `&from=${from}` : ''}`
