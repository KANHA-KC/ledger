'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useNavigate } from '../lib/navigation'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Sparkles,
  Calendar,
  BookCopy,
} from 'lucide-react'
import { useData, useToast } from '../store'
import { isCashIn, isCashOut, saveTxn, softDelete, undelete } from '../db/ledger'
import type { Txn } from '../db/types'
import { getSetting, setSetting, db } from '../db/db'
import {
  addDaysISO,
  moneyShort,
  periodRange,
  previousRange,
  todayISO,
  type PeriodKey,
  type Range,
} from '../lib/format'
import { filterHref } from '../lib/filters'
import { Card, CatIcon, Empty, Heading, Money, cx, inputCls } from '../components/ui'
import { AppleCard } from '../components/apple/AppleCard'
import { AppleSegmentedControl } from '../components/apple/AppleSegmentedControl'
import { AppleDatePicker } from '../components/apple/AppleDatePicker'
import { EntryRow } from '../components/EntryRow'
import { EntryActionSheet, QuickRenameModal } from '../components/EntryActionSheet'
import { isSystemCategory } from '../components/CategoryNav'
import { readRecentRegisters, touchRecentRegister } from '../lib/recentRegisters'

const PERIODS: PeriodKey[] = ['toDate', 'today', 'week', 'month', 'lastMonth', 'custom']

function sumIn(txns: { amount: number }[]) {
  return txns.reduce((s, x) => s + x.amount, 0)
}

