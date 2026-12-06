'use client'

// One category's entries as a table: date, sub-category, party, note, wallet, amount.
// Period filter, search, sortable columns.

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, ArrowUpDown, FileSpreadsheet, Printer, SlidersHorizontal, X } from 'lucide-react'
import { useData } from '../store'
import { useNavigate, useParams } from '../lib/navigation'
import { touchRecentRegister } from '../lib/recentRegisters'
import { editTxnHref } from '../lib/addDraft'
import { formatDate, money, periodRange, type PeriodKey } from '../lib/format'
import { CatIcon, Empty, cx } from '../components/ui'
import { AppleSegmentedControl } from '../components/apple/AppleSegmentedControl'
import type { CustomField, Txn } from '../db/types'
import { fieldsFor, hasBuiltin, isAttachment, isOwnField, useColumnLabel } from '../components/CustomFields'
import { TranslitInput } from '../components/TranslitInput'
import { matches } from '../lib/translit'
import { downloadEntriesCSV, printEntries } from './reportUtils'
import {
  RegisterFilterSheet,
  activeRegisterFilterCount,
  applyRegisterFilter,
  emptyRegisterFilter,
  formatRegisterFilterChipDate,
  isColFilterActive,
  type RegisterFilter,
} from './CategoryFilterSheet'

type SortKey = 'date' | 'party' | 'note' | 'amount' | 'files' | `extra:${string}`

