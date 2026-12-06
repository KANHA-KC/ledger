'use client'

// Amount → category → Save. Everything else has a default or is optional.
// The Save bar stays at the bottom of the screen the whole time, so it is never scrolled away.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams, useNavigate } from '../lib/navigation'
import { useTranslation } from 'react-i18next'
import {
  Trash2,
  Check,
  Pencil,
  Plus,
  SlidersHorizontal,
} from 'lucide-react'
import Link from 'next/link'
import { getSetting, setSetting, uuid } from '../db/db'
import { saveTxn, softDelete, undelete } from '../db/ledger'
import type { BuiltinField, Category, CustomField, Direction, Txn } from '../db/types'
import { undoSave, useData, useToast } from '../store'
import { PartyPicker, resolveOrCreateParty } from '../components/PartyPicker'
import { TranslitInput } from '../components/TranslitInput'
import { CatIcon, Confirm, cx } from '../components/ui'
import { AppleDatePicker } from '../components/apple/AppleDatePicker'
import { AttachBox, BUILTIN_FIELDS, FieldInput, formLabelCls, hasBuiltin, isAttachment, useColumnLabel } from '../components/CustomFields'
import { money, todayISO, addDaysISO, goBack } from '../lib/format'
import { evaluateAmountExpr, formatAmountCommas, sanitizeAmountExpr } from '../lib/calc'
import { touchRecentRegister } from '../lib/recentRegisters'
import { isSystemCategory } from '../components/CategoryNav'
import { clearAddDraft, editCatHref, readAddDraft, resolveEditToken, writeAddDraft } from '../lib/addDraft'

