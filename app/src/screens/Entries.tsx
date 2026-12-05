'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams, useNavigate } from '../lib/navigation'
import { useTranslation } from 'react-i18next'
import {
  SlidersHorizontal,
  FileSpreadsheet,
  Printer,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Trash2,
  FolderInput,
  Pencil,
  Paperclip,
  Check,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Search,
} from 'lucide-react'
import { matches } from '../lib/translit'
import { AppIcon } from '../components/AppIcon'
import { useData, useToast } from '../store'
import { activeCount, applyFilter, emptyFilter, filterToParams, parseFilter, type Filter } from '../lib/filters'
import { formatDate, money, periodRange, rupeesToPaise } from '../lib/format'
import { Btn, CatIcon, Chip, Empty, Field, Sheet, Money, inputCls } from '../components/ui'
import { TranslitInput } from '../components/TranslitInput'
import { downloadEntriesCSV, printEntries } from './reportUtils'
import { editTxnHref } from '../lib/addDraft'
import { saveTxn, softDelete, undelete } from '../db/ledger'
import type { Txn } from '../db/types'
import { EntryRow } from '../components/EntryRow'
import { AppleDatePicker } from '../components/apple/AppleDatePicker'
import { EntryActionSheet, QuickRenameModal } from '../components/EntryActionSheet'
import { isSystemCategory } from '../components/CategoryNav'
import { fieldsFor, isAttachment, isOwnField, useColumnLabel } from '../components/CustomFields'

type SortField = 'date' | 'category' | 'person' | 'note' | 'amount' | `extra:${string}`
type SortDir = 'asc' | 'desc'

