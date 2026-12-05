'use client'

import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Trash2, X } from 'lucide-react'
import { db, uuid } from '../db/db'
import { markDirty } from '../lib/sync'
import type { Party } from '../db/types'
import { useData, useToast } from '../store'
import { hasDevanagari, matches, toDevanagari, toRoman } from '../lib/translit'
import { Money, cx } from './ui'
import { TranslitInput } from './TranslitInput'

/** Create a local party row and enqueue it in the outbox for Supabase backend sync. */
export async function createParty(
  businessId: string,
  name: string,
  phone: string,
  type: Party['type'],
  orgId?: string
) {
  const now = new Date().toISOString()
  const trimmed = name.trim()
  const p: Party = {
    id: uuid(),
    businessId,
    orgId,
    name: trimmed,
    nameAlt: hasDevanagari(trimmed) ? toRoman(trimmed) : toDevanagari(trimmed),
    phone: phone.replace(/\D/g, '').slice(-10),
    type,
    createdAt: now,
    updatedAt: now,
  }
  await db.parties.add(p)
  await markDirty('parties', businessId, p.id)
  return p
}

function samePartyName(p: Party, normLower: string): boolean {
  return (
    p.name.trim().toLowerCase() === normLower ||
    (!!p.nameAlt && p.nameAlt.trim().toLowerCase() === normLower)
  )
}

/**
 * Resolve an entered person name to an existing active party ID (avoiding duplicates),
 * or create a new party locally and queue it for backend sync.
 */
export async function resolveOrCreateParty(
  businessId: string,
  rawText: string,
  selectedId: string | null,
  orgId?: string
): Promise<string | null> {
  const trimmed = rawText.trim()
  if (!trimmed) return null

  const norm = trimmed.toLowerCase()
  if (selectedId) {
    const picked = await db.parties.get(selectedId)
    if (picked && !picked.deletedAt && samePartyName(picked, norm)) {
      return picked.id
    }
  }

  const all = await db.parties.where('businessId').equals(businessId).toArray()
  const existing = all.find((p) => !p.deletedAt && samePartyName(p, norm))
  if (existing) return existing.id

  const created = await createParty(businessId, trimmed, '', 'customer', orgId)
  return created.id
}

function partyMatches(p: Party, rawQuery: string): boolean {
  const q = rawQuery.trim()
  if (!q) return true
  const hay = `${p.name} ${p.nameAlt ?? ''} ${p.phone ?? ''}`
  const words = q.split(/\s+/).filter(Boolean)
  return words.every((w) => matches(hay, w))
}

function rankPartyMatch(p: Party, qLower: string, balance: number): number {
  if (!qLower) return balance !== 0 ? 0 : 1
  const nameLower = p.name.trim().toLowerCase()
  const altLower = (p.nameAlt ?? '').trim().toLowerCase()
  if (nameLower === qLower || altLower === qLower) return 0
  if (nameLower.startsWith(qLower) || altLower.startsWith(qLower)) return 1
  if (nameLower.split(/\s+/).some((w) => w.startsWith(qLower))) return 2
  return 3
}