export function Home() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { business, live, categories, nm, lang } = useData()
  const [period, setPeriod] = useState<PeriodKey>('toDate')
  const [custom, setCustom] = useState<Range>({
    from: addDaysISO(todayISO(), -30),
    to: todayISO(),
  })
  const [actionTxn, setActionTxn] = useState<Txn | null>(null)
  const [renameTxn, setRenameTxn] = useState<Txn | null>(null)
  const guide = useLiveQuery(() => getSetting('guide', false), [])
  const pending = useLiveQuery(
    () => db.txns.where('businessId').equals(business.id).filter((t) => t.syncStatus === 'pending').count(),
    [business.id],
  )

  const range = periodRange(period, custom)
  const prev = previousRange(period, range)
  const inRange = (r: Range) =>
    period === 'toDate'
      ? live.filter((x) => x.date <= r.to)
      : live.filter((x) => x.date >= r.from && x.date <= r.to)
  const cur = inRange(range)
  const aaya = sumIn(cur.filter(isCashIn))
  const gaya = sumIn(cur.filter(isCashOut))
  const bacha = aaya - gaya
  const periodLabel = period === 'custom' ? `${range.from} – ${range.to}` : (t(`period.${period}`) || (period === 'toDate' ? 'To date' : period))

  // Top 4 most recent registers (by latest data entry or most recently opened)
  const recentRegisters = useMemo(() => {
    const opened = readRecentRegisters(business.id)
    const lastEntryMs = new Map<string, number>()
    const entryCount = new Map<string, number>()
    for (const x of live) {
      if (!x.categoryId) continue
      const ts = Date.parse(x.updatedAt || x.createdAt || x.date) || 0
      if (ts > (lastEntryMs.get(x.categoryId) ?? 0)) lastEntryMs.set(x.categoryId, ts)
      entryCount.set(x.categoryId, (entryCount.get(x.categoryId) ?? 0) + 1)
    }

    const periodAmt = new Map<string, number>()
    for (const x of cur) {
      if (!x.categoryId) continue
      periodAmt.set(x.categoryId, (periodAmt.get(x.categoryId) ?? 0) + x.amount)
    }

    const active = categories.filter((c) => !c.hidden && !isSystemCategory(c))
    return active
      .map((c) => ({
        category: c,
        lastActive: Math.max(lastEntryMs.get(c.id) ?? 0, opened[c.id] ?? 0),
        count: entryCount.get(c.id) ?? 0,
        amount: periodAmt.get(c.id) ?? 0,
      }))
      .sort(
        (a, b) =>
          b.lastActive - a.lastActive ||
          b.count - a.count ||
          a.category.sort - b.category.sort
      )
      .slice(0, 4)
  }, [business.id, live, cur, categories])

  const recent = live.slice(0, 5)
  const isEmpty = live.length === 0

  return (
    <div className="flex flex-col gap-4">
      {/* First-time Guide Callout */}
      {guide && (
        <div className="apple-card flex items-center justify-between border-l-4 border-l-[#007AFF] p-4 bg-blue-50/40 dark:bg-blue-950/20">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#007AFF]/15 text-[#007AFF]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="apple-headline text-neutral-900 dark:text-white">
                {t('onb.guideTitle') || 'Welcome to RegisterBook!'}
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                {t('onb.guideBody') || 'Tap below to record your first Money In or Money Out.'}
              </p>
            </div>
          </div>
          <button
            className="apple-press text-xs font-semibold text-neutral-500 hover:text-neutral-800"
            onClick={() => setSetting('guide', false)}
          >
            {t('act.skip') || 'Dismiss'}
          </button>
        </div>
      )}

      {/* Apple Segmented Period Control & Custom Date Range in a Single Row */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="w-full sm:w-[620px] sm:max-w-2xl shrink-0">
          <AppleSegmentedControl
            value={period}
            onChange={setPeriod}
            options={PERIODS.map((k) => ({
              value: k,
              label: t(`period.${k}`) || k,
            }))}
          />
        </div>

        {period === 'custom' && (
          <div className="flex items-center gap-1.5 shrink-0 bg-neutral-200/70 dark:bg-[#1C1C1E] p-1 rounded-xl border border-black/[0.04] dark:border-white/10 shadow-sm animate-in fade-in duration-150">
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-semibold text-neutral-500 pl-1.5 whitespace-nowrap">
                {t('period.from') || 'From'}
              </span>
              <AppleDatePicker
                compact
                lang={lang}
                ariaLabel={t('period.from') || 'From'}
                className="w-32 sm:w-36"
                value={custom.from}
                max={custom.to}
                onChange={(v) => setCustom({ ...custom, from: v })}
              />
            </div>
            <span className="text-neutral-400 font-bold text-xs">–</span>
            <div className="flex items-center gap-1">
              <span className="text-[11px] font-semibold text-neutral-500 whitespace-nowrap">
                {t('period.to') || 'To'}
              </span>
              <AppleDatePicker
                compact
                lang={lang}
                ariaLabel={t('period.to') || 'To'}
                className="w-32 sm:w-36"
                value={custom.to}
                min={custom.from}
                onChange={(v) => setCustom({ ...custom, to: v })}
              />
            </div>
          </div>
        )}
      </div>

      {/* Hero Financial Health Card (Bento Grid on mobile, 3-col on desktop) */}
      <div className="apple-card p-4 md:p-5">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
            {periodLabel}
          </span>
        </div>

        {/* Bento Grid: Net Balance full-width top, Money In & Money Out side-by-side below */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 md:items-center">
          <div className="col-span-2 flex flex-col justify-center rounded-2xl bg-neutral-100/80 p-4 text-center dark:bg-white/[0.06] md:col-span-1 md:bg-transparent md:p-0 md:text-left md:dark:bg-transparent">
            <div className="text-xs font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
              {t('hero.left') || 'Remaining / बचा'}
            </div>
            <div className="mt-1">
              <Money paise={bacha} tone="auto" size="xl" />
            </div>
          </div>

          <Link
            href={filterHref({ from: range.from, to: range.to, dir: 'in' })}
            className="apple-press flex min-w-0 flex-col justify-center rounded-2xl bg-emerald-500/10 p-3.5 transition-colors hover:bg-emerald-500/15 dark:bg-emerald-500/20 sm:p-4"
          >
            <div className="flex items-center gap-1 text-xs font-bold text-[#1C7430] dark:text-[#30D158]">
              <ArrowDownLeft className="h-4 w-4 shrink-0 stroke-[2.5]" />
              <span className="truncate">{t('hero.in') || 'Money In'}</span>
            </div>
            <div className="mt-1 min-w-0">
              <Money paise={aaya} tone="in" size="lg" className="block truncate !text-xl sm:!text-2xl" />
            </div>
          </Link>

          <Link
            href={filterHref({ from: range.from, to: range.to, dir: 'out' })}
            className="apple-press flex min-w-0 flex-col justify-center rounded-2xl bg-rose-500/10 p-3.5 transition-colors hover:bg-rose-500/15 dark:bg-rose-500/20 sm:p-4"
          >
            <div className="flex items-center gap-1 text-xs font-bold text-[#D70015] dark:text-[#FF453A]">
              <ArrowUpRight className="h-4 w-4 shrink-0 stroke-[2.5]" />
              <span className="truncate">{t('hero.out') || 'Money Out'}</span>
            </div>
            <div className="mt-1 min-w-0">
              <Money paise={gaya} tone="out" size="lg" className="block truncate !text-xl sm:!text-2xl" />
            </div>
          </Link>
        </div>
      </div>

      {/* Recent Registers Strip (Top 4 most recently used or opened) */}
      <div className="apple-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BookCopy className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF] stroke-[2.2]" />
            <h3 className="apple-headline text-neutral-900 dark:text-white">
              {t('home.recentRegisters') || 'Recent Registers'}
            </h3>
          </div>
          <Link
            href="/categories"
            className="apple-press text-xs font-semibold text-[#007AFF] hover:underline"
          >
            {t('act.seeAll') || 'See all'} →
          </Link>
        </div>

        {recentRegisters.length === 0 ? (
          <div className="py-4 text-center">
            <p className="text-xs text-neutral-400">
              {t('home.noRecentRegisters') || 'No registers yet'}
            </p>
            <Link
              href="/categories"
              className="apple-press mt-2 inline-block text-xs font-semibold text-[#007AFF] hover:underline"
            >
              + {t('cat.new') || 'Add register'}
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {recentRegisters.map((item) => (
              <Link
                key={item.category.id}
                href={`/category/${item.category.id}`}
                onClick={() => touchRecentRegister(business.id, item.category.id)}
                className="apple-press flex min-w-0 flex-col items-center justify-center rounded-xl bg-neutral-100/70 p-3 text-center dark:bg-neutral-800/60"
              >
                <CatIcon icon={item.category.icon} color={item.category.color} size="md" />
                <span className="mt-1.5 truncate text-xs font-semibold text-neutral-600 dark:text-neutral-300 w-full px-1">
                  {nm(item.category)}
                </span>
                <span
                  className={cx(
                    'tabular-numbers mt-1 text-xs font-bold',
                    item.amount > 0
                      ? item.category.direction === 'in'
                        ? 'text-[#1C7430] dark:text-[#30D158]'
                        : 'text-[#D70015] dark:text-[#FF453A]'
                      : 'text-neutral-900 dark:text-white'
                  )}
                >
                  {moneyShort(item.amount)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {isEmpty ? (
        <div className="apple-card p-8">
          <Empty
            icon="BookOpen"
            title={t('home.emptyTitle') || 'No Entries Yet'}
            body={t('home.emptyBody') || 'Start recording your daily Money In and Money Out.'}
          />
        </div>
      ) : (
        /* Recent Entries Grouped Inset List */
        <div className="apple-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-black/[0.06] px-4 py-3 dark:border-white/[0.08]">
            <h3 className="apple-headline text-neutral-900 dark:text-white">
              {t('home.recent') || 'Recent Entries'}
            </h3>
            <Link
              href="/entries"
              className="apple-press text-xs font-semibold text-[#007AFF] hover:underline"
            >
              {t('act.seeAll') || 'See All'} →
            </Link>
          </div>
          <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
            {recent.map((x) => (
              <EntryRow
                key={x.id}
                t={x}
                showDate
                onLongPress={() => setActionTxn(x)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Long Press Action Sheet */}
      <EntryActionSheet
        open={Boolean(actionTxn)}
        txn={actionTxn}
        onClose={() => setActionTxn(null)}
        onEdit={(txn) => {
          setActionTxn(null)
          nav(`/add/${txn.direction}?edit=${txn.id}`)
        }}
        onRename={(txn) => {
          setActionTxn(null)
          setRenameTxn(txn)
        }}
        onDelete={async (txn) => {
          setActionTxn(null)
          await softDelete(txn.id)
          toast({
            text: t('entries.movedToBin') || 'Moved entry to Recycle Bin',
            tone: 'ok',
            undo: async () => {
              await undelete(txn.id)
            },
          })
        }}
      />

      {/* Quick Rename Modal */}
      <QuickRenameModal
        open={Boolean(renameTxn)}
        txn={renameTxn}
        onClose={() => setRenameTxn(null)}
        onSave={async (txn, newNote) => {
          await saveTxn({ ...txn, note: newNote.trim() })
          toast({
            text: t('entries.noteUpdated') || 'Entry note updated',
            tone: 'ok',
          })
        }}
      />
    </div>
  )
}
