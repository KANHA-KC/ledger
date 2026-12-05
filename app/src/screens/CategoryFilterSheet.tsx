'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, Search, X } from 'lucide-react'
import type { CustomField, Party, Txn } from '../db/types'
import { formatDate, money, periodRange, rupeesToPaise } from '../lib/format'
import { matches } from '../lib/translit'
import { AppleDatePicker } from '../components/apple/AppleDatePicker'
import { Btn, Chip, Field, Sheet, inputCls } from '../components/ui'

export type ColumnFilter =
  | { kind: 'range'; min?: number; max?: number }
  | { kind: 'date'; from?: string; to?: string }
  | { kind: 'text'; query?: string; values?: string[] }

export interface RegisterFilter {
  from?: string
  to?: string
  parties: string[]
  minAmount?: number // paise
  maxAmount?: number // paise
  note?: string
  attachment?: 'has' | 'pending'
  cols: Record<string, ColumnFilter>
}

export const emptyRegisterFilter = (): RegisterFilter => ({
  parties: [],
  cols: {},
})

export function isColFilterActive(cf?: ColumnFilter): boolean {
  if (!cf) return false
  if (cf.kind === 'range') return cf.min !== undefined || cf.max !== undefined
  if (cf.kind === 'date') return Boolean(cf.from || cf.to)
  return Boolean(cf.query?.trim() || (cf.values && cf.values.length > 0))
}

export function activeRegisterFilterCount(f: RegisterFilter): number {
  let n = 0
  if (f.from || f.to) n++
  if (f.parties.length) n++
  if (f.minAmount !== undefined || f.maxAmount !== undefined) n++
  if (f.note?.trim()) n++
  if (f.attachment) n++
  for (const cf of Object.values(f.cols)) {
    if (isColFilterActive(cf)) n++
  }
  return n
}

export function applyRegisterFilter(
  txns: Txn[],
  f: RegisterFilter,
  fields: CustomField[],
  opts: { showPhoto: boolean; fileFields: CustomField[] }
): Txn[] {
  const fieldMap = new Map(fields.map((x) => [x.id, x]))
  return txns.filter((t) => {
    if (f.from && t.date < f.from) return false
    if (f.to && t.date > f.to) return false
    if (f.parties.length && !f.parties.includes(t.partyId ?? '')) return false
    if (f.minAmount !== undefined && t.amount < f.minAmount) return false
    if (f.maxAmount !== undefined && t.amount > f.maxAmount) return false
    if (f.note?.trim() && !matches(t.note || '', f.note.trim())) return false

    if (f.attachment) {
      const count =
        opts.fileFields.filter((ff) => t.extra?.[ff.id]).length +
        (opts.showPhoto && t.photoId ? 1 : 0)
      if (f.attachment === 'has' && count === 0) return false
      if (f.attachment === 'pending' && count > 0) return false
    }

    for (const [colId, cf] of Object.entries(f.cols)) {
      if (!isColFilterActive(cf)) continue
      const raw = (t.extra?.[colId] ?? '').trim()
      const field = fieldMap.get(colId)

      if (cf.kind === 'range') {
        if (!raw) return false
        const num = Number(raw.replace(/,/g, ''))
        if (!Number.isFinite(num)) return false
        if (cf.min !== undefined && num < cf.min) return false
        if (cf.max !== undefined && num > cf.max) return false
      } else if (cf.kind === 'date') {
        if (!raw) return false
        if (cf.from && raw < cf.from) return false
        if (cf.to && raw > cf.to) return false
      } else if (cf.kind === 'text') {
        if (cf.values && cf.values.length > 0 && !cf.values.includes(raw)) return false
        if (cf.query?.trim()) {
          if (!raw || !matches(raw, cf.query.trim())) return false
        } else if (field?.type === 'select' && cf.values && cf.values.length > 0 && !cf.values.includes(raw)) {
          return false
        }
      }
    }

    return true
  })
}

