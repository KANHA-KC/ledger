'use client'

import { useState, useEffect, useRef } from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from '../lib/navigation'
import { Plus, Edit3, Trash2, Check, ChevronRight, AlertTriangle, Search } from 'lucide-react'
import { filterHref } from '../lib/filters'
import { db, uuid } from '../db/db'
import { saveTxn, softDeleteCategory, undeleteCategory } from '../db/ledger'
import { markDirty } from '../lib/sync'
import type { Category, Direction } from '../db/types'
import { useData, useToast } from '../store'
import { hasDevanagari, toDevanagari, toRoman } from '../lib/translit'
import { Btn, CatIcon, Chip, Confirm, Sheet } from '../components/ui'
import { FieldsEditor, formBoxCls, formLabelCls, withHindiLabels } from '../components/CustomFields'
import { AppleSegmentedControl } from '../components/apple/AppleSegmentedControl'
import { TranslitInput } from '../components/TranslitInput'
import { AppIcon } from '../components/AppIcon'
import { isSystemCategory } from '../components/CategoryNav'
import { pickInAddDraft, resolveEditToken } from '../lib/addDraft'
import { useRouter } from 'next/navigation'

export function Categories() {
  const [edit, setEdit] = useState<Category | 'new' | null>(null)
  const { t, i18n } = useTranslation()
  const [sp] = useSearchParams()
  const { categories, nm, business, txns, access } = useData()
  const toast = useToast()
  const initialDir = sp?.get('dir') === 'in' ? 'in' : sp?.get('dir') === 'out' ? 'out' : 'all'
  const [dir, setDir] = useState<'all' | Direction>(initialDir)
  const router = useRouter()
  // Opened from the add-entry screen to create a register or change its fields: return there when done.
  const fromAdd = useRef(sp?.get('from') === 'add' && (sp?.get('add') === '1' || !!sp?.get('e') || !!sp?.get('edit'))).current

  useEffect(() => {
    const d = sp?.get('dir')
    if (d === 'in' || d === 'out') {
      setDir(d)
    }
    if (sp?.get('add') === '1' && access.isAdmin) setEdit('new') // opened from "Add register" in the menu
    const editId = resolveEditToken('cat', sp?.get('e') ?? null) ?? sp?.get('edit') // opened from "Add or change fields" in the entry form
    const found = editId ? categories.find((c) => c.id === editId) : undefined
    const target = found && access.canEditFields(found.id) ? found : undefined
    if (target) {
      setDir(target.direction)
      setEdit(target)
    }
    // Drop ?add / ?edit once handled, so the sheet doesn't reopen later (e.g. after adding a category).
    if (sp?.get('add') || target) {
      const next = new URLSearchParams(sp.toString())
      next.delete('add')
      next.delete('edit')
      const q = next.toString()
      window.history.replaceState(null, '', `${window.location.pathname}${q ? `?${q}` : ''}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp, categories.length])
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null)
  const [switchSheetCat, setSwitchSheetCat] = useState<Category | null>(null)
  const [selectedSwitchCat, setSelectedSwitchCat] = useState<Category | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [search, setSearch] = useState('')

  const list = categories.filter((c) => !isSystemCategory(c) && (dir === 'all' || c.direction === dir))
  const query = search.trim().toLowerCase()
  const queryDeva = hasDevanagari(query) ? query : toDevanagari(query).toLowerCase()

  const filteredList = query
    ? list.filter((c) => {
        const nameEn = (c.name_en || '').toLowerCase()
        const nameHi = (c.name_hi || '').toLowerCase()
        const nameCurr = (nm(c) || '').toLowerCase()
        return (
          nameEn.includes(query) ||
          nameHi.includes(query) ||
          nameHi.includes(queryDeva) ||
          nameCurr.includes(query)
        )
      })
    : list

  const displayItems = filteredList

  const count = (id: string) => txns.filter((x) => x.categoryId === id && !x.deletedAt).length

  const handleRequestDelete = (c: Category) => {
    const cCount = count(c.id)
    if (cCount === 0) {
      setDeleteTarget(c)
    } else {
      setSwitchSheetCat(c)
      setSelectedSwitchCat(null)
    }
  }

  const handleConfirmEmptyDelete = async () => {
    if (!deleteTarget) return
    const cat = deleteTarget
    setDeleteTarget(null)
    try {
      await softDeleteCategory(cat.id)
      toast({
        text: t('cat.movedToBin') || `"${nm(cat)}" moved to Recycle Bin`,
        tone: 'ok',
        undo: () => undeleteCategory(cat.id),
      })
    } catch (err) {
      console.error(err)
      toast({ text: 'Error moving register to bin', tone: 'info' })
    }
  }

  const handleConfirmSwitchAndDelete = async () => {
    if (!switchSheetCat || !selectedSwitchCat) return
    setIsProcessing(true)
    try {
      const from = switchSheetCat
      const to = selectedSwitchCat
      const affected = txns.filter((x) => x.categoryId === from.id && !x.deletedAt)
      for (const x of affected) {
        await saveTxn({ ...x, categoryId: to.id })
      }
      await softDeleteCategory(from.id)
      setSwitchSheetCat(null)
      setSelectedSwitchCat(null)
      toast({
        text:
          t('cat.switchAndDeleted', {
            target: nm(to),
            name: nm(from),
          }) || `Moved entries to "${nm(to)}" and moved "${nm(from)}" to Recycle Bin`,
        tone: 'ok',
        undo: () => undeleteCategory(from.id),
      })
    } catch (err) {
      console.error(err)
      toast({ text: 'Error moving register to bin', tone: 'info' })
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Title & Add Category Button */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="apple-large-title text-neutral-900 dark:text-white">
            {t('cat.title') || 'Registers'}
          </h1>
          <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
            {access.isAdmin ? 'Organize your Money In and Money Out categories' : 'Registers shared with you'}
          </p>
        </div>
        <div className={access.isAdmin ? 'flex items-center gap-2' : 'hidden'}>
          <button
            type="button"
            onClick={() => setEdit('new')}
            className="apple-press flex h-9 items-center gap-1.5 rounded-full bg-[#007AFF] px-3.5 text-xs font-bold text-white shadow-sm hover:bg-[#0071E3]"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>{t('cat.new') || 'New Register'}</span>
          </button>
        </div>
      </div>

      {/* Controls Bar: Search Bar on Left (like in Entries page) & Segmented Direction Picker on Right */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        {/* Search Bar on the Left */}
        <div className="relative w-full sm:w-72">
          <TranslitInput
            value={search}
            onChange={setSearch}
            placeholder={t('cat.searchPh') || 'Search registers…'}
          />
        </div>

        {/* Segmented Direction Picker on the Right */}
        <div className="w-full sm:w-auto sm:shrink-0">
          <AppleSegmentedControl
            size="lg"
            className="sm:w-auto [&>button]:sm:flex-none [&>button]:sm:px-4"
            value={dir}
            onChange={(d) => {
              setDir(d)
              setSearch('')
            }}
            options={[
              { value: 'all', label: i18n.language === 'hi' ? 'सभी' : 'All' },
              { value: 'in', label: `↓ ${t('cat.in') || 'Money In'}` },
              { value: 'out', label: `↑ ${t('cat.out') || 'Money Out'}` },
            ]}
          />
        </div>
      </div>

      {/* Register Cards Grid */}
      {displayItems.length === 0 ? (
        <div className="apple-card overflow-hidden">
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-neutral-100 dark:bg-[#2C2C2E] text-neutral-400 mb-3">
              <Search className="h-6 w-6 stroke-[1.75]" />
            </div>
            <h3 className="apple-headline text-neutral-800 dark:text-neutral-200">
              {t('cat.noResults') || 'No registers found'}
            </h3>
            <p className="mt-1 text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
              {search
                ? `No category matching "${search}"${dir === 'all' ? '' : ` in ${dir === 'in' ? 'Money In' : 'Money Out'}`}`
                : 'No registers in this section yet'}
            </p>
            {!search && access.isAdmin && (
              <button
                type="button"
                onClick={() => setEdit('new')}
                className="apple-press mt-3 rounded-lg bg-[#007AFF] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#0066D6]"
              >
                + {t('cat.new')}
              </button>
            )}
            {search && dir !== 'all' && (() => {
              const otherDir = dir === 'in' ? 'out' : 'in'
              const otherMatches = categories.filter(
                (c) =>
                  c.direction === otherDir &&
                  ((c.name_en || '').toLowerCase().includes(query) ||
                    (c.name_hi || '').toLowerCase().includes(query) ||
                    (c.name_hi || '').toLowerCase().includes(queryDeva) ||
                    (nm(c) || '').toLowerCase().includes(query))
              )
              return (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  {otherMatches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDir(otherDir)}
                      className="apple-press rounded-lg bg-[#007AFF] px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#0066D6]"
                    >
                      Switch to {otherDir === 'in' ? (t('cat.in') || 'Money In') : (t('cat.out') || 'Money Out')} ({otherMatches.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="apple-press rounded-lg border border-black/[0.08] dark:border-white/10 bg-white dark:bg-[#2C2C2E] px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50"
                  >
                    {t('act.clearSearch') || 'Clear search'}
                  </button>
                </div>
              )
            })()}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {displayItems.map((c) => {
            const isIn = c.direction === 'in'
            return (
              <div
                key={c.id}
                className="apple-card group flex flex-col justify-between gap-2.5 p-3.5 transition-all hover:shadow-md"
              >
                <Link
                  href={filterHref({ cats: [c.id], dir: c.direction })}
                  className="apple-press flex min-w-0 items-center gap-3 text-left"
                >
                  <CatIcon icon={c.icon === '🛒' && c.key !== 'bikri' ? '📚' : c.icon} color={c.color} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-neutral-900 transition-colors group-hover:text-[#007AFF] dark:text-white dark:group-hover:text-[#0A84FF]">
                      {nm(c)}
                    </div>
                    <div className="truncate text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                      {c.name_en === nm(c) ? c.name_hi : c.name_en}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300 opacity-60 transition-all group-hover:translate-x-0.5 group-hover:opacity-100 dark:text-neutral-600 dark:group-hover:text-neutral-400" />
                </Link>

                <div className="flex items-center justify-between gap-2 border-t border-black/[0.05] pt-2 dark:border-white/[0.06]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                        isIn
                          ? 'bg-green-500/10 text-[#1C7430] dark:text-[#30D158]'
                          : 'bg-red-500/10 text-[#D70015] dark:text-[#FF453A]'
                      }`}
                    >
                      {isIn ? `↓ ${t('cat.in') || 'Money In'}` : `↑ ${t('cat.out') || 'Money Out'}`}
                    </span>
                    <span className="truncate text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                      {count(c.id)} {i18n.language === 'hi' ? 'एंट्री' : 'entries'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {access.canEditFields(c.id) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setEdit(c)
                        }}
                        className="apple-press flex h-7 w-7 items-center justify-center rounded-full text-[#8E8E93] hover:bg-black/5 hover:text-neutral-900 dark:text-[#A1A1A6] dark:hover:bg-white/10 dark:hover:text-white"
                        aria-label={t('act.edit') || 'Edit'}
                        title={t('act.edit') || 'Edit'}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {access.isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleRequestDelete(c)
                        }}
                        className="apple-press flex h-7 w-7 items-center justify-center rounded-full text-[#8E8E93] hover:bg-[#FF3B30]/10 hover:text-[#FF3B30] dark:text-[#A1A1A6] dark:hover:bg-[#FF453A]/15 dark:hover:text-[#FF453A]"
                        aria-label={t('act.delete') || 'Delete'}
                        title={t('cat.delete') || 'Delete'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {edit && (
        <CategoryEditor
          key={edit === 'new' ? 'new' : edit.id}
          fieldsOnly={!access.isAdmin}
          cat={edit === 'new' ? null : edit}
          dir={dir === 'all' ? 'in' : dir}
          siblings={categories.filter((c) => !isSystemCategory(c) && edit !== 'new' && c.id !== edit.id && c.direction === edit.direction)}
          onClose={() => {
            setEdit(null)
            if (fromAdd) router.back()
          }}
          onDelete={(c) => handleRequestDelete(c)}
          onSave={async (c) => {
            await db.categories.put(c)
            await markDirty('categories', c.businessId, c.id)
            if (edit !== 'new' && edit && edit.direction !== c.direction) {
              for (const x of txns) {
                if (x.categoryId === c.id && !x.deletedAt && x.direction !== c.direction) {
                  await saveTxn({ ...x, direction: c.direction })
                }
              }
            }
            setEdit(null)
            if (fromAdd) {
              if (edit === 'new') pickInAddDraft(c.id, c.direction)
              router.back()
            }
          }}
          onMerge={async (from, to) => {
            const affected = txns.filter((x) => x.categoryId === from.id && !x.deletedAt)
            for (const x of affected) await saveTxn({ ...x, categoryId: to.id })
            await softDeleteCategory(from.id)
            setEdit(null)
            toast({
              text: t('cat.mergeDone') || 'Registers merged successfully',
              tone: 'ok',
              undo: () => undeleteCategory(from.id),
            })
          }}
          businessId={business.id}
          sort={categories.length}
        />
      )}

      {/* Delete Confirmation for Empty Category */}
      <Confirm
        open={!!deleteTarget}
        icon="Trash2"
        yesTone="danger"
        text={
          t('cat.deleteConfirm', {
            name: deleteTarget ? nm(deleteTarget) : '',
          }) ||
          `Are you sure you want to delete "${deleteTarget ? nm(deleteTarget) : ''}"? It will be moved to the Recycle Bin for 30 days.`
        }
        onNo={() => setDeleteTarget(null)}
        onYes={handleConfirmEmptyDelete}
      />

      {/* Switch Category & Delete Sheet for Category With Existing Entries */}
      {switchSheetCat && (
        <Sheet
          open
          onClose={() => {
            if (!isProcessing) {
              setSwitchSheetCat(null)
              setSelectedSwitchCat(null)
            }
          }}
          title={t('cat.deleteWithDataTitle') || 'Switch Register & Delete'}
          footer={
            <div className="grid grid-cols-2 gap-2.5">
              <Btn
                tone="ghost"
                disabled={isProcessing}
                onClick={() => {
                  setSwitchSheetCat(null)
                  setSelectedSwitchCat(null)
                }}
              >
                {t('act.cancel') || 'Cancel'}
              </Btn>
              <Btn
                tone="danger"
                disabled={!selectedSwitchCat || isProcessing}
                onClick={handleConfirmSwitchAndDelete}
              >
                {isProcessing
                  ? 'Processing…'
                  : t('cat.switchAndDelete', { count: count(switchSheetCat.id) }) || 'Move & Delete'}
              </Btn>
            </div>
          }
        >
          <div className="space-y-4">
            {/* Warning Banner */}
            <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 dark:border-amber-500/30 dark:bg-amber-500/15">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                    {t('cat.hasDataWarning', {
                      name: nm(switchSheetCat),
                      count: count(switchSheetCat.id),
                    }) ||
                      `"${nm(switchSheetCat)}" has ${count(switchSheetCat.id)} ${
                        count(switchSheetCat.id) === 1 ? 'entry' : 'entries'
                      }.`}
                  </h3>
                  <p className="mt-1 text-xs text-amber-800/90 dark:text-amber-300/90">
                    {t('cat.switchInstructions') ||
                      'To delete this register, please select another register to move these entries to:'}
                  </p>
                </div>
              </div>
            </div>

            {/* Target Category Selector */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-neutral-500">
                {switchSheetCat.direction === 'in'
                  ? (t('cat.in') || 'Money In')
                  : (t('cat.out') || 'Money Out')}
              </label>
              {(() => {
                const targets = categories.filter(
                  (c) => c.direction === switchSheetCat.direction && c.id !== switchSheetCat.id
                )
                if (targets.length === 0) {
                  return (
                    <p className="py-4 text-center text-sm text-neutral-500">
                      {t('cat.noOtherCategories') ||
                        'No other registers available. Please create another register first.'}
                    </p>
                  )
                }
                return (
                  <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                    {targets.map((tg) => {
                      const isSelected = selectedSwitchCat?.id === tg.id
                      return (
                        <button
                          key={tg.id}
                          type="button"
                          onClick={() => setSelectedSwitchCat(tg)}
                          className={`apple-press flex w-full items-center justify-between rounded-2xl border p-3.5 text-left transition-all ${
                            isSelected
                              ? 'border-[#007AFF] bg-[#007AFF]/10 shadow-sm ring-1 ring-[#007AFF] dark:bg-[#007AFF]/20'
                              : 'border-black/[0.06] bg-neutral-50/70 hover:bg-neutral-100/80 dark:border-white/[0.08] dark:bg-neutral-800/60 dark:hover:bg-neutral-800'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <CatIcon icon={tg.icon} color={tg.color} size="md" />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-neutral-900 dark:text-white">
                                {nm(tg)}
                              </div>
                              <div className="text-xs text-neutral-500">
                                {tg.name_en === nm(tg) ? tg.name_hi : tg.name_en} · {count(tg.id)} entries
                              </div>
                            </div>
                          </div>
                          <div
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all ${
                              isSelected
                                ? 'border-[#007AFF] bg-[#007AFF] text-white'
                                : 'border-neutral-300 dark:border-neutral-600'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )
              })()}
            </div>
          </div>
        </Sheet>
      )}
    </div>
  )
}

function CategoryEditor({
  cat,
  dir,
  siblings,
  onClose,
  onDelete,
  onSave,
  onMerge,
  businessId,
  sort,
  fieldsOnly,
}: {
  /** Editor of this register (not an admin): only its entry-form fields can change. */
  fieldsOnly?: boolean
  cat: Category | null
  dir: Direction
  siblings: Category[]
  onClose: () => void
  onDelete?: (c: Category) => void
  onSave: (c: Category) => void
  onMerge: (from: Category, to: Category) => void
  businessId: string
  sort: number
}) {
  const { t, i18n } = useTranslation()
  const { nm } = useData()
  const [name, setName] = useState(
    cat ? (i18n.language === 'hi' ? cat.name_hi : cat.name_en) : ''
  )
  const [direction, setDirection] = useState<Direction>(cat?.direction ?? dir)
  const [pendingDir, setPendingDir] = useState<Direction | null>(null)
  const icon = cat?.icon ?? '📚'
  const color = cat?.color ?? '#007AFF'
  const [fields, setFields] = useState(cat?.fields ?? [])
  const [mergeTo, setMergeTo] = useState<Category | null>(null)
  const [showMerge, setShowMerge] = useState(false)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const n = name.trim()
    if (!n || saving) return
    setSaving(true)
    // Hindi names for columns typed in English letters (quick: usually already looked up while typing).
    const cleaned = fields
      .map((f) => ({ ...f, label: f.label.trim(), label_hi: f.label_hi?.trim() || undefined, options: f.options?.map((o) => o.trim()).filter(Boolean) }))
      .filter((f) => f.label || f.builtin)
    const withHi = await withHindiLabels(cleaned).catch(() => cleaned)
    const roman = hasDevanagari(n) ? toRoman(n).replace(/^./, (c) => c.toUpperCase()) : n
    const deva = hasDevanagari(n) ? n : toDevanagari(n)
    const isHi = i18n.language === 'hi'
    const unchanged = !!cat && n === (isHi ? cat.name_hi : cat.name_en)
    onSave({
      id: cat?.id ?? uuid(),
      businessId,
      parentId: null,
      direction,
      key: cat?.key,
      name_hi: isHi ? n : unchanged ? cat!.name_hi : deva,
      name_en: isHi ? (unchanged ? cat!.name_en : roman) : n,
      icon,
      color,
      isDefault: cat?.isDefault ?? false,
      hidden: false,
      special: cat?.special,
      fields: withHi,
      sort: cat?.sort ?? sort,
    })
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={cat ? nm(cat) : t('cat.new') || 'New Register'}
      widthCls="md:w-[560px]"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Btn tone="ghost" onClick={onClose}>
            {t('act.cancel') || 'Cancel'}
          </Btn>
          <Btn tone="blue" disabled={!name.trim() || saving} onClick={() => save()}>
            {saving ? (i18n.language === 'hi' ? 'सेव हो रहा…' : 'Saving…') : t('act.save') || 'Save'}
          </Btn>
        </div>
      }
    >
      <div className="space-y-4">
        {fieldsOnly ? (
          <p className="rounded-xl bg-neutral-100 p-3 text-center text-xs text-neutral-500 dark:bg-neutral-800">
            {i18n.language === 'hi'
              ? 'आप इस रजिस्टर के एडिटर हैं: आप इसके फ़ील्ड बदल सकते हैं। नाम, आइकन और हटाना सिर्फ़ एडमिन के लिए है।'
              : 'You are an Editor of this register: you can change its fields. Name, icon and deleting are for admins.'}
          </p>
        ) : (
          <>
            <div>
              <label className={formLabelCls}>{t('cat.name') || 'Register Name'}</label>
              <TranslitInput
                value={name}
                onChange={setName}
                autoFocus={!cat}
                inputClassName={formBoxCls}
              />
            </div>

            {!cat?.special && (
              <div>
                <label className={formLabelCls}>{i18n.language === 'hi' ? 'प्रकार' : 'Type'}</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (direction === 'in') return
                      if (cat) setPendingDir('in')
                      else setDirection('in')
                    }}
                    className={`apple-press flex h-11 items-center justify-center gap-1.5 rounded-xl border text-sm font-bold transition-all ${
                      direction === 'in'
                        ? 'border-[#34C759] bg-[#34C759] text-white shadow-sm'
                        : 'border-black/10 bg-neutral-100/70 text-neutral-600 hover:bg-neutral-100 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300'
                    }`}
                  >
                    <span>↓ {t('act.in') || 'Money In'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (direction === 'out') return
                      if (cat) setPendingDir('out')
                      else setDirection('out')
                    }}
                    className={`apple-press flex h-11 items-center justify-center gap-1.5 rounded-xl border text-sm font-bold transition-all ${
                      direction === 'out'
                        ? 'border-[#FF3B30] bg-[#FF3B30] text-white shadow-sm'
                        : 'border-black/10 bg-neutral-100/70 text-neutral-600 hover:bg-neutral-100 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300'
                    }`}
                  >
                    <span>↑ {t('act.out') || 'Money Out'}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <div id="entry-fields">
          <FieldsEditor value={fields} onChange={setFields} hi={i18n.language === 'hi'} />
        </div>

        {cat && !fieldsOnly && (
          <div className="border-t border-black/[0.06] pt-3 dark:border-white/[0.08]">
            <button
              type="button"
              className="apple-press text-xs font-semibold text-[#007AFF] hover:underline"
              onClick={() => setShowMerge(!showMerge)}
            >
              ⇄ {t('cat.merge') || 'Merge with another register'}
            </button>
            {showMerge && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {siblings.map((s) => (
                  <Chip key={s.id} onClick={() => setMergeTo(s)}>
                    <AppIcon name={s.icon} className="h-3.5 w-3.5 shrink-0" /> {nm(s)}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        )}

        {cat && !fieldsOnly && (
          <div className="space-y-2 border-t border-black/[0.06] pt-3 dark:border-white/[0.08]">
            <button
              type="button"
              className="apple-press flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm font-semibold text-[#FF3B30] hover:bg-[#FF3B30]/10 dark:text-[#FF453A] dark:hover:bg-[#FF453A]/15"
              onClick={() => {
                onClose()
                onDelete?.(cat)
              }}
            >
              <Trash2 className="h-4 w-4" />
              <span>{t('cat.delete') || 'Delete register'}</span>
            </button>
          </div>
        )}

        <Confirm
          open={!!pendingDir}
          icon="⇄"
          yesTone={pendingDir === 'out' ? 'danger' : 'blue'}
          text={
            i18n.language === 'hi'
              ? `क्या आप वाकई इस रजिस्टर को "${pendingDir === 'in' ? t('act.in') || 'पैसे आए' : t('act.out') || 'पैसे गए'}" में बदलना चाहते हैं? इसकी मौजूदा एंट्रियाँ भी बदल जाएँगी।`
              : `Are you sure you want to change this register to "${pendingDir === 'in' ? t('act.in') || 'Money In' : t('act.out') || 'Money Out'}"? Existing entries in this register will also be updated.`
          }
          onNo={() => setPendingDir(null)}
          onYes={() => {
            if (pendingDir) setDirection(pendingDir)
            setPendingDir(null)
          }}
        />

        <Confirm
          open={!!mergeTo}
          icon="⇄"
          yesTone="blue"
          text={
            t('cat.mergeConfirm', {
              from: nm(cat),
              to: nm(mergeTo),
            }) || `Move all entries from "${nm(cat)}" into "${nm(mergeTo)}"?`
          }
          onNo={() => setMergeTo(null)}
          onYes={() => {
            if (cat && mergeTo) onMerge(cat, mergeTo)
          }}
        />
      </div>
    </Sheet>
  )
}