/** Simple person text input with word-matched autocomplete suggestions from saved/synced parties. */
export function PartyPicker({
  value,
  text,
  onChange,
}: {
  value: string | null
  text: string
  onChange: (partyId: string | null, text: string) => void
}) {
  const { t, i18n } = useTranslation()
  const hi = i18n.language === 'hi'
  const { parties, balances } = useData()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const deleteSavedParty = async (p: Party, displayName: string) => {
    const now = new Date().toISOString()
    await db.parties.update(p.id, { deletedAt: now, updatedAt: now })
    await markDirty('parties', p.businessId, p.id)
    if (value === p.id) onChange(null, '')
    toast({
      text: hi ? `${displayName} हटाया गया` : `Removed ${displayName}`,
      tone: 'info',
      undo: async () => {
        await db.parties.update(p.id, { deletedAt: null, updatedAt: new Date().toISOString() })
        await markDirty('parties', p.businessId, p.id)
      },
    })
  }

  const activeParties = useMemo(() => parties.filter((p) => !p.deletedAt), [parties])

  const suggestions = useMemo(() => {
    const q = text.trim()
    const qLower = q.toLowerCase()
    const matched = q ? activeParties.filter((p) => partyMatches(p, q)) : activeParties
    return matched
      .sort((a, b) => {
        const balA = balances.byParty.get(a.id) ?? 0
        const balB = balances.byParty.get(b.id) ?? 0
        const rankDiff = rankPartyMatch(a, qLower, balA) - rankPartyMatch(b, qLower, balB)
        if (rankDiff !== 0) return rankDiff
        const absDiff = Math.abs(balB) - Math.abs(balA)
        if (absDiff !== 0) return absDiff
        return a.name.localeCompare(b.name)
      })
      .slice(0, 8)
  }, [activeParties, balances.byParty, text])

  const handleTextChange = (nextText: string) => {
    const norm = nextText.trim().toLowerCase()
    const exact = norm ? activeParties.find((p) => samePartyName(p, norm)) : undefined
    onChange(exact?.id ?? null, nextText)
    setOpen(true)
  }

  const dropdown =
    open && suggestions.length > 0 ? (
      <div
        role="listbox"
        aria-label={t('party.pick') || 'Suggestions'}
        className="max-h-56 w-full overflow-y-auto rounded-xl border border-black/[0.08] bg-white/95 p-1.5 shadow-2xl backdrop-blur-xl dark:border-white/[0.1] dark:bg-[#1C1C1E]/95"
      >
        <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#8E8E93] dark:text-[#A1A1A6]">
          {text.trim()
            ? t('party.matching') || 'Matching people'
            : t('party.existing') || 'Saved people'}
        </div>
        {suggestions.map((p) => {
          const isSelected = value === p.id
          const bal = balances.byParty.get(p.id) ?? 0
          const displayName = hi
            ? hasDevanagari(p.name)
              ? p.name
              : p.nameAlt && hasDevanagari(p.nameAlt)
              ? p.nameAlt
              : p.name
            : !hasDevanagari(p.name)
            ? p.name
            : p.nameAlt && !hasDevanagari(p.nameAlt)
            ? p.nameAlt
            : p.name
          const sub = p.phone ? `+91 ${p.phone}` : ''
          return (
            <div
              key={p.id}
              role="option"
              aria-selected={isSelected}
              className={cx(
                'flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors',
                isSelected
                  ? 'bg-[#007AFF]/10 font-semibold text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]'
                  : 'text-neutral-900 hover:bg-neutral-100 dark:text-white dark:hover:bg-[#2C2C2E]'
              )}
            >
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(p.id, displayName)
                  setOpen(false)
                }}
                className="apple-press flex min-w-0 flex-1 items-center justify-between gap-2.5 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{displayName}</div>
                  {sub && (
                    <div className="truncate text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">{sub}</div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {bal !== 0 && (
                    <Money
                      paise={Math.abs(bal)}
                      tone={bal > 0 ? 'in' : 'out'}
                      size="sm"
                      className="text-xs font-semibold"
                    />
                  )}
                  {isSelected && <Check className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />}
                </div>
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  void deleteSavedParty(p, displayName)
                }}
                aria-label={hi ? `${displayName} हटाएँ` : `Delete ${displayName}`}
                title={hi ? 'हटाएँ' : 'Delete'}
                className="apple-press flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-neutral-400 hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] dark:hover:bg-[#FF453A]/15 dark:hover:text-[#FF453A]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )
        })}
      </div>
    ) : null

  return (
    <TranslitInput
      inputRef={inputRef}
      value={text}
      onChange={handleTextChange}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onEscape={() => setOpen(false)}
      placeholder={t('party.namePh') || 'e.g. Ramesh Gupta'}
      ariaLabel={t('add.party') || 'Person'}
      dropdown={dropdown}
      trailingInside={
        text ? (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange(null, '')
              setOpen(true)
              inputRef.current?.focus()
            }}
            aria-label={t('act.clear') || 'Clear'}
            className="apple-press absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-200/70 hover:text-neutral-700 dark:hover:bg-[#3A3A3C] dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null
      }
    />
  )
}