export function Entries() {
  const { t } = useTranslation()
  const [sp, setSp] = useSearchParams()
  const navigate = useNavigate()
  const data = useData()
  const { live, maps, nm, lang, categories, accounts, parties } = data
  const toast = useToast()

  const f = parseFilter(sp)
  const [filterOpen, setFilterOpen] = useState(false)
  const [categorySheetOpen, setCategorySheetOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [singleDeleteTarget, setSingleDeleteTarget] = useState<Txn | null>(null)
  const [actionSheetTxn, setActionSheetTxn] = useState<Txn | null>(null)
  const [renameTarget, setRenameTarget] = useState<Txn | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)

  // Selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Sorting state
  const [sortField, setSortField] = useState<SortField>('date')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  const searchRef = useRef<HTMLInputElement>(null)
  const masterCheckRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (sp.get('focus')) searchRef.current?.focus()
  }, [sp])

  const setF = (next: Filter) => setSp(filterToParams(next))

  // Filtered entries
  const filteredList = useMemo(
    () => applyFilter(live, f, { ...maps, lang }),
    [live, sp.toString(), maps, lang]
  )

  // Show register-specific custom columns only when a single register is selected
  const singleCat = f.cats.length === 1 ? maps.cats.get(f.cats[0]) : undefined
  const extraFields = useMemo(() => {
    if (!singleCat) return []
    return fieldsFor(singleCat, maps.cats).filter((cf) => isOwnField(cf) && !isAttachment(cf))
  }, [singleCat, maps.cats])
  const colLabel = useColumnLabel(extraFields, lang === 'hi')

  // Sorted entries
  const list = useMemo(() => {
    const res = [...filteredList]
    res.sort((a, b) => {
      let diff = 0
      if (sortField === 'date') {
        diff = a.date.localeCompare(b.date)
        if (diff === 0) diff = (a.createdAt || '').localeCompare(b.createdAt || '')
      } else if (sortField === 'amount') {
        diff = a.amount - b.amount
      } else if (sortField === 'category') {
        const cA = a.categoryId ? (nm(maps.cats.get(a.categoryId)) || '') : ''
        const cB = b.categoryId ? (nm(maps.cats.get(b.categoryId)) || '') : ''
        diff = cA.localeCompare(cB)
      } else if (sortField === 'person') {
        const pA = (a.partyId ? maps.parties.get(a.partyId)?.name : '') ?? ''
        const pB = (b.partyId ? maps.parties.get(b.partyId)?.name : '') ?? ''
        diff = pA.localeCompare(pB)
      } else if (sortField === 'note') {
        diff = (a.note || '').localeCompare(b.note || '')
      } else if (sortField.startsWith('extra:')) {
        const fid = sortField.slice(6)
        const va = a.extra?.[fid] ?? ''
        const vb = b.extra?.[fid] ?? ''
        const na = Number(va)
        const nb = Number(vb)
        diff =
          va && vb && Number.isFinite(na) && Number.isFinite(nb)
            ? na - nb
            : va.localeCompare(vb)
      }
      return sortDir === 'asc' ? diff : -diff
    })
    return res
  }, [filteredList, sortField, sortDir, maps, nm])

  const totalIn = list.filter((x) => x.direction === 'in').reduce((s, x) => s + x.amount, 0)
  const totalOut = list.filter((x) => x.direction === 'out').reduce((s, x) => s + x.amount, 0)
  const net = totalIn - totalOut

  const dirBaseList = useMemo(
    () => (f.dir ? applyFilter(live, { ...f, dir: undefined }, { ...maps, lang }) : filteredList),
    [live, f, filteredList, maps, lang]
  )
  const dirInTotal = dirBaseList.filter((x) => x.direction === 'in').reduce((s, x) => s + x.amount, 0)
  const dirOutTotal = dirBaseList.filter((x) => x.direction === 'out').reduce((s, x) => s + x.amount, 0)

  // Multi-selection calculations
  const allSelected = list.length > 0 && list.every((x) => selectedIds.has(x.id))
  const someSelected = list.some((x) => selectedIds.has(x.id))
  const isIndeterminate = someSelected && !allSelected

  useEffect(() => {
    if (masterCheckRef.current) {
      masterCheckRef.current.indeterminate = isIndeterminate
    }
  }, [isIndeterminate])

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(list.map((x) => x.id)))
    }
  }

  const toggleSelect = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectedTxns = useMemo(
    () => live.filter((x) => selectedIds.has(x.id)),
    [live, selectedIds]
  )

  const selectedTotalAmount = useMemo(
    () => selectedTxns.reduce((s, x) => s + x.amount, 0),
    [selectedTxns]
  )

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir(field === 'amount' || field === 'date' ? 'desc' : 'asc')
    }
  }

  // Bulk Delete
  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return
    setIsProcessing(true)
    try {
      for (const id of ids) {
        await softDelete(id)
      }
      setSelectedIds(new Set())
      setDeleteConfirmOpen(false)
      toast({
        text: t('entries.bulkDeleted', { count: ids.length }) || `Moved ${ids.length} entries to Recycle Bin`,
        tone: 'ok',
        undo: async () => {
          for (const id of ids) {
            await undelete(id)
          }
        },
      })
    } finally {
      setIsProcessing(false)
    }
  }

  // Bulk Change Category
  const handleBulkChangeCategory = async (newCategoryId: string) => {
    if (selectedTxns.length === 0) return
    setIsProcessing(true)
    try {
      for (const txn of selectedTxns) {
        await saveTxn({ ...txn, categoryId: newCategoryId })
      }
      const count = selectedTxns.length
      setSelectedIds(new Set())
      setCategorySheetOpen(false)
      toast({
        text: t('entries.bulkCategoryUpdated', { count }) || `Updated category for ${count} entries`,
        tone: 'ok',
      })
    } finally {
      setIsProcessing(false)
    }
  }

  // Row Long Press Action
  const handleRowLongPress = (x: Txn) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      next.add(x.id)
      return next
    })
    setActionSheetTxn(x)
  }

  // Quick Rename Handler
  const handleSaveRename = async (txn: Txn, newNote: string) => {
    await saveTxn({ ...txn, note: newNote.trim() })
    toast({
      text: t('entries.noteUpdated') || 'Entry note updated',
      tone: 'ok',
    })
  }

  // Single Delete Handler
  const handleSingleDelete = async (x: Txn) => {
    setIsProcessing(true)
    try {
      await softDelete(x.id)
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(x.id)
        return next
      })
      toast({
        text: t('entries.movedToBin') || 'Moved entry to Recycle Bin',
        tone: 'ok',
        undo: async () => {
          await undelete(x.id)
        },
      })
    } finally {
      setIsProcessing(false)
    }
  }

  // Removable chips for active filters
  type ActiveChip = {
    label: string
    iconName?: string
    lucideIcon?: React.ComponentType<{ className?: string }>
    remove: () => void
  }
  const chips: ActiveChip[] = []
  if (f.from || f.to) {
    chips.push({
      lucideIcon: Calendar,
      label: `${f.from ? formatDate(f.from, lang) : '…'} – ${f.to ? formatDate(f.to, lang) : '…'}`,
      remove: () => setF({ ...f, from: undefined, to: undefined }),
    })
  }
  if (f.dir) {
    chips.push({
      lucideIcon: f.dir === 'in' ? ArrowDownLeft : ArrowUpRight,
      label: f.dir === 'in' ? (t('act.in') || 'Money In') : (t('act.out') || 'Money Out'),
      remove: () => setF({ ...f, dir: undefined }),
    })
  }
  f.cats.forEach((id) => {
    const c = maps.cats.get(id)
    chips.push({
      iconName: c?.icon,
      label: nm(c),
      remove: () => setF({ ...f, cats: f.cats.filter((x) => x !== id) }),
    })
  })
  f.parties.forEach((id) => {
    const p = maps.parties.get(id)
    chips.push({
      label: p ? p.name.replace(/\s*\([^)]*\)$/, '').trim() : '',
      remove: () => setF({ ...f, parties: f.parties.filter((x) => x !== id) }),
    })
  })
  if (f.min !== undefined || f.max !== undefined) {
    chips.push({
      label: `₹ ${f.min !== undefined ? money(f.min) : '0'} – ${f.max !== undefined ? money(f.max) : '∞'}`,
      remove: () => setF({ ...f, min: undefined, max: undefined }),
    })
  }

  const summary =
    t('entries.summary', {
      count: list.length,
      total: money(f.dir === 'out' ? totalOut : f.dir === 'in' ? totalIn : net),
    }) || `${list.length} entries · Total: ${money(net)}`

  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3 w-3 opacity-30 group-hover:opacity-70 transition-opacity ml-1" />
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#007AFF] ml-1" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#007AFF] ml-1" />
    )
  }

  return (
    <div className="space-y-4 pb-20">
      {/* Top Header Actions */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="apple-large-title text-neutral-900 dark:text-white">
            {t('entries.title') || 'Entries'}
          </h1>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => downloadEntriesCSV(list, data, t)}
            className="apple-press flex h-9 items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 text-xs font-semibold text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-white"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#34C759]" />
            <span>{t('reports.excel') || 'Excel'}</span>
          </button>
          <button
            type="button"
            onClick={() => printEntries(list, data, t, summary)}
            className="apple-press flex h-9 items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 text-xs font-semibold text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-white"
          >
            <Printer className="h-3.5 w-3.5 text-[#007AFF]" />
            <span>{t('reports.pdf') || 'PDF'}</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar: Native Mobile Row + Desktop Unified Row */}
      <div className="flex flex-col md:flex-row md:items-center gap-2">
        {/* Row 1 on Mobile: Search input + Filter button */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 md:flex-initial md:w-80 lg:w-96 min-w-0">
            <TranslitInput
              inputRef={searchRef}
              value={f.q ?? ''}
              onChange={(q) => setF({ ...f, q: q || undefined })}
              placeholder={t('entries.searchPh') || 'Search note, person, register...'}
            />
          </div>

          {/* Direction Toggle on Desktop: immediately to the right of search */}
          <div className="hidden md:flex items-center h-[46px] p-1 bg-black/[0.05] dark:bg-white/[0.08] rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setF({ ...f, dir: undefined })}
              className={`h-full px-3 text-xs font-bold rounded-lg transition-colors ${
                !f.dir
                  ? 'bg-white text-neutral-900 shadow-sm dark:bg-[#2C2C2E] dark:text-white'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {t('filter.both') || 'Both'}
            </button>
            <button
              type="button"
              onClick={() => setF({ ...f, dir: 'in' })}
              className={`h-full px-3 text-xs font-bold rounded-lg transition-colors ${
                f.dir === 'in'
                  ? 'bg-[#34C759] text-white shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              ↓ {t('act.in') || 'Money In'}
            </button>
            <button
              type="button"
              onClick={() => setF({ ...f, dir: 'out' })}
              className={`h-full px-3 text-xs font-bold rounded-lg transition-colors ${
                f.dir === 'out'
                  ? 'bg-[#FF3B30] text-white shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              ↑ {t('act.out') || 'Money Out'}
            </button>
          </div>

          {/* Filter Button on Mobile (visible only on mobile in row 1) - Invariant fixed width */}
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            className={`apple-press md:hidden relative flex h-[46px] w-[96px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors shrink-0 ${
              activeCount(f) > 0
                ? 'bg-[#007AFF] text-white shadow-md'
                : 'border border-black/[0.08] bg-white text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#1C1C1E] dark:text-neutral-200'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span>{t('act.filter') || 'Filter'}</span>
            {activeCount(f) > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF3B30] px-1 text-[10px] font-bold text-white shadow-md ring-2 ring-white dark:ring-[#1C1C1E]">
                {activeCount(f)}
              </span>
            )}
          </button>
        </div>

        {/* Right side controls on Desktop (removed from mobile; mobile uses Filter sheet) */}
        <div className="hidden md:flex items-center justify-end gap-2 shrink-0">
          {/* Quick Date Shortcuts (Today | Week | Month) */}
          <div className="flex items-center h-[46px] p-1 bg-black/[0.05] dark:bg-white/[0.08] rounded-xl shrink-0">
            {(['today', 'week', 'month'] as const).map((p) => {
              const r = periodRange(p)
              const isActive = f.from === r.from && f.to === r.to
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    if (isActive) setF({ ...f, from: undefined, to: undefined })
                    else setF({ ...f, from: r.from, to: r.to })
                  }}
                  className={`h-full px-3 text-xs font-bold rounded-lg transition-colors ${
                    isActive
                      ? 'bg-[#007AFF] text-white shadow-sm'
                      : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                  }`}
                >
                  {t(`period.${p}`) || p}
                </button>
              )
            })}
          </div>

          {/* Filter Button on Desktop - Invariant fixed width to prevent horizontal layout shift */}
          <button
            type="button"
            onClick={() => setFilterOpen(true)}
            className={`apple-press hidden md:flex relative h-[46px] w-[96px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors shrink-0 ${
              activeCount(f) > 0
                ? 'bg-[#007AFF] text-white shadow-md'
                : 'border border-black/[0.08] bg-white text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#1C1C1E] dark:text-neutral-200'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" />
            <span>{t('act.filter') || 'Filter'}</span>
            {activeCount(f) > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FF3B30] px-1 text-[10px] font-bold text-white shadow-md ring-2 ring-white dark:ring-[#1C1C1E]">
                {activeCount(f)}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Filter Badges Strip (Horizontally Scrollable) */}
      {chips.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap py-0.5">
          {chips.map((c, i) => {
            const IconComp = c.lucideIcon
            return (
              <button
                key={i}
                type="button"
                onClick={c.remove}
                className="apple-press inline-flex h-8 items-center gap-1.5 rounded-full bg-[#007AFF]/10 px-3 text-xs font-semibold text-[#007AFF] hover:bg-[#007AFF]/15 shrink-0"
              >
                {IconComp && <IconComp className="h-3.5 w-3.5 shrink-0" />}
                {c.iconName && <AppIcon name={c.iconName} className="h-3.5 w-3.5 shrink-0" />}
                <span>{c.label}</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setF(emptyFilter())}
            className="apple-press ml-1 text-xs font-semibold text-neutral-400 hover:text-neutral-700 shrink-0"
          >
            {t('act.clear') || 'Clear all'}
          </button>
        </div>
      )}

      {/* Summary Total Card */}
      <div className="apple-card flex flex-wrap items-center justify-between gap-2 p-3.5">
        <span className="tabular-numbers text-sm font-bold text-neutral-900 dark:text-white">
          {money(f.dir === 'out' ? totalOut : f.dir === 'in' ? totalIn : net)}
        </span>
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <button
            type="button"
            aria-pressed={f.dir === 'in'}
            onClick={() => setF({ ...f, dir: f.dir === 'in' ? undefined : 'in' })}
            className={`apple-press inline-flex items-center rounded-lg px-2 py-1 tabular-numbers transition-all ${
              f.dir === 'in'
                ? 'bg-[#34C759]/15 text-[#1C7430] ring-1 ring-[#34C759]/30 dark:bg-[#30D158]/20 dark:text-[#30D158]'
                : f.dir === 'out'
                ? 'text-[#1C7430]/55 hover:bg-[#34C759]/10 hover:text-[#1C7430] dark:text-[#30D158]/55 dark:hover:text-[#30D158]'
                : 'text-[#1C7430] hover:bg-[#34C759]/10 dark:text-[#30D158]'
            }`}
          >
            ↓ {money(dirInTotal)}
          </button>
          <span className="text-[#8E8E93] dark:text-[#787880]">·</span>
          <button
            type="button"
            aria-pressed={f.dir === 'out'}
            onClick={() => setF({ ...f, dir: f.dir === 'out' ? undefined : 'out' })}
            className={`apple-press inline-flex items-center rounded-lg px-2 py-1 tabular-numbers transition-all ${
              f.dir === 'out'
                ? 'bg-[#FF3B30]/15 text-[#D70015] ring-1 ring-[#FF3B30]/30 dark:bg-[#FF453A]/20 dark:text-[#FF453A]'
                : f.dir === 'in'
                ? 'text-[#D70015]/55 hover:bg-[#FF3B30]/10 hover:text-[#D70015] dark:text-[#FF453A]/55 dark:hover:text-[#FF453A]'
                : 'text-[#D70015] hover:bg-[#FF3B30]/10 dark:text-[#FF453A]'
            }`}
          >
            ↑ {money(dirOutTotal)}
          </button>
        </div>
      </div>

      {/* Modern Interactive Data Table */}
      {list.length === 0 ? (
        <div className="apple-card p-10">
          <Empty
            icon="Search"
            title={live.length ? t('entries.empty') || 'No entries found' : t('entries.emptyAll') || 'No entries yet'}
            action={
              chips.length ? (
                <Btn tone="ghost" onClick={() => setF(emptyFilter())}>
                  {t('act.clear') || 'Clear Filters'}
                </Btn>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          {/* Mobile Native View (< md screens): iOS Grouped Card List with EntryRow */}
          <div className="md:hidden">
            {/* Mobile Selection Action / Count Bar */}
            {selectedIds.size > 0 && (
              <div className="mb-2 flex items-center justify-between px-1 py-0.5 animate-in fade-in duration-150">
                <span className="text-xs font-bold text-[#007AFF] dark:text-[#0A84FF]">
                  {t('entries.selectedCount', { count: selectedIds.size }) || `${selectedIds.size} selected`}
                  {selectedTotalAmount > 0 && ` · ${money(selectedTotalAmount)}`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="apple-press text-xs font-semibold text-[#007AFF] dark:text-[#0A84FF] hover:underline"
                  >
                    {allSelected ? (t('act.clear') || 'Deselect All') : (t('entries.selectAll') || 'Select All')}
                  </button>
                  <span className="text-neutral-300 dark:text-neutral-600">·</span>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="apple-press text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
                  >
                    {t('act.done') || 'Done'}
                  </button>
                </div>
              </div>
            )}

            <div className="apple-card divide-y divide-black/[0.04] dark:divide-white/[0.06] overflow-hidden shadow-sm">
              {list.map((x) => (
                <EntryRow
                  key={x.id}
                  t={x}
                  showDate
                  selected={selectedIds.has(x.id)}
                  selectionMode={selectedIds.size > 0}
                  onSelect={() => toggleSelect(x.id)}
                  onLongPress={() => handleRowLongPress(x)}
                />
              ))}
            </div>
          </div>

          {/* Desktop View (>= md screens): Full Tabular Data Grid with Sortable Columns */}
          <div className="hidden md:block apple-card overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left">
              <thead>
                <tr className="border-b border-black/[0.08] dark:border-white/[0.08] bg-neutral-50/80 dark:bg-neutral-800/60 text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
                  {/* Master Checkbox */}
                  <th className="w-12 px-4 py-3 text-center">
                    <input
                      ref={masterCheckRef}
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      aria-label={t('entries.selectAll') || 'Select all'}
                      className="h-4 w-4 rounded border-gray-300 text-[#007AFF] focus:ring-[#007AFF] cursor-pointer"
                    />
                  </th>

                  {/* Date Column (Sortable) */}
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSort('date')}
                      className="group flex items-center text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6] hover:text-neutral-900 dark:hover:text-white"
                    >
                      <span>{t('entries.dateCol') || 'Date'}</span>
                      {renderSortIndicator('date')}
                    </button>
                  </th>

                  {/* Type Column */}
                  <th className="px-3 py-3 w-24">
                    {t('entries.typeCol') || 'Type'}
                  </th>

                  {/* Category Column (Sortable) */}
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSort('category')}
                      className="group flex items-center text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6] hover:text-neutral-900 dark:hover:text-white"
                    >
                      <span>{t('entries.catCol') || 'Register'}</span>
                      {renderSortIndicator('category')}
                    </button>
                  </th>

                  {/* Person Column (Sortable) */}
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSort('person')}
                      className="group flex items-center text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6] hover:text-neutral-900 dark:hover:text-white"
                    >
                      <span>{t('add.party') || (lang === 'hi' ? 'व्यक्ति' : 'Person')}</span>
                      {renderSortIndicator('person')}
                    </button>
                  </th>

                  {/* Note Column (Sortable) */}
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleSort('note')}
                      className="group flex items-center text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6] hover:text-neutral-900 dark:hover:text-white"
                    >
                      <span>{t('entries.noteCol') || 'Notes'}</span>
                      {renderSortIndicator('note')}
                    </button>
                  </th>

                  {/* Single-register custom columns */}
                  {extraFields.map((cf) => (
                    <th key={cf.id} className="whitespace-nowrap px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort(`extra:${cf.id}`)}
                        className="group flex items-center text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6] hover:text-neutral-900 dark:hover:text-white"
                      >
                        <span>{colLabel(cf)}</span>
                        {renderSortIndicator(`extra:${cf.id}`)}
                      </button>
                    </th>
                  ))}

                  {/* Amount Column (Sortable) */}
                  <th className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('amount')}
                      className="group ml-auto flex items-center text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6] hover:text-neutral-900 dark:hover:text-white"
                    >
                      <span>{t('entries.amountCol') || 'Amount'}</span>
                      {renderSortIndicator('amount')}
                    </button>
                  </th>

                  {/* Action Column */}
                  <th className="w-20 px-4 py-3 text-right">
                    {t('entries.actionsCol') || 'Action'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.04] dark:divide-white/[0.06] text-sm">
                {list.map((x) => {
                  const isSelected = selectedIds.has(x.id)
                  const c = x.categoryId ? maps.cats.get(x.categoryId) : undefined
                  const p = x.partyId ? maps.parties.get(x.partyId) : undefined
                  const title = nm(c) || t('misc.noCategory') || 'No register'
                  const editHref = editTxnHref(x)

                  return (
                    <tr
                      key={x.id}
                      onClick={() => toggleSelect(x.id)}
                      className={`group cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#007AFF]/[0.08] dark:bg-[#007AFF]/20 hover:bg-[#007AFF]/[0.12]'
                          : 'hover:bg-neutral-50/70 dark:hover:bg-[#2C2C2E]/60'
                      }`}
                    >
                      {/* Selection Checkbox Cell */}
                      <td
                        className="px-4 py-3 text-center"
                        onClick={(e) => toggleSelect(x.id, e)}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}} // Handled by onClick
                          aria-label={`Select entry ${title}`}
                          className="h-4 w-4 rounded border-gray-300 text-[#007AFF] focus:ring-[#007AFF] cursor-pointer"
                        />
                      </td>

                      {/* Date */}
                      <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap text-neutral-600 dark:text-neutral-400">
                        {formatDate(x.date, lang)}
                      </td>

                      {/* Direction Badge */}
                      <td className="px-3 py-3 whitespace-nowrap">
                        {x.direction === 'in' ? (
                          <span className="inline-flex items-center rounded-md bg-green-500/10 px-2 py-0.5 text-xs font-bold text-[#1C7430] dark:text-[#30D158]">
                            ↓ {t('act.in') || 'Money In'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-red-500/10 px-2 py-0.5 text-xs font-bold text-[#D70015] dark:text-[#FF453A]">
                            ↑ {t('act.out') || 'Money Out'}
                          </span>
                        )}
                      </td>

                      {/* Category */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="block font-semibold text-neutral-900 dark:text-white truncate max-w-[160px]">
                          {title}
                        </span>
                      </td>

                      {/* Person */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        {p ? (
                          <span className="inline-flex items-center text-xs font-semibold text-amber-800 dark:text-amber-400 bg-amber-500/10 rounded px-2 py-0.5">
                            {p.name.replace(/\s*\([^)]*\)$/, '').trim()}
                          </span>
                        ) : (
                          <span className="text-xs text-neutral-400">—</span>
                        )}
                      </td>

                      {/* Note / Details */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5 max-w-[280px]">
                          {x.note ? (
                            <span className="truncate text-xs font-medium text-neutral-800 dark:text-neutral-200">
                              {x.note}
                            </span>
                          ) : !x.photoId ? (
                            <span className="text-xs text-neutral-400">—</span>
                          ) : null}
                          {x.photoId && (
                            <Paperclip className="h-3 w-3 shrink-0 text-[#8E8E93] dark:text-[#A1A1A6]" />
                          )}
                        </div>
                      </td>

                      {/* Single-register custom columns */}
                      {extraFields.map((cf) => {
                        const raw = x.extra?.[cf.id]
                        const display =
                          cf.type === 'money' && raw
                            ? (() => {
                                const n = Number(raw)
                                return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN')}` : `₹${raw}`
                              })()
                            : raw || '—'
                        return (
                          <td
                            key={cf.id}
                            className={`whitespace-nowrap px-4 py-3 text-xs text-neutral-700 dark:text-neutral-200 ${
                              cf.type === 'money' ? 'tabular-numbers font-medium' : ''
                            }`}
                          >
                            {display}
                          </td>
                        )
                      })}

                      {/* Amount */}
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Money
                          paise={x.amount}
                          tone={x.direction === 'in' ? 'in' : 'out'}
                          arrow
                          size="sm"
                        />
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            href={editHref}
                            className="apple-press inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-[#2C2C2E] text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white shadow-sm"
                            title={t('entries.edit') || 'Edit'}
                          >
                            <Pencil className="h-3 w-3" />
                          </Link>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSingleDeleteTarget(x)
                            }}
                            className="apple-press inline-flex h-7 w-7 items-center justify-center rounded-lg border border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-[#2C2C2E] text-neutral-600 hover:text-[#FF3B30] hover:border-rose-500/30 dark:text-neutral-300 dark:hover:text-[#FF453A] shadow-sm"
                            title={t('act.delete') || 'Delete'}
                            aria-label={t('act.delete') || 'Delete'}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      {/* Bulk Action Floating Toolbar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 sm:gap-3 px-3 sm:px-6 py-2 sm:py-3 rounded-2xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-xl border border-black/10 dark:border-white/10 shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-200 max-w-[95vw]">
          <div className="flex items-center gap-1.5 sm:gap-2 pr-2 border-r border-black/10 dark:border-white/10 text-xs sm:text-sm font-bold text-neutral-900 dark:text-white whitespace-nowrap">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#007AFF] text-[10px] text-white">
              {selectedIds.size}
            </span>
            <span className="hidden xs:inline">{money(selectedTotalAmount)}</span>
          </div>

          {/* Quick Rename (when exactly 1 selected) */}
          {selectedTxns.length === 1 && (
            <button
              type="button"
              onClick={() => setRenameTarget(selectedTxns[0])}
              disabled={isProcessing}
              className="apple-press flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-xs font-semibold text-neutral-800 dark:text-neutral-200"
              title={t('act.rename') || 'Rename'}
            >
              <Pencil className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              <span className="hidden sm:inline">{t('act.rename') || 'Rename'}</span>
            </button>
          )}

          {/* Change Category Action */}
          <button
            type="button"
            onClick={() => setCategorySheetOpen(true)}
            disabled={isProcessing}
            className="apple-press flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-xs font-semibold text-neutral-800 dark:text-neutral-200"
          >
            <FolderInput className="h-3.5 w-3.5 text-[#007AFF]" />
            <span className="hidden sm:inline">{t('entries.changeCategory') || 'Change Register'}</span>
          </button>

          {/* Export Selected to CSV */}
          <button
            type="button"
            onClick={() => downloadEntriesCSV(selectedTxns, data, t, 'selected-entries')}
            disabled={isProcessing}
            className="apple-press flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-xs font-semibold text-neutral-800 dark:text-neutral-200"
            title="Export Selected to Excel/CSV"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#34C759]" />
            <span className="hidden md:inline">Excel</span>
          </button>

          {/* Export Selected to PDF */}
          <button
            type="button"
            onClick={() => printEntries(selectedTxns, data, t, `${selectedTxns.length} entries selected`)}
            disabled={isProcessing}
            className="apple-press flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-xs font-semibold text-neutral-800 dark:text-neutral-200"
            title="Export Selected to PDF"
          >
            <Printer className="h-3.5 w-3.5 text-[#007AFF]" />
            <span className="hidden md:inline">PDF</span>
          </button>

          {/* Delete Action (Moves to Bin) */}
          <button
            type="button"
            onClick={() => setDeleteConfirmOpen(true)}
            disabled={isProcessing}
            className="apple-press flex items-center justify-center p-2 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/50 text-[#FF3B30] transition-colors"
            title={t('entries.bulkDelete', { count: selectedIds.size }) || `Delete (${selectedIds.size})`}
            aria-label={t('entries.bulkDelete', { count: selectedIds.size }) || `Delete (${selectedIds.size})`}
          >
            <Trash2 className="h-4 w-4" />
          </button>

          {/* Cancel / Deselect */}
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="apple-press p-1.5 rounded-xl text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
            title={t('entries.clearSelection') || 'Cancel'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Bulk Delete Confirmation Dialog */}
      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="apple-card w-full max-w-sm p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-[#FF3B30] dark:bg-red-950/50">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  {t('entries.bulkDelete', { count: selectedIds.size }) || `Delete ${selectedIds.size} Entries`}
                </h3>
                <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                  {t('entries.bulkDeleteConfirm', { count: selectedIds.size }) ||
                    `Move ${selectedIds.size} entries to Recycle Bin? They can be restored within 30 days.`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <Btn tone="ghost" onClick={() => setDeleteConfirmOpen(false)} disabled={isProcessing}>
                {t('entries.clearSelection') || 'Cancel'}
              </Btn>
              <Btn tone="danger" onClick={handleBulkDelete} disabled={isProcessing}>
                {t('entries.bulkDelete', { count: selectedIds.size }) || 'Delete'}
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Single Delete Confirmation Dialog */}
      {singleDeleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="apple-card w-full max-w-sm p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-[#FF3B30] dark:bg-red-950/50">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  {t('entries.deleteEntry') || 'Delete Entry'}
                </h3>
                <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                  {t('entries.deleteConfirm') || 'Move this entry to Recycle Bin? It can be restored within 30 days.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <Btn tone="ghost" onClick={() => setSingleDeleteTarget(null)} disabled={isProcessing}>
                {t('act.cancel') || 'Cancel'}
              </Btn>
              <Btn
                tone="danger"
                onClick={async () => {
                  if (!singleDeleteTarget) return
                  const id = singleDeleteTarget.id
                  setSingleDeleteTarget(null)
                  try {
                    await softDelete(id)
                    toast({
                      text: t('entries.movedToBin') || 'Moved entry to Recycle Bin',
                      tone: 'ok',
                      undo: async () => {
                        await undelete(id)
                      },
                    })
                  } catch (err) {
                    console.error(err)
                    toast({ text: 'Error deleting entry', tone: 'info' })
                  }
                }}
                disabled={isProcessing}
              >
                {t('act.delete') || 'Delete'}
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Change Category Sheet */}
      <BulkCategorySheet
        open={categorySheetOpen}
        onClose={() => setCategorySheetOpen(false)}
        onSelect={handleBulkChangeCategory}
        categories={categories}
        nm={nm}
      />

      {/* Advanced Filter Bottom Sheet */}
      <FilterSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        value={f}
        onApply={(nf) => {
          setF(nf)
          setFilterOpen(false)
        }}
        ctx={{
          categories,
          accounts,
          parties,
          nm,
          maxAmountPaise: live.reduce((m, x) => Math.max(m, x.amount), 0),
          count: (nf) => applyFilter(live, nf, { ...maps, lang }).length,
        }}
      />

      {/* Long Press Action Sheet */}
      <EntryActionSheet
        open={Boolean(actionSheetTxn)}
        txn={actionSheetTxn}
        onClose={() => setActionSheetTxn(null)}
        onEdit={(txn) => {
          setActionSheetTxn(null)
          navigate(editTxnHref(txn))
        }}
        onRename={(txn) => {
          setActionSheetTxn(null)
          setRenameTarget(txn)
        }}
        onChangeCategory={(txn) => {
          setActionSheetTxn(null)
          setSelectedIds(new Set([txn.id]))
          setCategorySheetOpen(true)
        }}
        onSelectMultiple={() => {
          setActionSheetTxn(null)
          // Row remains selected in selectedIds, allowing user to tap more rows
        }}
        onDelete={async (txn) => {
          setActionSheetTxn(null)
          await handleSingleDelete(txn)
        }}
      />

      {/* Quick Rename Modal */}
      <QuickRenameModal
        open={Boolean(renameTarget)}
        txn={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSave={handleSaveRename}
      />
    </div>
  )
}