export function AddEntry() {
  const { t } = useTranslation()
  const params = useParams<{ dir?: string }>()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const toast = useToast()
  const { business, categories, accounts, txns, nm, lang, maps, access } = useData()
  const editId = resolveEditToken('txn', sp.get('e')) ?? sp.get('edit')
  const editing = editId ? txns.find((x) => x.id === editId) : undefined

  const urlDir: Direction = params.dir === 'out' ? 'out' : 'in'
  // An unfinished new entry from earlier in this tab (e.g. the user went to create a register).
  const [draft] = useState(() =>
    !editId && !sp.get('amount') && !sp.get('cat') && typeof window !== 'undefined' ? readAddDraft(urlDir, business.id) : null
  )
  const [dir, setDir] = useState<Direction>((editing?.direction as Direction) ?? urlDir)
  const [amount, setAmount] = useState(editing ? String(editing.amount / 100) : sp.get('amount') ?? draft?.amount ?? '')
  const [catId, setCatId] = useState<string | null>(() => {
    const c = editing?.categoryId ?? sp.get('cat') ?? draft?.catId ?? null
    // Members can only pick registers they are Editor of.
    return c && !editing && !access.canEdit(c) ? null : c
  })
  const [note, setNote] = useState(editing?.note ?? draft?.note ?? '')
  const initialPartyId = editing?.partyId ?? sp.get('party') ?? draft?.partyId ?? null
  const [partyId, setPartyId] = useState<string | null>(initialPartyId)
  const [partyText, setPartyText] = useState<string>(() => {
    if (draft?.partyText !== undefined && !editing && !sp.get('party')) return draft.partyText
    return initialPartyId ? maps.parties.get(initialPartyId)?.name ?? '' : ''
  })
  useEffect(() => {
    if (partyId && !partyText) {
      const name = maps.parties.get(partyId)?.name
      if (name) setPartyText(name)
    }
  }, [partyId, partyText, maps.parties])
  const [date, setDate] = useState(editing?.date ?? draft?.date ?? todayISO())
  const [time, setTime] = useState(() =>
    (editing ? new Date(editing.createdAt) : new Date()).toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  )
  const [photoId, setPhotoId] = useState<string | null>(editing?.photoId ?? null)
  const [extra, setExtra] = useState<Record<string, string>>(editing?.extra ?? draft?.extra ?? {})
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false) // set at once; state only updates after the next render
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const [err, setErr] = useState('')
  const [askDelete, setAskDelete] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)

  const defaultAccountId = useMemo(
    () =>
      accounts.find((a) => a.kind === 'cash' && !a.hidden)?.id ??
      accounts.find((a) => ['cash', 'bank', 'upi'].includes(a.kind) && !a.hidden)?.id ??
      null,
    [accounts]
  )

  // Remember a new entry while it is being typed (not edits of saved entries).
  useEffect(() => {
    if (editId) return
    writeAddDraft({ businessId: business.id, dir, amount, catId, note, partyId, partyText, date, extra })
  }, [editId, business.id, dir, amount, catId, note, partyId, partyText, date, extra])

  const leave = () => {
    clearAddDraft()
    goBack(nav)
  }

  // Most-used categories first (last 90 days)
  const usage = useMemo(() => {
    const m = new Map<string, number>()
    const since = addDaysISO(todayISO(), -90)
    for (const x of txns)
      if (x.categoryId && x.date >= since && !x.deletedAt)
        m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + 1)
    return m
  }, [txns])

  const cats = categories
    // Same list as the side menu: no hidden ones, no built-in udhaar / owner's-cash categories
    // (those are still allowed when an entry already uses one, e.g. opened from the Udhaar screen).
    .filter((c) => c.direction === dir && ((!c.hidden && !isSystemCategory(c)) || c.id === catId))
    .filter((c) => access.canEdit(c.id))
    .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.sort - b.sort)
  const cat = catId ? maps.cats.get(catId) : undefined
  const calc = useMemo(() => evaluateAmountExpr(amount), [amount])
  const hasExpr = calc.hasOperator
  const paise = !calc.error && calc.paise > 0 ? calc.paise : 0
  const hi = lang === 'hi'
  const fieldList = useMemo(() => entryColumns(cat, editing, hi), [cat, editing, hi])
  const colLabel = useColumnLabel(fieldList, hi)
  const setField = (id: string, v: string) => {
    setExtra((x) => ({ ...x, [id]: v }))
    setMissing((m) => {
      if (!m.has(id)) return m
      const n = new Set(m)
      n.delete(id)
      return n
    })
  }


  const resolveAmount = () => {
    if (!hasExpr) return true
    if (calc.error === 'div0') {
      setErr(hi ? 'शून्य (0) से भाग नहीं हो सकता' : 'Cannot divide by 0')
      return false
    }
    if (calc.error === 'overflow') {
      setErr(hi ? 'रकम बहुत बड़ी है' : 'Amount is too large')
      return false
    }
    if (calc.rupees < 0) {
      setErr(hi ? 'रकम ₹0 से ज़्यादा होनी चाहिए' : 'Total amount must be more than ₹0')
      return false
    }
    if (calc.formatted !== '') {
      setAmount(calc.formatted)
      setErr('')
    }
    return true
  }

  const insertOperator = (op: '+' | '-' | '*' | '/') => {
    const el = amountRef.current
    const start = el?.selectionStart ?? amount.length
    const end = el?.selectionEnd ?? amount.length
    const raw = amount.slice(0, start) + op + amount.slice(end)
    const next = sanitizeAmountExpr(raw)
    setAmount(next)
    setErr('')
    if (el) {
      el.focus()
      const caret = Math.min(next.length, start + 1)
      requestAnimationFrame(() => {
        try {
          el.setSelectionRange(caret, caret)
        } catch {
          /* ignore */
        }
      })
    }
  }

  const save = async (overrideCat?: string) => {
    if (savingRef.current) return // a second tap while saving would add the entry twice
    const cid = overrideCat ?? catId
    if (hasExpr && !resolveAmount()) {
      amountRef.current?.focus()
      return
    }
    if (!paise) {
      setErr(t('add.enterAmount') || 'Please enter amount')
      amountRef.current?.focus()
      return
    }
    const c = cid ? maps.cats.get(cid) : undefined
    if (!c) {
      setErr(hi ? 'रजिस्टर चुनें' : 'Pick a register')
      return
    }
    const fl = entryColumns(c, editing, hi)
    const filled = (f: CustomField) =>
      f.builtin === 'party' ? !!(partyId || partyText.trim()) : f.builtin === 'note' ? !!note.trim() : f.builtin === 'photo' ? !!photoId : !!(extra[f.id] ?? '').trim()
    const need = fl.filter((f) => f.required && !filled(f))
    if (need.length) {
      setMissing(new Set(need.map((f) => f.id)))
      setErr((hi ? 'ये भरना ज़रूरी है: ' : 'Please fill: ') + need.map((f) => colLabel(f)).join(', '))
      return
    }
    const keep = new Set(fl.map((f) => f.id))
    const values = Object.fromEntries(Object.entries(extra).filter(([k, v]) => keep.has(k) && v.trim() !== ''))
    const now = new Date().toISOString()
    const activeWalletId = editing?.accountId ?? defaultAccountId
    savingRef.current = true
    setSaving(true)
    let resolvedPartyId = partyId
    try {
      resolvedPartyId = await resolveOrCreateParty(business.id, partyText, partyId, business.orgId)
    } catch {
      savingRef.current = false
      setSaving(false)
      setErr(hi ? 'सेव नहीं हुआ, फिर कोशिश करें' : 'Could not save, please try again')
      return
    }
    const parsedTime = time ? new Date(`${date}T${time}:00+05:30`) : null
    const entryCreatedAt =
      parsedTime && !Number.isNaN(parsedTime.getTime())
        ? parsedTime.toISOString()
        : editing?.createdAt ?? now
    const tx: Txn = {
      id: editing?.id ?? uuid(),
      businessId: business.id,
      date,
      amount: paise,
      direction: c.direction,
      categoryId: c.id,
      accountId: activeWalletId,
      partyId: resolvedPartyId,
      note: note.trim(),
      photoId,
      extra: values,
      createdBy: business.ownerPhone,
      createdAt: entryCreatedAt,
      updatedAt: now,
      deletedAt: editing?.deletedAt ?? null,
      syncStatus: 'pending',
      history: editing?.history ?? [],
    }
    let prev: Txn | undefined
    try {
      prev = await saveTxn(tx)
    } catch {
      savingRef.current = false
      setSaving(false)
      setErr(hi ? 'सेव नहीं हुआ, फिर कोशिश करें' : 'Could not save, please try again')
      return
    }
    clearAddDraft()
    touchRecentRegister(business.id, c.id)
    toast({
      text: `${editing ? t('add.updated') : t('add.saved')} · ${money(paise)}`,
      tone: 'ok',
      undo: () => undoSave(tx.id, prev),
    })
    if (await getSetting('guide', false)) await setSetting('guide', false)
    goBack(nav)
  }

  const header = (
    <div className="mb-4 flex items-center gap-3">
      {/* iOS Segmented Direction Pill */}
      <div className="flex flex-1 items-center rounded-xl bg-neutral-200/80 p-1 dark:bg-[#1C1C1E] dark:border dark:border-white/10">
        {(['in', 'out'] as const).map((d) => {
          const isActive = dir === d
          return (
            <button
              key={d}
              type="button"
              onClick={() => {
                setDir(d)
                if (cat && cat.direction !== d) setCatId(null)
              }}
              className={`apple-press-sm flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-bold transition-all ${
                isActive
                  ? d === 'in'
                    ? 'bg-[#34C759] text-white shadow-md'
                    : 'bg-[#FF3B30] text-white shadow-md'
                  : 'text-[#6E6E73] dark:text-[#A1A1A6]'
              }`}
            >
              <span>{d === 'in' ? '↓ ' + (t('act.in') || 'Money In') : '↑ ' + (t('act.out') || 'Money Out')}</span>
            </button>
          )
        })}
      </div>
    </div>
  )

  // Amount is typed right here (supports expressions like 500+200+230 and resolves in-place).
  const amountDisplay = (
    <div
      className={`flex flex-col justify-between rounded-2xl p-4 transition-colors ${
        dir === 'in' ? 'bg-emerald-500/10 dark:bg-emerald-500/20' : 'bg-rose-500/10 dark:bg-rose-500/20'
      }`}
    >
      <label className="block min-w-0">
        <span className="block text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
          {editing ? t('add.editTitle') || 'Edit Entry' : t('add.amount') || 'Enter Amount'}
        </span>
        <span
          className={cx(
            'flex items-baseline gap-1 font-extrabold tracking-tight transition-all',
            amount.length > 16
              ? 'text-2xl sm:text-3xl'
              : amount.length > 10
              ? 'text-3xl sm:text-4xl'
              : 'text-4xl sm:text-5xl',
            dir === 'in' ? 'text-[#1C7430] dark:text-[#30D158]' : 'text-[#D70015] dark:text-[#FF453A]'
          )}
        >
          ₹
          <input
            ref={amountRef}
            type="text"
            autoFocus={!editing && !amount}
            inputMode="decimal"
            enterKeyHint={hasExpr ? 'done' : cat ? 'done' : 'next'}
            value={formatAmountCommas(amount)}
            placeholder="0"
            onChange={(e) => {
              const rawVal = e.target.value
              if (rawVal.includes('=')) {
                const ev = evaluateAmountExpr(rawVal.replace(/=/g, ''))
                if (!ev.error && ev.rupees >= 0 && ev.formatted !== '') {
                  setAmount(ev.formatted)
                  setErr('')
                } else {
                  setAmount(sanitizeAmountExpr(rawVal.replace(/=/g, '')))
                }
                return
              }
              setAmount(sanitizeAmountExpr(rawVal))
              setErr('')
            }}
            onBlur={() => {
              if (hasExpr && !calc.error && calc.rupees >= 0 && calc.formatted !== '') {
                setAmount(calc.formatted)
              }
            }}
            onKeyDown={(e) => {
              if (e.key === '=') {
                e.preventDefault()
                resolveAmount()
                return
              }
              if (e.key !== 'Enter') return
              e.preventDefault()
              if (hasExpr) {
                resolveAmount()
                return
              }
              if (cat) save()
              else amountRef.current?.blur() // close the keyboard so the registers are visible
            }}
            className="tabular-numbers w-full min-w-0 bg-transparent outline-none placeholder:text-current placeholder:opacity-30"
            aria-label={t('add.amount') || 'Amount'}
          />
        </span>
      </label>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="min-h-[20px] text-xs font-semibold">
          {calc.error === 'div0' ? (
            <span className="text-[#FF3B30]">
              {hi ? 'शून्य (0) से भाग नहीं हो सकता' : 'Cannot divide by 0'}
            </span>
          ) : calc.error === 'overflow' ? (
            <span className="text-[#FF3B30]">
              {hi ? 'रकम बहुत बड़ी है' : 'Amount is too large'}
            </span>
          ) : hasExpr ? (
            <span
              className={cx(
                'tabular-numbers font-bold',
                calc.rupees < 0
                  ? 'text-[#FF3B30]'
                  : dir === 'in'
                  ? 'text-[#1C7430] dark:text-[#30D158]'
                  : 'text-[#D70015] dark:text-[#FF453A]'
              )}
            >
              = {money(calc.paise)}
            </span>
          ) : paise > 0 ? (
            <span className="tabular-numbers text-[#6E6E73] dark:text-[#A1A1A6]">{money(paise)}</span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {(['+', '-', '*', '/'] as const).map((op) => {
            const label = op === '*' ? '×' : op === '/' ? '÷' : op === '-' ? '−' : '+'
            return (
              <button
                key={op}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertOperator(op)}
                aria-label={`Insert ${label}`}
                className="apple-press flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.08] bg-white/85 text-sm font-bold text-neutral-800 shadow-sm hover:bg-white dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-white"
              >
                {label}
              </button>
            )
          })}
          {hasExpr && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => resolveAmount()}
              aria-label="Calculate total"
              className={cx(
                'apple-press flex h-8 min-w-[36px] items-center justify-center rounded-lg px-2.5 text-sm font-extrabold text-white shadow-sm',
                dir === 'in' ? 'bg-[#34C759] hover:bg-[#30B752]' : 'bg-[#FF3B30] hover:bg-[#E0352A]'
              )}
            >
              =
            </button>
          )}
        </div>
      </div>
    </div>
  )

  // View-only people (or an entry in a register they can only view) cannot use this form.
  if (!access.canWriteAny || (editing && !access.canEdit(editing.categoryId))) {
    return (
      <div className="w-full space-y-4">
        <h1 className="apple-headline text-neutral-900 dark:text-white">{hi ? 'सिर्फ़ देखने की अनुमति' : 'View only'}</h1>
        <div className="apple-card p-5 text-sm text-neutral-600 dark:text-neutral-300">
          {editing
            ? hi ? 'आप इस रजिस्टर को सिर्फ़ देख सकते हैं, बदल नहीं सकते।' : 'You can view this register but not change its entries.'
            : hi ? 'आपको किसी रजिस्टर में एंट्री जोड़ने की अनुमति नहीं है। अपने एडमिन से कहें।' : 'You are not an Editor of any register yet. Ask your admin.'}
        </div>
      </div>
    )
  }

  return (
    <div className="w-full space-y-4 pb-24 md:pb-0">
      {header}

      {/* Top Row: Amount on the left + Choose your register on the right (desktop) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(280px,360px)_1fr] lg:items-stretch">
        {amountDisplay}

        {/* Pick Category Section */}
        <div className="flex flex-col justify-between space-y-3 rounded-2xl border border-black/[0.06] bg-white/60 p-4 dark:border-white/[0.08] dark:bg-[#1C1C1E]/60">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="apple-headline text-neutral-900 dark:text-white">
              {t('add.pickCategory') || 'Select Register'}
            </h2>
            {access.isAdmin && (
              <button
                type="button"
                onClick={() => nav(`/categories?dir=${dir}&from=add`)}
                className="apple-press text-xs font-semibold text-[#007AFF] hover:underline"
              >
                {t('add.moreCategories') || 'Manage'} →
              </button>
            )}
          </div>

          {!access.isAdmin && cats.length === 0 && (
            <p className="rounded-xl bg-neutral-100 p-3 text-center text-xs text-neutral-500 dark:bg-neutral-800">
              {hi ? 'यहाँ कोई रजिस्टर नहीं जिसमें आप एंट्री जोड़ सकें।' : 'No register here that you can add entries to.'}
            </p>
          )}

          {/* Category Pills */}
          <div className="flex flex-wrap gap-2">
            {cats.map((c) => {
              const isSelected = catId === c.id
              const primary = nm(c)
              const alt = (hi ? c.name_en : c.name_hi)?.trim()
              const showAlt = Boolean(alt && alt !== primary)
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCatId(c.id)
                    setErr('')
                  }}
                  className={`apple-press flex max-w-full items-center gap-2.5 rounded-xl border py-1.5 pl-1.5 pr-3 text-left transition-all ${
                    isSelected
                      ? 'border-[#007AFF] bg-white shadow-md ring-2 ring-[#007AFF] dark:border-[#0A84FF] dark:bg-[#2C2C2E] dark:ring-[#0A84FF]'
                      : 'border-black/[0.06] bg-white/90 hover:bg-white dark:border-white/[0.08] dark:bg-[#1C1C1E]'
                  }`}
                >
                  <CatIcon icon={c.icon === '🛒' && c.key !== 'bikri' ? '📚' : c.icon} color={c.color} size="sm" />
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate text-xs font-semibold text-neutral-900 dark:text-white">
                      {primary}
                    </span>
                    {showAlt && (
                      <span className="block truncate text-[10.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                        {alt}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
            {access.isAdmin && (
              <button
                type="button"
                onClick={() => nav(`/categories?dir=${dir}&add=1&from=add`)}
                className="apple-press flex items-center gap-2 rounded-xl border border-dashed border-[#007AFF]/40 py-1.5 pl-1.5 pr-3 text-[#007AFF] hover:bg-[#007AFF]/5 dark:text-[#0A84FF]"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#007AFF]/10 dark:bg-[#0A84FF]/15">
                  <Plus className="h-4 w-4 stroke-[2.2]" />
                </span>
                <span className="text-xs font-semibold whitespace-nowrap">{t('cat.new')}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Entry form: built-in details + the category's own fields, in a grid */}
      {cat && (
        <div className="apple-card">
          <div className="flex items-center gap-2.5 border-b border-black/[0.08] px-4 py-3.5 sm:px-5 sm:py-4 dark:border-white/[0.08]">
            {editing ? <Pencil className="h-5 w-5 text-neutral-700 dark:text-neutral-300" /> : <Plus className="h-6 w-6 stroke-[2.5] text-neutral-800 dark:text-neutral-200" />}
            <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
              {editing ? (hi ? 'एंट्री बदलें' : 'Edit entry') : hi ? 'नई एंट्री' : 'New entry'} ({nm(cat)})
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
            <div>
              <span className={formLabelCls}>{t('add.date') || 'Date'}</span>
              <AppleDatePicker
                value={date}
                max={todayISO()}
                lang={lang}
                ariaLabel={t('add.date') || 'Date'}
                time={time}
                onTimeChange={setTime}
                onChange={setDate}
              />
            </div>
            {fieldList.filter((f) => !isAttachment(f)).map((f) => (
              <div key={f.id} className={f.builtin === 'note' ? 'sm:col-span-2 lg:col-span-1' : undefined}>
                <span className={formLabelCls}>
                  {colLabel(f)}
                  {f.required && <span className="text-[#FF3B30]"> *</span>}
                </span>
                <div className={cx('rounded-xl', missing.has(f.id) && 'ring-2 ring-[#FF3B30]')}>
                  {f.builtin === 'party' ? (
                    <PartyPicker
                      value={partyId}
                      text={partyText}
                      onChange={(id, txt) => {
                        setPartyId(id)
                        setPartyText(txt)
                      }}
                    />
                  ) : f.builtin === 'note' ? (
                    <TranslitInput value={note} onChange={setNote} placeholder={t('add.notePh') || 'Add a note or bill details...'} />
                  ) : (
                    <FieldInput field={f} value={extra[f.id] ?? ''} onChange={(v) => setField(f.id, v)} />
                  )}
                </div>
              </div>
            ))}
          </div>

          {fieldList.some(isAttachment) && (
            <div className="grid grid-cols-1 gap-4 px-4 pb-4 sm:grid-cols-2 sm:px-5 sm:pb-5 lg:grid-cols-3">
              {fieldList.filter(isAttachment).map((f) => (
                <div key={f.id}>
                  <span className={formLabelCls}>
                    {f.type === 'file' ? '📄' : '📷'} {colLabel(f)}
                    {f.required && <span className="text-[#FF3B30]"> *</span>}
                  </span>
                  <div className={cx('rounded-xl', missing.has(f.id) && 'ring-2 ring-[#FF3B30]')}>
                    {f.builtin === 'photo' ? (
                      <AttachBox value={photoId} onChange={setPhotoId} hi={hi} />
                    ) : (
                      <AttachBox value={extra[f.id] || null} onChange={(id) => setField(f.id, id ?? '')} allowPdf={f.type === 'file'} hi={hi} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="px-4 pb-4 sm:px-5">
            {access.canEditFields(cat.id) && (
              <Link
                href={editCatHref(cat.id, 'add')}
                className="apple-press inline-flex items-center gap-1.5 rounded-xl border border-[#007AFF]/25 bg-[#007AFF]/[0.07] px-3.5 py-2 text-xs font-semibold text-[#007AFF] transition-colors hover:bg-[#007AFF]/12 dark:border-[#0A84FF]/30 dark:bg-[#0A84FF]/15 dark:text-[#0A84FF] dark:hover:bg-[#0A84FF]/20"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>{hi ? 'इस रजिस्टर में कॉलम जोड़ें / बदलें' : 'Add or change columns'}</span>
              </Link>
            )}
            {editing && editing.history.length > 0 && (
              <p className="mt-2 flex items-center text-xs text-neutral-400">
                <Pencil className="mr-1 inline h-3 w-3" /> {t('add.history', { count: editing.history.length })}
              </p>
            )}
          </div>

        </div>
      )}


      {editing && (
        <Confirm
          open={askDelete}
          icon="Trash2"
          text={t('entries.deleteConfirm') || 'Move this entry to the recycle bin for 30 days?'}
          onNo={() => setAskDelete(false)}
          onYes={async () => {
            await softDelete(editing.id)
            clearAddDraft()
            toast({
              text: t('entries.deleted') || 'Entry moved to bin',
              tone: 'info',
              undo: () => undelete(editing.id),
            })
            goBack(nav)
          }}
        />
      )}
      {/* Save bar: pinned above the mobile bottom dock in the thumb zone, transparent & aligned on desktop. */}
      <div className="fixed inset-x-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-30 rounded-2xl border border-black/[0.08] bg-white/80 px-3.5 py-2.5 shadow-lg backdrop-blur-2xl backdrop-saturate-150 md:sticky md:inset-x-auto md:bottom-0 md:z-20 md:mt-4 md:rounded-none md:border-0 md:bg-transparent md:px-0 md:pb-[max(1rem,env(safe-area-inset-bottom))] md:pt-2 md:shadow-none md:backdrop-blur-none dark:border-white/[0.1] dark:bg-[#1C1C1E]/80 dark:md:bg-transparent">
        {err && <p className="mb-2 text-sm font-semibold text-[#FF3B30]" role="alert">{err}</p>}
        <div className="flex items-center justify-end gap-3">
          {editing && (
            <button
              type="button"
              onClick={() => setAskDelete(true)}
              className="apple-press flex h-12 items-center justify-center gap-1.5 rounded-xl border border-[#FF3B30]/30 bg-white px-4 text-sm font-semibold text-[#FF3B30] hover:bg-[#FF3B30]/10 dark:border-[#FF453A]/30 dark:bg-[#1C1C1E] dark:text-[#FF453A] dark:hover:bg-[#FF453A]/15"
            >
              <Trash2 className="h-4 w-4" />
              <span>{t('act.delete') || 'Delete'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={leave}
            className="apple-press h-12 rounded-xl border border-black/15 px-5 text-base font-semibold text-neutral-800 md:bg-white dark:border-white/15 dark:text-neutral-200 dark:md:bg-[#1C1C1E]"
          >
            {t('act.cancel') || 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => save()}
            disabled={saving}
            aria-disabled={!paise || !cat}
            className={cx(
              'apple-press flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-[#007AFF] px-6 text-base font-bold text-white shadow-lg shadow-[#007AFF]/25 transition-opacity hover:bg-[#0066E6] sm:flex-none dark:bg-[#0A84FF] dark:hover:bg-[#0071E3]',
              (!paise || !cat || saving) && 'opacity-60 shadow-none'
            )}
          >
            {saving ? (
              <span>{hi ? 'सेव हो रहा है…' : 'Saving…'}</span>
            ) : !paise ? (
              <span>{hi ? 'रकम लिखें' : 'Enter amount'}</span>
            ) : !cat ? (
              <span>{hi ? 'रजिस्टर चुनें' : 'Pick a register'} · {money(paise)}</span>
            ) : (
              <>
                <Check className="h-5 w-5 stroke-[3]" />
                <span>{t('act.save') || 'Save'}</span>
                <span className="tabular-numbers">· {money(paise)}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Columns the entry form shows: Date (always), Person & Description/Note (default for all registers),
 * the register's own custom columns, plus Bill photo if an edited entry already has one.
 */
function entryColumns(cat: Category | undefined, editing: Txn | undefined, hi: boolean): CustomField[] {
  if (!cat) return []
  const list = [...(cat.fields ?? [])]
  const ensure = (k: BuiltinField, index: number) => {
    if (hasBuiltin(list, k)) return
    const f: CustomField = { id: `_${k}`, label: hi ? BUILTIN_FIELDS[k].hi : BUILTIN_FIELDS[k].en, type: BUILTIN_FIELDS[k].type, builtin: k }
    list.splice(Math.min(index, list.length), 0, f)
  }
  ensure('party', 0)
  ensure('note', 1)
  if (editing?.photoId && !hasBuiltin(list, 'photo')) {
    list.push({ id: '_photo', label: hi ? BUILTIN_FIELDS.photo.hi : BUILTIN_FIELDS.photo.en, type: 'photo', builtin: 'photo' })
  }
  return list
}