export function RegisterFilterSheet({
  open,
  onClose,
  value,
  onApply,
  fields,
  colLabel,
  parties,
  allCatTxns,
  showFiles,
  showPhoto,
  fileFields,
  hi,
}: {
  open: boolean
  onClose: () => void
  value: RegisterFilter
  onApply: (f: RegisterFilter) => void
  fields: CustomField[]
  colLabel: (f: CustomField) => string
  parties: Party[]
  allCatTxns: Txn[]
  showFiles: boolean
  showPhoto: boolean
  fileFields: CustomField[]
  hi: boolean
}) {
  const [f, setF] = useState<RegisterFilter>(value)
  const [section, setSection] = useState<string>('date')
  const [contactQ, setContactQ] = useState('')

  useEffect(() => {
    if (open) {
      setF({ ...value, cols: { ...value.cols } })
      setSection('date')
      setContactQ('')
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const quick = (['toDate', 'today', 'week', 'month', 'lastMonth'] as const).map((p) => ({
    p,
    label:
      p === 'toDate'
        ? hi ? 'सब' : 'All'
        : p === 'today'
        ? hi ? 'आज' : 'Today'
        : p === 'week'
        ? hi ? 'हफ़्ता' : 'This week'
        : p === 'month'
        ? hi ? 'महीना' : 'This month'
        : hi ? 'पिछला महीना' : 'Last month',
    r: periodRange(p),
  }))

  const referencedPartyIds = useMemo(
    () => new Set(allCatTxns.map((t) => t.partyId).filter((id): id is string => Boolean(id))),
    [allCatTxns]
  )

  const filteredParties = useMemo(() => {
    const q = contactQ.trim()
    const list = [...parties]
      .filter((p) => !p.deletedAt || referencedPartyIds.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name))
    if (!q) return list
    return list.filter((p) => matches(`${p.name} ${p.nameAlt || ''} ${p.phone || ''}`, q))
  }, [parties, referencedPartyIds, contactQ])

  const sections = useMemo(() => {
    const base: { key: string; label: string; count: number }[] = [
      { key: 'date', label: hi ? 'तारीख' : 'Date', count: f.from || f.to ? 1 : 0 },
      { key: 'person', label: hi ? 'व्यक्ति' : 'Person', count: f.parties.length },
      {
        key: 'amount',
        label: hi ? 'रकम' : 'Amount',
        count: f.minAmount !== undefined || f.maxAmount !== undefined ? 1 : 0,
      },
      { key: 'note', label: hi ? 'विवरण' : 'Note', count: f.note?.trim() ? 1 : 0 },
    ]
    if (showFiles) {
      base.push({ key: 'attachment', label: hi ? 'फ़ाइल / फ़ोटो' : 'Files', count: f.attachment ? 1 : 0 })
    }
    for (const cf of fields) {
      base.push({
        key: `col:${cf.id}`,
        label: colLabel(cf) || cf.label,
        count: isColFilterActive(f.cols[cf.id]) ? 1 : 0,
      })
    }
    return base
  }, [f, fields, colLabel, showFiles, hi])

  const matchCount = useMemo(
    () => applyRegisterFilter(allCatTxns, f, fields, { showPhoto, fileFields }).length,
    [allCatTxns, f, fields, showPhoto, fileFields]
  )

  const activeField = section.startsWith('col:')
    ? fields.find((x) => x.id === section.slice(4))
    : undefined

  // Distinct entered values & min/max stats for the active custom column
  const colStats = useMemo(() => {
    if (!activeField) return null
    const vals = new Set<string>()
    let minVal = Infinity
    let maxVal = -Infinity
    for (const t of allCatTxns) {
      const raw = (t.extra?.[activeField.id] ?? '').trim()
      if (!raw) continue
      vals.add(raw)
      if (activeField.type === 'number' || activeField.type === 'money') {
        const n = Number(raw.replace(/,/g, ''))
        if (Number.isFinite(n)) {
          if (n < minVal) minVal = n
          if (n > maxVal) maxVal = n
        }
      }
    }
    return {
      values: [...vals].sort((a, b) => a.localeCompare(b)).slice(0, 40),
      minVal: Number.isFinite(minVal) ? minVal : undefined,
      maxVal: Number.isFinite(maxVal) ? maxVal : undefined,
    }
  }, [activeField, allCatTxns])

  const setColFilter = (colId: string, next: ColumnFilter | undefined) => {
    const cols = { ...f.cols }
    if (!next || !isColFilterActive(next)) delete cols[colId]
    else cols[colId] = next
    setF({ ...f, cols })
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={hi ? 'एंट्री छांटें' : 'Filter Entries'}
      widthCls="md:w-[660px]"
      footer={
        <div className="grid grid-cols-[auto_1fr] gap-2.5">
          <Btn tone="ghost" onClick={() => setF(emptyRegisterFilter())}>
            {hi ? 'साफ़ करें' : 'Clear'}
          </Btn>
          <Btn tone="blue" onClick={() => onApply(f)}>
            {hi ? 'लागू करें' : 'Apply'} ({matchCount})
          </Btn>
        </div>
      }
    >
      <div className="flex min-h-[340px] items-stretch gap-3 sm:gap-4">
        {/* Left Navigation */}
        <nav
          aria-label="Filter columns"
          className="max-h-[420px] w-[124px] shrink-0 space-y-1 overflow-y-auto border-r border-black/[0.07] pr-2.5 dark:border-white/[0.08] sm:w-[156px] sm:pr-3"
        >
          {sections.map((s) => {
            const active = section === s.key
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setSection(s.key)}
                className={`apple-press flex w-full items-center justify-between gap-1.5 rounded-xl px-2.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]'
                    : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-[#2C2C2E]'
                }`}
              >
                <span className="truncate">{s.label}</span>
                {s.count > 0 && (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                      active
                        ? 'bg-[#007AFF] text-white dark:bg-[#0A84FF]'
                        : 'bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200'
                    }`}
                  >
                    {s.count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Right Filter Panel */}
        <div className="max-h-[420px] min-w-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          {section === 'date' && (
            <Field label={hi ? 'तारीख की अवधि' : 'Date Range'}>
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {quick.map(({ p, label, r }) => (
                  <Chip
                    key={p}
                    active={p === 'toDate' ? !f.from && !f.to : f.from === r.from && f.to === r.to}
                    onClick={() =>
                      setF({
                        ...f,
                        from: p === 'toDate' ? undefined : r.from,
                        to: p === 'toDate' ? undefined : r.to,
                      })
                    }
                  >
                    {label}
                  </Chip>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <AppleDatePicker
                  value={f.from ?? ''}
                  max={f.to}
                  onChange={(v) => setF({ ...f, from: v || undefined })}
                  ariaLabel={hi ? 'तारीख से' : 'From date'}
                />
                <AppleDatePicker
                  value={f.to ?? ''}
                  min={f.from}
                  onChange={(v) => setF({ ...f, to: v || undefined })}
                  ariaLabel={hi ? 'तारीख तक' : 'To date'}
                />
              </div>
            </Field>
          )}

          {section === 'person' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
                  {hi ? 'व्यक्ति / पार्टी' : 'Person / Party'}
                  {f.parties.length > 0 && (
                    <span className="ml-1.5 rounded-full bg-[#007AFF]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]">
                      {f.parties.length}
                    </span>
                  )}
                </span>
                {f.parties.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setF({ ...f, parties: [] })}
                    className="text-[11px] font-semibold text-[#007AFF] hover:underline dark:text-[#0A84FF]"
                  >
                    {hi ? 'साफ़ करें' : 'Clear'}
                  </button>
                )}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                <input
                  type="search"
                  value={contactQ}
                  onChange={(e) => setContactQ(e.target.value)}
                  placeholder={hi ? 'व्यक्ति खोजें…' : 'Search person…'}
                  className={`${inputCls} h-9 pl-8 pr-7 text-xs`}
                />
                {contactQ && (
                  <button
                    type="button"
                    onClick={() => setContactQ('')}
                    aria-label={hi ? 'खोज साफ़ करें' : 'Clear search'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="max-h-[260px] divide-y divide-black/[0.05] overflow-y-auto overscroll-contain rounded-2xl border border-black/[0.08] bg-white dark:divide-white/[0.06] dark:border-white/[0.1] dark:bg-[#1C1C1E] sm:max-h-[300px]">
                {filteredParties.length === 0 ? (
                  <div className="px-3 py-8 text-center text-xs text-[#8E8E93] dark:text-[#A1A1A6]">
                    {parties.length === 0 ? (hi ? 'कोई व्यक्ति नहीं' : 'No contacts yet') : (hi ? 'कोई मिलान नहीं' : 'No matching contacts')}
                  </div>
                ) : (
                  filteredParties.map((p) => {
                    const selected = f.parties.includes(p.id)
                    const cleanName = p.name.replace(/\s*\([^)]*\)$/, '').trim()
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setF({
                            ...f,
                            parties: selected
                              ? f.parties.filter((x) => x !== p.id)
                              : [...f.parties, p.id],
                          })
                        }
                        aria-pressed={selected}
                        className={`apple-press flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                          selected
                            ? 'bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/15'
                            : 'hover:bg-neutral-50 dark:hover:bg-[#2C2C2E]/60'
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                            selected
                              ? 'border-[#007AFF] bg-[#007AFF] text-white dark:border-[#0A84FF] dark:bg-[#0A84FF]'
                              : 'border-neutral-300 bg-white dark:border-neutral-600 dark:bg-transparent'
                          }`}
                        >
                          {selected && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                            {cleanName}
                          </div>
                          {p.phone && (
                            <div className="truncate text-[10px] text-[#6E6E73] dark:text-[#A1A1A6]">
                              {p.phone}
                            </div>
                          )}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          )}

          {section === 'amount' && (
            <Field label={hi ? 'रकम की सीमा (₹)' : 'Amount Range (₹)'}>
              <div className="grid grid-cols-2 gap-2">
                <input
                  className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
                  inputMode="numeric"
                  placeholder={hi ? 'न्यूनतम ₹' : 'Min ₹'}
                  value={f.minAmount !== undefined ? f.minAmount / 100 : ''}
                  onChange={(e) =>
                    setF({
                      ...f,
                      minAmount: e.target.value ? rupeesToPaise(e.target.value) : undefined,
                    })
                  }
                />
                <input
                  className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
                  inputMode="numeric"
                  placeholder={hi ? 'अधिकतम ₹' : 'Max ₹'}
                  value={f.maxAmount !== undefined ? f.maxAmount / 100 : ''}
                  onChange={(e) =>
                    setF({
                      ...f,
                      maxAmount: e.target.value ? rupeesToPaise(e.target.value) : undefined,
                    })
                  }
                />
              </div>
              {(f.minAmount !== undefined || f.maxAmount !== undefined) && (
                <p className="mt-2 text-[11px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                  {f.minAmount !== undefined ? money(f.minAmount) : '₹0'} –{' '}
                  {f.maxAmount !== undefined ? money(f.maxAmount) : '∞'}
                </p>
              )}
            </Field>
          )}

          {section === 'note' && (
            <Field label={hi ? 'विवरण / नोट' : 'Note'}>
              <input
                type="search"
                className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
                placeholder={hi ? 'विवरण में खोजें…' : 'Contains text…'}
                value={f.note ?? ''}
                onChange={(e) => setF({ ...f, note: e.target.value || undefined })}
              />
            </Field>
          )}

          {section === 'attachment' && (
            <Field label={hi ? 'बिल फ़ोटो / फ़ाइल' : 'Attachments'}>
              <div className="flex flex-wrap gap-1.5">
                <Chip active={!f.attachment} onClick={() => setF({ ...f, attachment: undefined })}>
                  {hi ? 'सब' : 'All'}
                </Chip>
                <Chip
                  active={f.attachment === 'has'}
                  onClick={() => setF({ ...f, attachment: 'has' })}
                >
                  {hi ? 'संलग्न है' : 'Attached'}
                </Chip>
                <Chip
                  active={f.attachment === 'pending'}
                  onClick={() => setF({ ...f, attachment: 'pending' })}
                >
                  {hi ? 'बाकी' : 'Pending'}
                </Chip>
              </div>
            </Field>
          )}

          {activeField && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
                  {colLabel(activeField) || activeField.label}
                </span>
                {isColFilterActive(f.cols[activeField.id]) && (
                  <button
                    type="button"
                    onClick={() => setColFilter(activeField.id, undefined)}
                    className="text-[11px] font-semibold text-[#007AFF] hover:underline dark:text-[#0A84FF]"
                  >
                    {hi ? 'साफ़ करें' : 'Clear'}
                  </button>
                )}
              </div>

              {(activeField.type === 'number' || activeField.type === 'money') && (() => {
                const cur = f.cols[activeField.id]
                const min = cur?.kind === 'range' ? cur.min : undefined
                const max = cur?.kind === 'range' ? cur.max : undefined
                const isMoney = activeField.type === 'money'
                return (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
                        inputMode="decimal"
                        placeholder={isMoney ? (hi ? 'न्यूनतम ₹' : 'Min ₹') : (hi ? 'न्यूनतम' : 'Min')}
                        value={min ?? ''}
                        onChange={(e) => {
                          const v = e.target.value.trim()
                          const n = v ? Number(v) : undefined
                          setColFilter(activeField.id, {
                            kind: 'range',
                            min: n !== undefined && Number.isFinite(n) ? n : undefined,
                            max,
                          })
                        }}
                      />
                      <input
                        className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
                        inputMode="decimal"
                        placeholder={isMoney ? (hi ? 'अधिकतम ₹' : 'Max ₹') : (hi ? 'अधिकतम' : 'Max')}
                        value={max ?? ''}
                        onChange={(e) => {
                          const v = e.target.value.trim()
                          const n = v ? Number(v) : undefined
                          setColFilter(activeField.id, {
                            kind: 'range',
                            min,
                            max: n !== undefined && Number.isFinite(n) ? n : undefined,
                          })
                        }}
                      />
                    </div>
                    {colStats?.minVal !== undefined && colStats?.maxVal !== undefined && (
                      <p className="text-[11px] text-[#8E8E93] dark:text-[#A1A1A6]">
                        {hi ? 'दर्ज सीमा: ' : 'Entered range: '}
                        {isMoney
                          ? `₹${colStats.minVal.toLocaleString('en-IN')} – ₹${colStats.maxVal.toLocaleString('en-IN')}`
                          : `${colStats.minVal} – ${colStats.maxVal}`}
                      </p>
                    )}
                  </div>
                )
              })()}

              {activeField.type === 'date' && (() => {
                const cur = f.cols[activeField.id]
                const from = cur?.kind === 'date' ? cur.from : undefined
                const to = cur?.kind === 'date' ? cur.to : undefined
                return (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <AppleDatePicker
                      value={from ?? ''}
                      max={to}
                      onChange={(v) =>
                        setColFilter(activeField.id, { kind: 'date', from: v || undefined, to })
                      }
                      ariaLabel="From date"
                    />
                    <AppleDatePicker
                      value={to ?? ''}
                      min={from}
                      onChange={(v) =>
                        setColFilter(activeField.id, { kind: 'date', from, to: v || undefined })
                      }
                      ariaLabel="To date"
                    />
                  </div>
                )
              })()}

              {(activeField.type === 'text' || activeField.type === 'select') && (() => {
                const cur = f.cols[activeField.id]
                const query = cur?.kind === 'text' ? cur.query ?? '' : ''
                const selectedVals = cur?.kind === 'text' ? cur.values ?? [] : []
                return (
                  <div className="space-y-2.5">
                    <input
                      type="search"
                      className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
                      placeholder={hi ? 'लिखकर खोजें…' : 'Contains text…'}
                      value={query}
                      onChange={(e) =>
                        setColFilter(activeField.id, {
                          kind: 'text',
                          query: e.target.value || undefined,
                          values: selectedVals,
                        })
                      }
                    />
                    {colStats && colStats.values.length > 0 && (
                      <div>
                        <div className="mb-1.5 text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">
                          {hi ? 'दर्ज किए गए मान' : 'Entered values'}
                        </div>
                        <div className="flex max-h-52 flex-wrap gap-1.5 overflow-y-auto">
                          {colStats.values.map((val) => {
                            const active = selectedVals.includes(val)
                            return (
                              <Chip
                                key={val}
                                active={active}
                                onClick={() => {
                                  const nextVals = active
                                    ? selectedVals.filter((v) => v !== val)
                                    : [...selectedVals, val]
                                  setColFilter(activeField.id, {
                                    kind: 'text',
                                    query: query || undefined,
                                    values: nextVals,
                                  })
                                }}
                              >
                                {val}
                              </Chip>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })()}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  )
}

export function formatRegisterFilterChipDate(from: string | undefined, to: string | undefined, lang: 'hi' | 'en') {
  return `${from ? formatDate(from, lang) : '…'} – ${to ? formatDate(to, lang) : '…'}`
}