function BulkCategorySheet({
  open,
  onClose,
  onSelect,
  categories,
  nm,
}: {
  open: boolean
  onClose: () => void
  onSelect: (categoryId: string) => void
  categories: ReturnType<typeof useData>['categories']
  nm: ReturnType<typeof useData>['nm']
}) {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState<'in' | 'out'>('out')
  const availableCategories = categories.filter((c) => !c.deletedAt && !c.hidden && !isSystemCategory(c) && c.direction === activeTab)

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('entries.chooseNewCategory') || 'Choose register for selected entries'}
    >
      <div className="space-y-4">
        {/* Direction Switch */}
        <div className="flex rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
          <button
            type="button"
            onClick={() => setActiveTab('out')}
            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
              activeTab === 'out'
                ? 'bg-white text-[#D70015] shadow-sm dark:bg-[#2C2C2E] dark:text-[#FF453A]'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            ↑ {t('act.out') || 'Money Out'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('in')}
            className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
              activeTab === 'in'
                ? 'bg-white text-[#1C7430] shadow-sm dark:bg-[#2C2C2E] dark:text-[#30D158]'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            ↓ {t('act.in') || 'Money In'}
          </button>
        </div>

        {/* Categories Grid */}
        <div className="grid grid-cols-2 gap-2 max-h-[50vh] overflow-y-auto pr-1">
          {availableCategories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelect(c.id)}
              className="apple-press flex items-center gap-2.5 p-3 rounded-xl border border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#2C2C2E] text-left hover:border-[#007AFF] transition-all"
            >
              <CatIcon icon={c.icon} color={c.color} size="sm" />
              <span className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                {nm(c)}
              </span>
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