export function CategoryDetail() {
  const { id } = useParams<{ id: string }>()
  const { t } = useTranslation()
  const data = useData()
  const { maps, live, nm, lang, access, parties } = data
  const navigate = useNavigate()
  const [period, setPeriod] = useState<PeriodKey>('toDate')
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState<RegisterFilter>(() => emptyRegisterFilter())
  const [filterOpen, setFilterOpen] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'date', desc: true })
  const hi = lang === 'hi'

  const cat = maps.cats.get(id)

  useEffect(() => {
    if (cat?.businessId && cat?.id) {
      touchRecentRegister(cat.businessId, cat.id)
    }
  }, [cat?.businessId, cat?.id])
  const fields = useMemo(() => fieldsFor(cat, maps.cats), [cat, maps.cats])
  const colLabel = useColumnLabel(fields, hi)
  const textFields = useMemo(() => fields.filter((f) => !isAttachment(f) && isOwnField(f)), [fields])
  const fileFields = useMemo(() => fields.filter((f) => isAttachment(f) && isOwnField(f)), [fields])
  const showPhoto = hasBuiltin(fields, 'photo')
  const showFiles = fileFields.length > 0 || showPhoto

  const catTxns = useMemo(() => live.filter((t) => t.categoryId === id), [live, id])

  const rows = useMemo(() => {
    const r = periodRange(period)
    const needle = q.trim()
    const hasCustomDates = Boolean(filters.from || filters.to)
    const base = catTxns.filter((t) => {
      if (!hasCustomDates && (t.date < r.from || t.date > r.to)) return false
      if (!needle) return true
      const p = t.partyId ? maps.parties.get(t.partyId) : undefined
      return [t.note, p?.name, p?.nameAlt, String(t.amount / 100), ...Object.values(t.extra ?? {})].some((s) => !!s && matches(s, needle))
    })
    const filtered = applyRegisterFilter(base, filters, textFields, { showPhoto, fileFields })

    const dir = sort.desc ? -1 : 1
    const fieldMap = new Map<string, CustomField>(textFields.map((f) => [f.id, f]))
    const attachCount = (t: Txn) =>
      fileFields.filter((ff) => t.extra?.[ff.id]).length + (showPhoto && t.photoId ? 1 : 0)

    return [...filtered].sort((a, b) => {
      if (sort.key === 'amount') return (a.amount - b.amount) * dir
      if (sort.key === 'party') {
        const pa = (a.partyId ? maps.parties.get(a.partyId)?.name : '') ?? ''
        const pb = (b.partyId ? maps.parties.get(b.partyId)?.name : '') ?? ''
        if (!pa && !pb) return 0
        if (!pa) return 1
        if (!pb) return -1
        return pa.localeCompare(pb) * dir
      }
      if (sort.key === 'note') {
        const na = a.note || ''
        const nb = b.note || ''
        if (!na && !nb) return 0
        if (!na) return 1
        if (!nb) return -1
        return na.localeCompare(nb) * dir
      }
      if (sort.key === 'files') {
        return (attachCount(a) - attachCount(b)) * dir
      }
      if (sort.key.startsWith('extra:')) {
        const colId = sort.key.slice(6)
        const field = fieldMap.get(colId)
        const ra = (a.extra?.[colId] ?? '').trim()
        const rb = (b.extra?.[colId] ?? '').trim()
        if (!ra && !rb) return 0
        if (!ra) return 1
        if (!rb) return -1
        if (field?.type === 'number' || field?.type === 'money') {
          const na = Number(ra.replace(/,/g, ''))
          const nb = Number(rb.replace(/,/g, ''))
          if (Number.isFinite(na) && Number.isFinite(nb)) return (na - nb) * dir
        }
        return ra.localeCompare(rb) * dir
      }
      return (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)) * dir
    })
  }, [catTxns, period, q, filters, sort, maps.parties, textFields, showPhoto, fileFields])

  if (!cat) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <Empty icon="Tag" title={hi ? 'रजिस्टर नहीं मिला' : 'Register not found'} />
      </div>
    )
  }

  const total = rows.reduce((s, t) => s + t.amount, 0)
  const isIn = cat.direction === 'in'
  const tone = isIn ? 'text-[#1C7430] dark:text-[#30D158]' : 'text-[#D70015] dark:text-[#FF453A]'

  // Date, Amount, Person and Description/Note are default for all registers; custom columns come from settings.
  const showParty = true
  const showNote = true
  const label = (k: 'party' | 'note', fallback: string) => {
    const f = fields.find((x) => x.builtin === k)
    return f ? colLabel(f) || fallback : fallback
  }

  const cols = {
    date: hi ? 'तारीख' : 'Date',
    party: hi ? 'पार्टी' : 'Party',
    note: hi ? 'विवरण' : 'Note',
    amount: hi ? 'रकम' : 'Amount',
  }

  const partyOf = (t: Txn) => (t.partyId ? maps.parties.get(t.partyId)?.name ?? '' : '')
  const filterCount = activeRegisterFilterCount(filters)
  const needle = q.trim()

  // Highlight any column that has an active filter (from Filter sheet, period toggle, or search match).
  const hl = {
    date: Boolean(filters.from || filters.to || period !== 'toDate'),
    party:
      filters.parties.length > 0 ||
      (!!needle &&
        rows.some((t) => {
          const p = t.partyId ? maps.parties.get(t.partyId) : undefined
          return !!(p && (matches(p.name, needle) || (p.nameAlt && matches(p.nameAlt, needle))))
        })),
    note: Boolean(filters.note?.trim()) || (!!needle && rows.some((t) => !!t.note && matches(t.note, needle))),
    amount:
      filters.minAmount !== undefined ||
      filters.maxAmount !== undefined ||
      (!!needle && rows.some((t) => matches(String(t.amount / 100), needle))),
    files: Boolean(filters.attachment),
    col: (fid: string) =>
      isColFilterActive(filters.cols[fid]) ||
      (!!needle && rows.some((t) => !!t.extra?.[fid] && matches(t.extra[fid], needle))),
  }
  const thHl = 'bg-[#007AFF]/10 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]'
  const tdHl = 'bg-[#007AFF]/[0.04] dark:bg-[#0A84FF]/[0.08]'

  const filterChips: { key: string; label: string; remove: () => void }[] = []
  if (filters.from || filters.to) {
    filterChips.push({
      key: 'date',
      label: formatRegisterFilterChipDate(filters.from, filters.to, lang),
      remove: () => setFilters({ ...filters, from: undefined, to: undefined }),
    })
  }
  for (const pid of filters.parties) {
    const p = maps.parties.get(pid)
    if (p) {
      filterChips.push({
        key: `party:${pid}`,
        label: p.name.replace(/\s*\([^)]*\)$/, '').trim(),
        remove: () => setFilters({ ...filters, parties: filters.parties.filter((x) => x !== pid) }),
      })
    }
  }
  if (filters.minAmount !== undefined || filters.maxAmount !== undefined) {
    filterChips.push({
      key: 'amount',
      label: `${filters.minAmount !== undefined ? money(filters.minAmount) : '₹0'} – ${filters.maxAmount !== undefined ? money(filters.maxAmount) : '∞'}`,
      remove: () => setFilters({ ...filters, minAmount: undefined, maxAmount: undefined }),
    })
  }
  if (filters.note?.trim()) {
    filterChips.push({
      key: 'note',
      label: `${label('note', cols.note)}: ${filters.note.trim()}`,
      remove: () => setFilters({ ...filters, note: undefined }),
    })
  }
  if (filters.attachment) {
    filterChips.push({
      key: 'attachment',
      label: filters.attachment === 'has' ? (hi ? 'फ़ाइल संलग्न' : 'Attached') : (hi ? 'फ़ाइल बाकी' : 'Pending file'),
      remove: () => setFilters({ ...filters, attachment: undefined }),
    })
  }
  for (const cf of textFields) {
    const cFilter = filters.cols[cf.id]
    if (!isColFilterActive(cFilter)) continue
    const cname = colLabel(cf) || cf.label
    let desc = ''
    if (cFilter?.kind === 'range') {
      const unit = cf.type === 'money' ? '₹' : ''
      desc = `${cFilter.min !== undefined ? `${unit}${cFilter.min}` : `${unit}0`} – ${cFilter.max !== undefined ? `${unit}${cFilter.max}` : '∞'}`
    } else if (cFilter?.kind === 'date') {
      desc = formatRegisterFilterChipDate(cFilter.from, cFilter.to, lang)
    } else if (cFilter?.kind === 'text') {
      desc = [cFilter.query, ...(cFilter.values ?? [])].filter(Boolean).join(', ')
    }
    filterChips.push({
      key: `col:${cf.id}`,
      label: `${cname}: ${desc}`,
      remove: () => {
        const nextCols = { ...filters.cols }
        delete nextCols[cf.id]
        setFilters({ ...filters, cols: nextCols })
      },
    })
  }

  const sortBtn = (key: SortKey, lbl: string, right = false) => {
    const active = sort.key === key
    return (
      <button
        type="button"
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }))}
        className={cx('group inline-flex items-center gap-1 whitespace-nowrap font-semibold hover:text-neutral-900 dark:hover:text-white', right && 'flex-row-reverse')}
      >
        <span>{lbl}</span>
        {active ? (
          sort.desc ? (
            <ArrowDown className="h-3 w-3 text-[#007AFF]" />
          ) : (
            <ArrowUp className="h-3 w-3 text-[#007AFF]" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-30 transition-opacity group-hover:opacity-70" />
        )}
      </button>
    )
  }

  const summaryText = `${nm(cat)} · ${rows.length} ${hi ? 'एंट्री' : rows.length === 1 ? 'entry' : 'entries'} · ${money(total)}`

  return (
    <div className="space-y-4 pb-20">
      {/* Top Header Actions */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden shrink-0 md:block">
            <CatIcon icon={cat.icon === '🛒' && cat.key !== 'bikri' ? '📚' : cat.icon} color={cat.color} size="lg" />
          </div>
          <div className="min-w-0">
            <h1 className="line-clamp-2 text-xl font-bold leading-tight tracking-tight text-neutral-900 dark:text-white md:truncate md:text-[34px] md:leading-[1.15]">
              {nm(cat)}
            </h1>
            <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
              {isIn ? (hi ? 'आवक' : 'Money In') : hi ? 'जावक' : 'Money Out'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() =>
              downloadEntriesCSV(
                rows,
                data,
                t,
                `registerbook-${nm(cat).toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'register'}`
              )
            }
            className="apple-press flex h-9 items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 text-xs font-semibold text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-white"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#34C759]" />
            <span>{t('reports.excel') || 'Excel'}</span>
          </button>
          <button
            type="button"
            onClick={() => printEntries(rows, data, t, summaryText)}
            className="apple-press flex h-9 items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 text-xs font-semibold text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-white"
          >
            <Printer className="h-3.5 w-3.5 text-[#007AFF]" />
            <span>{t('reports.pdf') || 'PDF'}</span>
          </button>
        </div>
      </div>

      {/* Search, Filter & Period Toolbar */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="min-w-0 flex-1 md:max-w-sm lg:max-w-md">
            <TranslitInput
              value={q}
              onChange={setQ}
              placeholder={hi ? 'पार्टी, विवरण या रकम खोजें' : 'Search party, note or amount'}
              ariaLabel={hi ? 'खोजें' : 'Search'}
            />
          </div>
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            className={cx(
              'apple-press relative flex h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors',
              filterCount > 0
                ? 'bg-[#007AFF] text-white shadow-md'
                : 'border border-black/[0.08] bg-white text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#1C1C1E] dark:text-neutral-200'
            )}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span>{t('act.filter') || (hi ? 'छांटें' : 'Filter')}</span>
            {filterCount > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF3B30] px-1 text-[10px] font-bold text-white shadow-md ring-2 ring-white dark:ring-[#1C1C1E]">
                {filterCount}
              </span>
            )}
          </button>
        </div>
        <div className="md:shrink-0">
          <AppleSegmentedControl
            size="sm"
            className="w-full md:w-[380px]"
            value={filters.from || filters.to ? 'toDate' : period}
            onChange={(p) => {
              setPeriod(p)
              if (filters.from || filters.to) {
                setFilters({ ...filters, from: undefined, to: undefined })
              }
            }}
            options={[
              { value: 'toDate', label: hi ? 'सब' : 'All' },
              { value: 'today', label: hi ? 'आज' : 'Today' },
              { value: 'week', label: hi ? 'हफ़्ता' : 'Week' },
              { value: 'month', label: hi ? 'महीना' : 'Month' },
              { value: 'lastMonth', label: hi ? 'पिछला' : 'Last mo.' },
            ]}
          />
        </div>
      </div>

      {/* Active Filter Chips */}
      {filterChips.length > 0 && (
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {filterChips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={c.remove}
              className="apple-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#007AFF]/10 px-3 text-xs font-semibold text-[#007AFF] hover:bg-[#007AFF]/15"
            >
              <span>{c.label}</span>
              <X className="h-3.5 w-3.5" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFilters(emptyRegisterFilter())}
            className="apple-press ml-1 shrink-0 text-xs font-semibold text-neutral-400 hover:text-neutral-700"
          >
            {t('act.clear') || (hi ? 'सब साफ़ करें' : 'Clear all')}
          </button>
        </div>
      )}

      {/* Compact Summary Bar */}
      <div className="apple-card flex flex-wrap items-center justify-between gap-2 p-3.5">
        <span className={cx('tabular-numbers text-sm font-bold', tone)}>{money(total)}</span>
        <span className="tabular-numbers text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
          {rows.length} {hi ? 'एंट्री' : rows.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      {/* Table */}
      {rows.length === 0 ? (
        <div className="apple-card p-8 text-center text-sm text-neutral-500">
          {hi ? 'इस अवधि में कोई एंट्री नहीं' : 'No entries in this period'}
          <div className={access.canEdit(cat.id) ? 'mt-3' : 'hidden'}>
            <Link href={`/add/${cat.direction}?cat=${encodeURIComponent(cat.id)}`} className="font-semibold text-[#007AFF]">
              + {hi ? 'नई एंट्री' : 'Add entry'}
            </Link>
          </div>
        </div>
      ) : (
        <div className="apple-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm sm:min-w-[560px]">
              <thead>
                <tr className="border-b border-black/[0.06] bg-neutral-50 text-left text-xs text-neutral-500 dark:border-white/[0.08] dark:bg-[#2C2C2E]/60">
                  <th className={cx('px-3 py-2.5 sm:px-4', hl.date && thHl)}>{sortBtn('date', cols.date)}</th>
                  {showParty && <th className={cx('px-3 py-2.5', hl.party && thHl)}>{sortBtn('party', label('party', cols.party))}</th>}
                  {textFields.map((f) => (
                    <th key={f.id} className={cx('whitespace-nowrap px-3 py-2.5', hl.col(f.id) && thHl)}>
                      {sortBtn(`extra:${f.id}`, colLabel(f))}
                    </th>
                  ))}
                  {showNote && <th className={cx('px-3 py-2.5', hl.note && thHl)}>{sortBtn('note', label('note', cols.note))}</th>}
                  <th className={cx('px-4 py-2.5 text-right', hl.amount && thHl)}>{sortBtn('amount', cols.amount, true)}</th>
                  {showFiles && <th className={cx('px-3 py-2.5', hl.files && thHl)}>{sortBtn('files', '📎')}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => navigate(editTxnHref(t))}
                    className="cursor-pointer border-b border-black/[0.04] last:border-0 hover:bg-[#007AFF]/5 dark:border-white/[0.06]"
                  >
                    <td className={cx('whitespace-nowrap px-3 py-2.5 text-neutral-600 sm:px-4 dark:text-neutral-300', hl.date && tdHl)}>{formatDate(t.date, lang)}</td>
                    {showParty && <td className={cx('px-3 py-2.5 font-medium text-neutral-900 dark:text-white', hl.party && tdHl)}>{partyOf(t) || '—'}</td>}
                    {textFields.map((f) => {
                      const raw = t.extra?.[f.id]
                      const display =
                        f.type === 'money' && raw
                          ? (() => {
                              const n = Number(raw)
                              return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN')}` : `₹${raw}`
                            })()
                          : raw || '—'
                      return (
                        <td
                          key={f.id}
                          className={cx(
                            'whitespace-nowrap px-3 py-2.5 text-neutral-700 dark:text-neutral-200',
                            f.type === 'money' && 'tabular-numbers font-medium',
                            hl.col(f.id) && tdHl
                          )}
                        >
                          {display}
                        </td>
                      )
                    })}
                    {showNote && (
                      <td className={cx('max-w-[110px] truncate px-3 sm:max-w-[240px] py-2.5 text-neutral-600 dark:text-neutral-300', hl.note && tdHl)} title={t.note}>
                        {t.note || '—'}
                      </td>
                    )}
                    <td className={cx('tabular-numbers whitespace-nowrap px-4 py-2.5 text-right font-semibold', tone, hl.amount && tdHl)}>{money(t.amount)}</td>
                    {showFiles && (
                      <td className={cx('whitespace-nowrap px-3 py-2.5 text-xs font-semibold', hl.files && tdHl)}>
                        {(() => {
                          const n = fileFields.filter((f) => t.extra?.[f.id]).length + (showPhoto && t.photoId ? 1 : 0)
                          return n ? <span className="text-[#1C7430] dark:text-[#30D158]">✓ {n}</span> : <span className="text-[#B45309]">{hi ? 'बाकी' : 'Pending'}</span>
                        })()}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-black/[0.08] bg-neutral-50 font-bold dark:border-white/[0.1] dark:bg-[#2C2C2E]/60">
                  <td className="px-3 py-2.5 text-neutral-700 dark:text-neutral-200 sm:px-4" colSpan={1 + Number(showParty) + Number(showNote) + textFields.length}>
                    {hi ? 'कुल' : 'Total'} · {rows.length}
                  </td>
                  <td className={cx('tabular-numbers whitespace-nowrap px-4 py-2.5 text-right', tone)}>{money(total)}</td>
                  {showFiles && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      <RegisterFilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        value={filters}
        onApply={(next) => {
          setFilters(next)
          setFilterOpen(false)
        }}
        fields={textFields}
        colLabel={(f) => colLabel(f) || f.label}
        parties={parties}
        allCatTxns={catTxns}
        showFiles={showFiles}
        showPhoto={showPhoto}
        fileFields={fileFields}
        hi={hi}
      />
    </div>
  )
}
