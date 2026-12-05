'use client'

// One category's entries as a table: date, sub-category, party, note, wallet, amount.
// Period filter, search, sortable columns.

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowUp, FileSpreadsheet, Printer } from 'lucide-react'
import { useData } from '../store'
import { useNavigate, useParams } from '../lib/navigation'
import { touchRecentRegister } from '../lib/recentRegisters'
import { formatDate, money, periodRange, type PeriodKey } from '../lib/format'
import { CatIcon, Empty, cx } from '../components/ui'
import { AppleSegmentedControl } from '../components/apple/AppleSegmentedControl'
import type { Txn } from '../db/types'
import { fieldsFor, hasBuiltin, isAttachment, isOwnField } from '../components/CustomFields'
import { TranslitInput } from '../components/TranslitInput'
import { matches } from '../lib/translit'
import { downloadEntriesCSV, printEntries } from './reportUtils'

type SortKey = 'date' | 'amount'

export function CategoryDetail() {
  const { id } = useParams<{ id: string }>()
  const { t } = useTranslation()
  const data = useData()
  const { maps, live, nm, lang, access } = data
  const navigate = useNavigate()
  const [period, setPeriod] = useState<PeriodKey>('toDate')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'date', desc: true })
  const hi = lang === 'hi'

  const cat = maps.cats.get(id)

  useEffect(() => {
    if (cat?.businessId && cat?.id) {
      touchRecentRegister(cat.businessId, cat.id)
    }
  }, [cat?.businessId, cat?.id])
  const fields = useMemo(() => fieldsFor(cat, maps.cats), [cat, maps.cats])
  const textFields = fields.filter((f) => !isAttachment(f) && isOwnField(f))
  const fileFields = fields.filter((f) => isAttachment(f) && isOwnField(f))

  const rows = useMemo(() => {
    const r = periodRange(period)
    const needle = q.trim()
    const list = live.filter((t) => {
      if (t.categoryId !== id) return false
      if (t.date < r.from || t.date > r.to) return false
      if (!needle) return true
      const p = t.partyId ? maps.parties.get(t.partyId) : undefined
      return [t.note, p?.name, p?.nameAlt, String(t.amount / 100), ...Object.values(t.extra ?? {})].some((s) => !!s && matches(s, needle))
    })
    const dir = sort.desc ? -1 : 1
    return list.sort((a, b) =>
      sort.key === 'amount'
        ? (a.amount - b.amount) * dir
        : (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)) * dir
    )
  }, [id, live, period, q, sort, maps.parties])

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
  const showPhoto = hasBuiltin(fields, 'photo')
  const showFiles = fileFields.length > 0 || showPhoto
  const label = (k: 'party' | 'note', fallback: string) => fields.find((f) => f.builtin === k)?.label || fallback

  const cols = {
    date: hi ? 'तारीख' : 'Date',
    party: hi ? 'पार्टी' : 'Party',
    note: hi ? 'विवरण' : 'Note',
    amount: hi ? 'रकम' : 'Amount',
  }

  const partyOf = (t: Txn) => (t.partyId ? maps.parties.get(t.partyId)?.name ?? '' : '')

  const sortBtn = (key: SortKey, label: string, right = false) => (
    <button
      type="button"
      onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }))}
      className={cx('inline-flex items-center gap-1 font-semibold', right && 'flex-row-reverse')}
    >
      {label}
      {sort.key === key && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
    </button>
  )

  const summaryText = `${nm(cat)} · ${rows.length} ${hi ? 'एंट्री' : rows.length === 1 ? 'entry' : 'entries'} · ${money(total)}`

  return (
    <div className="space-y-4 pb-20">
      {/* Top Header Actions */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CatIcon icon={cat.icon} color={cat.color} size="lg" />
          <div className="min-w-0">
            <h1 className="apple-large-title truncate text-neutral-900 dark:text-white">{nm(cat)}</h1>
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

      {/* Search & Period Toolbar */}
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 flex-1 md:max-w-sm lg:max-w-md">
          <TranslitInput
            value={q}
            onChange={setQ}
            placeholder={hi ? 'पार्टी, विवरण या रकम खोजें' : 'Search party, note or amount'}
            ariaLabel={hi ? 'खोजें' : 'Search'}
          />
        </div>
        <div className="md:shrink-0">
          <AppleSegmentedControl
            size="sm"
            className="w-full md:w-[380px]"
            value={period}
            onChange={setPeriod}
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
                  <th className="px-3 py-2.5 sm:px-4">{sortBtn('date', cols.date)}</th>
                  {showParty && <th className="px-3 py-2.5 font-semibold">{label('party', cols.party)}</th>}
                  {textFields.map((f) => (
                    <th key={f.id} className="whitespace-nowrap px-3 py-2.5 font-semibold">{f.label}</th>
                  ))}
                  {showNote && <th className="px-3 py-2.5 font-semibold">{label('note', cols.note)}</th>}
                  <th className="px-4 py-2.5 text-right">{sortBtn('amount', cols.amount, true)}</th>
                  {showFiles && <th className="px-3 py-2.5 font-semibold">📎</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => navigate(`/add/${t.direction}?edit=${t.id}`)}
                    className="cursor-pointer border-b border-black/[0.04] last:border-0 hover:bg-[#007AFF]/5 dark:border-white/[0.06]"
                  >
                    <td className="whitespace-nowrap px-3 py-2.5 text-neutral-600 sm:px-4 dark:text-neutral-300">{formatDate(t.date, lang)}</td>
                    {showParty && <td className="px-3 py-2.5 font-medium text-neutral-900 dark:text-white">{partyOf(t) || '—'}</td>}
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
                            f.type === 'money' && 'tabular-numbers font-medium'
                          )}
                        >
                          {display}
                        </td>
                      )
                    })}
                    {showNote && (
                      <td className="max-w-[110px] truncate px-3 sm:max-w-[240px] py-2.5 text-neutral-600 dark:text-neutral-300" title={t.note}>
                        {t.note || '—'}
                      </td>
                    )}
                    <td className={cx('tabular-numbers whitespace-nowrap px-4 py-2.5 text-right font-semibold', tone)}>{money(t.amount)}</td>
                    {showFiles && (
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold">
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
    </div>
  )
}