function FilterSheet({
  open,
  onClose,
  value,
  onApply,
  ctx,
}: {
  open: boolean
  onClose: () => void
  value: Filter
  onApply: (f: Filter) => void
  ctx: {
    categories: ReturnType<typeof useData>['categories']
    accounts: ReturnType<typeof useData>['accounts']
    parties: ReturnType<typeof useData>['parties']
    nm: ReturnType<typeof useData>['nm']
    maxAmountPaise: number
    count: (f: Filter) => number
  }
}) {
  const { t } = useTranslation()
  const [f, setF] = useState<Filter>(value)
  const [contactQ, setContactQ] = useState('')
  const [section, setSection] = useState<'type' | 'date' | 'register' | 'person' | 'amount'>('type')

  useEffect(() => {
    if (open) {
      setF(value)
      setContactQ('')
      setSection('type')
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k: 'cats' | 'parties', id: string) =>
    setF({
      ...f,
      [k]: f[k].includes(id) ? f[k].filter((x) => x !== id) : [...f[k], id],
    })

  const quick = (['toDate', 'today', 'week', 'month', 'lastMonth'] as const).map((p) => ({
    p,
    r: periodRange(p),
  }))
  const registers = ctx.categories.filter((c) => !c.hidden && !isSystemCategory(c) && (!f.dir || c.direction === f.dir))
  const filteredParties = useMemo(() => {
    const q = contactQ.trim()
    const list = [...ctx.parties].sort((a, b) => a.name.localeCompare(b.name))
    if (!q) return list
    return list.filter((p) => matches(`${p.name} ${p.nameAlt || ''} ${p.phone || ''}`, q))
  }, [ctx.parties, contactQ])

  const sections: {
    key: 'type' | 'date' | 'register' | 'person' | 'amount'
    label: string
    count: number
  }[] = [
    { key: 'type', label: t('filter.direction') || 'Type', count: f.dir ? 1 : 0 },
    { key: 'date', label: t('filter.dateRange') || 'Date', count: f.from || f.to ? 1 : 0 },
    { key: 'register', label: t('filter.category') || 'Register', count: f.cats.length },
    { key: 'person', label: t('filter.party') || 'Person', count: f.parties.length },
    {
      key: 'amount',
      label: t('filter.amount') || 'Amount',
      count: f.min !== undefined || f.max !== undefined ? 1 : 0,
    },
  ]

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('filter.title') || 'Filter Entries'}
      widthCls="md:w-[640px]"
      footer={
        <div className="grid grid-cols-[auto_1fr] gap-2.5">
          <Btn tone="ghost" onClick={() => setF(emptyFilter())}>
            {t('act.clear') || 'Clear'}
          </Btn>
          <Btn tone="blue" onClick={() => onApply(f)}>
            {t('act.apply') || 'Apply'} ({ctx.count(f)})
          </Btn>
        </div>
      }
    >
      <div className="flex min-h-[340px] items-stretch gap-3 sm:gap-4">
        {/* Left Column: Filter Categories */}
        <nav
          aria-label="Filter categories"
          className="max-h-[420px] w-[116px] shrink-0 space-y-1 overflow-y-auto overscroll-contain border-r border-black/[0.07] pr-2.5 dark:border-white/[0.08] sm:w-[144px] sm:pr-3"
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

        {/* Right Column: Active Filter Details */}
        <div className="max-h-[420px] min-w-0 flex-1 overflow-y-auto overscroll-contain pr-1">
          {section === 'type' && (
            <Field label={t('filter.direction') || 'Type'}>
              <div className="flex flex-wrap gap-1.5">
                <Chip active={!f.dir} onClick={() => setF({ ...f, dir: undefined })}>
                  {t('filter.both') || 'All'}
                </Chip>
                <Chip
                  active={f.dir === 'in'}
                  color="#34C759"
                  onClick={() => setF({ ...f, dir: 'in' })}
                >
                  ↓ {t('act.in') || 'Money In'}
                </Chip>
                <Chip
                  active={f.dir === 'out'}
                  color="#FF3B30"
                  onClick={() => setF({ ...f, dir: 'out' })}
                >
                  ↑ {t('act.out') || 'Money Out'}
                </Chip>
              </div>
            </Field>
          )}

          {section === 'date' && (
            <Field label={t('filter.dateRange') || 'Date Range'}>
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {quick.map(({ p, r }) => (
                  <Chip
                    key={p}
                    active={f.from === r.from && f.to === r.to}
                    onClick={() => setF({ ...f, from: r.from, to: r.to })}
                  >
                    {t(`period.${p}`) || p}
                  </Chip>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <AppleDatePicker
                  ariaLabel={t('period.from')}
                  value={f.from ?? ''}
                  max={f.to}
                  onChange={(v) => setF({ ...f, from: v || undefined })}
                />
                <AppleDatePicker
                  ariaLabel={t('period.to')}
                  value={f.to ?? ''}
                  min={f.from}
                  onChange={(v) => setF({ ...f, to: v || undefined })}
                />
              </div>
            </Field>
          )}

          {section === 'register' && (
            <Field label={t('filter.category') || 'Registers'}>
              <div className="flex flex-wrap gap-1.5">
                {registers
                  .map((c) => (
                    <Chip
                      key={c.id}
                      active={f.cats.includes(c.id)}
                      onClick={() => toggle('cats', c.id)}
                    >
                      <AppIcon name={c.icon} className="h-3.5 w-3.5 shrink-0" />
                      <span>{ctx.nm(c)}</span>
                    </Chip>
                  ))}
              </div>
            </Field>
          )}

          {section === 'person' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
                  {t('filter.party') || 'Person'}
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
                    className="apple-press text-[11px] font-semibold text-[#007AFF] hover:underline dark:text-[#0A84FF]"
                  >
                    {t('act.clear') || 'Clear'}
                  </button>
                )}
              </div>

              {/* Search Contacts */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8E8E93]" />
                <input
                  type="search"
                  value={contactQ}
                  onChange={(e) => setContactQ(e.target.value)}
                  placeholder={t('party.searchPh') || 'Search contacts…'}
                  aria-label={t('party.searchPh') || 'Search contacts'}
                  className="h-10 w-full rounded-xl border border-black/[0.08] bg-neutral-50 pl-8 pr-7 text-base font-medium text-neutral-900 placeholder-[#8E8E93] outline-none transition-colors focus:border-[#007AFF] focus:bg-white dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-white dark:focus:border-[#0A84FF] sm:h-9 sm:text-xs"
                />
                {contactQ && (
                  <button
                    type="button"
                    onClick={() => setContactQ('')}
                    aria-label={t('act.clear') || 'Clear search'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Multiselect Contacts List */}
              <div className="max-h-[260px] divide-y divide-black/[0.05] overflow-y-auto overscroll-contain rounded-2xl border border-black/[0.08] bg-white dark:divide-white/[0.06] dark:border-white/[0.1] dark:bg-[#1C1C1E] sm:max-h-[320px]">
                {filteredParties.length === 0 ? (
                  <div className="px-3 py-8 text-center text-xs text-[#8E8E93] dark:text-[#A1A1A6]">
                    {ctx.parties.length === 0 ? 'No contacts yet' : 'No matching contacts'}
                  </div>
                ) : (
                  filteredParties.map((p) => {
                    const selected = f.parties.includes(p.id)
                    const cleanName = p.name.replace(/\s*\([^)]*\)$/, '').trim()
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggle('parties', p.id)}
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
            <PriceRangeFilter
              label={t('filter.amount') || 'Amount Range'}
              minPh={t('filter.min') || 'Min ₹'}
              maxPh={t('filter.max') || 'Max ₹'}
              minPaise={f.min}
              maxPaise={f.max}
              maxAmountPaise={ctx.maxAmountPaise}
              onChange={(min, max) => setF({ ...f, min, max })}
            />
          )}
        </div>
      </div>
    </Sheet>
  )
}

/** Draggable dual-thumb price range slider synced with Min / Max rupee inputs. */
function PriceRangeFilter({
  label,
  minPh,
  maxPh,
  minPaise,
  maxPaise,
  maxAmountPaise,
  onChange,
}: {
  label: string
  minPh: string
  maxPh: string
  minPaise?: number
  maxPaise?: number
  maxAmountPaise: number
  onChange: (min?: number, max?: number) => void
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const activeThumbRef = useRef<'min' | 'max' | null>(null)

  const rawMaxR = Math.max(10_000, Math.ceil(maxAmountPaise / 100))
  const stepR = rawMaxR <= 5_000 ? 50 : rawMaxR <= 50_000 ? 500 : rawMaxR <= 200_000 ? 1_000 : 5_000
  const ceilR = Math.ceil(rawMaxR / stepR) * stepR

  const minR = minPaise !== undefined ? Math.max(0, Math.min(ceilR, Math.round(minPaise / 100))) : 0
  const maxR = maxPaise !== undefined ? Math.max(minR, Math.min(ceilR, Math.round(maxPaise / 100))) : ceilR

  const minPct = (minR / ceilR) * 100
  const maxPct = (maxR / ceilR) * 100

  const snapFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return 0
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return Math.round((ratio * ceilR) / stepR) * stepR
  }

  const commit = (nextMinR: number, nextMaxR: number) => {
    onChange(nextMinR > 0 ? nextMinR * 100 : undefined, nextMaxR < ceilR ? nextMaxR * 100 : undefined)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const snapped = snapFromClientX(e.clientX)
    const distMin = Math.abs(snapped - minR)
    const distMax = Math.abs(snapped - maxR)
    const thumb: 'min' | 'max' =
      distMin < distMax ? 'min' : distMax < distMin ? 'max' : snapped >= maxR ? 'max' : 'min'
    activeThumbRef.current = thumb
    if (thumb === 'min') commit(Math.min(snapped, maxR), maxR)
    else commit(minR, Math.max(snapped, minR))
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activeThumbRef.current) return
    const snapped = snapFromClientX(e.clientX)
    if (activeThumbRef.current === 'min') {
      commit(Math.min(snapped, maxR), maxR)
    } else {
      commit(minR, Math.max(snapped, minR))
    }
  }

  const onPointerUp = () => {
    activeThumbRef.current = null
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">{label}</span>
        <span className="tabular-numbers text-[11px] font-bold text-[#007AFF] dark:text-[#0A84FF]">
          {money(minR * 100)} – {money(maxR * 100)}
          {maxPaise === undefined ? '+' : ''}
        </span>
      </div>

      {/* Draggable Dual-Thumb Slider */}
      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="relative flex h-7 w-full cursor-pointer touch-none select-none items-center"
        aria-label={label}
      >
        <div className="h-1.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-700" />
        <div
          className="absolute h-1.5 rounded-full bg-[#007AFF] dark:bg-[#0A84FF]"
          style={{ left: `${minPct}%`, right: `${100 - maxPct}%` }}
        />
        <div
          role="slider"
          aria-label={minPh}
          aria-valuemin={0}
          aria-valuemax={maxR}
          aria-valuenow={minR}
          className="absolute h-5 w-5 -translate-x-1/2 rounded-full border-2 border-[#007AFF] bg-white shadow-md transition-transform active:scale-110 dark:border-[#0A84FF]"
          style={{ left: `${minPct}%` }}
        />
        <div
          role="slider"
          aria-label={maxPh}
          aria-valuemin={minR}
          aria-valuemax={ceilR}
          aria-valuenow={maxR}
          className="absolute h-5 w-5 -translate-x-1/2 rounded-full border-2 border-[#007AFF] bg-white shadow-md transition-transform active:scale-110 dark:border-[#0A84FF]"
          style={{ left: `${maxPct}%` }}
        />
      </div>

      {/* Exact Min / Max Inputs */}
      <div className="grid grid-cols-2 gap-2">
        <input
          className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
          inputMode="numeric"
          placeholder={minPh}
          value={minPaise !== undefined ? minPaise / 100 : ''}
          onChange={(e) =>
            onChange(e.target.value ? rupeesToPaise(e.target.value) : undefined, maxPaise)
          }
        />
        <input
          className={`${inputCls} h-10 text-sm sm:h-9 sm:text-xs`}
          inputMode="numeric"
          placeholder={maxPh}
          value={maxPaise !== undefined ? maxPaise / 100 : ''}
          onChange={(e) =>
            onChange(minPaise, e.target.value ? rupeesToPaise(e.target.value) : undefined)
          }
        />
      </div>
    </div>
  )
}
