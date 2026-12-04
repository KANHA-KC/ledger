'use client'

// Amount → category → Save. Everything else has a default or is optional.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams, useNavigate } from '../lib/navigation'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeft,
  Mic,
  Trash2,
  Check,
  Pencil,
  Plus,
} from 'lucide-react'
import Link from 'next/link'
import { getSetting, setSetting, uuid } from '../db/db'
import { saveTxn, softDelete, undelete } from '../db/ledger'
import type { Direction, Txn } from '../db/types'
import { undoSave, useData, useToast } from '../store'
import { PartyPicker } from '../components/PartyPicker'
import { TranslitInput } from '../components/TranslitInput'
import { CatIcon, Confirm, cx } from '../components/ui'
import { AttachBox, FieldInput, fieldsFor, formBoxCls, formLabelCls, isAttachment } from '../components/CustomFields'
import { money, todayISO, addDaysISO, goBack } from '../lib/format'
import { listen, parseVoice, speechSupported } from '../lib/voice'
import { feedback, clickFeedback } from '../lib/speak'
import { isSystemCategory } from '../components/CategoryNav'

export function AddEntry() {
  const { t } = useTranslation()
  const params = useParams<{ dir?: string }>()
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const toast = useToast()
  const { business, categories, accounts, txns, nm, lang, maps } = useData()
  const editId = sp.get('edit')
  const editing = editId ? txns.find((x) => x.id === editId) : undefined

  const [dir, setDir] = useState<Direction>(
    (editing?.direction as Direction) ?? (params.dir === 'out' ? 'out' : 'in')
  )
  const [amount, setAmount] = useState(editing ? String(editing.amount / 100) : sp.get('amount') ?? '')
  const [catId, setCatId] = useState<string | null>(editing?.categoryId ?? sp.get('cat') ?? null)
  const [note, setNote] = useState(editing?.note ?? '')
  const [partyId, setPartyId] = useState<string | null>(editing?.partyId ?? sp.get('party') ?? null)
  const [walletId, setWalletId] = useState<string | null>(editing?.accountId ?? null)
  const [date, setDate] = useState(editing?.date ?? todayISO())
  const [tags, setTags] = useState(editing?.tags.join(', ') ?? '')
  const [photoId, setPhotoId] = useState<string | null>(editing?.photoId ?? null)
  const [extra, setExtra] = useState<Record<string, string>>(editing?.extra ?? {})
  const [missing, setMissing] = useState<Set<string>>(new Set())
  const [err, setErr] = useState('')
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState('')
  const [askDelete, setAskDelete] = useState(false)
  const stopRef = useRef<() => void>(() => {})
  const amountRef = useRef<HTMLInputElement>(null)

  const wallets = accounts.filter((a) => ['cash', 'bank', 'upi'].includes(a.kind) && !a.hidden)

  // Wallet defaults to last used
  useEffect(() => {
    if (walletId) return
    getSetting<string>('lastWallet', '').then((w) => {
      setWalletId(wallets.find((x) => x.id === w)?.id ?? wallets[0]?.id ?? null)
    })
  }, [walletId, wallets])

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
    .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.sort - b.sort)
  const cat = catId ? maps.cats.get(catId) : undefined
  const paise = Math.round(Number(amount || 0) * 100)
  const hi = lang === 'hi'
  const fieldList = useMemo(() => fieldsFor(cat, maps.cats), [cat, maps.cats])
  const setField = (id: string, v: string) => {
    setExtra((x) => ({ ...x, [id]: v }))
    setMissing((m) => {
      if (!m.has(id)) return m
      const n = new Set(m)
      n.delete(id)
      return n
    })
  }


  const startVoice = () => {
    if (!speechSupported()) {
      setErr(t('add.voiceUnsupported') || 'Voice not supported on this browser')
      return
    }
    setErr('')
    setListening(true)
    stopRef.current = listen(
      lang,
      (text) => {
        const p = parseVoice(text)
        setHeard(text)
        if (p.amount) setAmount(String(p.amount / 100))
        let d = p.direction ?? dir
        if (p.categoryKey) {
          const c = categories.find(
            (x) => x.key === p.categoryKey && (!p.direction || x.direction === p.direction)
          )
          if (c) {
            d = c.direction
            setCatId(c.id)
          }
        }
        setDir(d)
        setNote(text)
      },
      () => setListening(false)
    )
  }
  useEffect(() => () => stopRef.current(), [])

  const save = async (overrideCat?: string) => {
    const cid = overrideCat ?? catId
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
    const fl = fieldsFor(c, maps.cats)
    const need = fl.filter((f) => f.required && !(extra[f.id] ?? '').trim())
    if (need.length) {
      setMissing(new Set(need.map((f) => f.id)))
      setErr((hi ? 'ये भरना ज़रूरी है: ' : 'Please fill: ') + need.map((f) => f.label).join(', '))
      return
    }
    const keep = new Set(fl.map((f) => f.id))
    const values = Object.fromEntries(Object.entries(extra).filter(([k, v]) => keep.has(k) && v.trim() !== ''))
    const now = new Date().toISOString()
    const activeWalletId = walletId || wallets[0]?.id || null
    const tx: Txn = {
      id: editing?.id ?? uuid(),
      businessId: business.id,
      date,
      amount: paise,
      direction: c.direction,
      categoryId: c.id,
      accountId: activeWalletId,
      partyId,
      onCredit: false,
      note: note.trim(),
      tags: tags
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean),
      photoId,
      extra: values,
      createdBy: business.ownerPhone,
      createdAt: editing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: editing?.deletedAt ?? null,
      syncStatus: 'pending',
      history: editing?.history ?? [],
    }
    const prev = await saveTxn(tx)
    if (activeWalletId) await setSetting('lastWallet', activeWalletId)
    feedback()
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
      <button
        type="button"
        onClick={() => goBack(nav)}
        className="apple-press flex h-10 w-10 items-center justify-center rounded-full bg-white text-neutral-800 shadow-sm dark:bg-[#2C2C2E] dark:text-white dark:border dark:border-white/10"
        aria-label="Back"
      >
        <ChevronLeft className="h-6 w-6 stroke-[2.5]" />
      </button>

      {/* iOS Segmented Direction Pill */}
      <div className="flex flex-1 items-center rounded-xl bg-neutral-200/80 p-1 dark:bg-[#1C1C1E] dark:border dark:border-white/10">
        {(['in', 'out'] as const).map((d) => {
          const isActive = dir === d
          return (
            <button
              key={d}
              type="button"
              onClick={() => {
                clickFeedback()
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

  // Amount is typed right here, on the same screen as the category grid and the form.
  const amountDisplay = (
    <div
      className={`flex items-center gap-3 rounded-2xl p-4 transition-colors ${
        dir === 'in' ? 'bg-emerald-500/10 dark:bg-emerald-500/20' : 'bg-rose-500/10 dark:bg-rose-500/20'
      }`}
    >
      <label className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
          {editing ? t('add.editTitle') || 'Edit Entry' : t('add.amount') || 'Enter Amount'}
        </span>
        <span
          className={`flex items-baseline gap-1 text-4xl font-extrabold tracking-tight sm:text-5xl ${
            dir === 'in' ? 'text-[#1C7430] dark:text-[#30D158]' : 'text-[#D70015] dark:text-[#FF453A]'
          }`}
        >
          ₹
          <input
            ref={amountRef}
            autoFocus={!editing && !amount}
            inputMode="decimal"
            enterKeyHint="next"
            value={amount}
            placeholder="0"
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')
              setAmount(v)
              setErr('')
            }}
            className="tabular-numbers w-full min-w-0 bg-transparent outline-none placeholder:text-current placeholder:opacity-30"
            aria-label={t('add.amount') || 'Amount'}
          />
        </span>
        {paise > 0 && <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">{money(paise)}</span>}
      </label>
      <button
        type="button"
        onClick={listening ? () => stopRef.current() : startVoice}
        className={`apple-press flex h-12 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-bold ${
          listening
            ? 'animate-pulse bg-[#FF3B30] text-white'
            : 'bg-white text-neutral-800 shadow-sm dark:bg-[#1C1C1E] dark:text-white'
        }`}
        aria-label={t('add.speak') || 'Voice entry'}
      >
        <Mic className={`h-5 w-5 ${listening ? 'text-white' : 'text-[#007AFF]'}`} />
        <span className="hidden sm:inline">{listening ? 'Listening...' : t('add.speak') || 'Voice'}</span>
      </button>
    </div>
  )

  return (
    <div className="w-full space-y-4">
      {header}
      {amountDisplay}

      {heard && (
        <p className="mb-3 rounded-xl bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-300">
          {t('add.voiceHeard', { text: heard })} — {t('add.voiceCheck')}
        </p>
      )}

      {/* Pick Category Header */}
      <div className="mb-2.5 flex items-center justify-between px-1">
        <h2 className="apple-headline text-neutral-900 dark:text-white">
          {t('add.pickCategory') || 'Select Register'}
        </h2>
        <button
          type="button"
          onClick={() => nav('/categories')}
          className="apple-press text-xs font-semibold text-[#007AFF] hover:underline"
        >
          {t('add.moreCategories') || 'Manage'} →
        </button>
      </div>

      {/* Category Grid */}
      <div className="mb-5 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10">
        {cats.map((c) => {
          const isSelected = catId === c.id
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                clickFeedback()
                setCatId(c.id)
                setErr('')
              }}
              className={`apple-press flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-2xl border p-2 transition-all ${
                isSelected
                  ? 'border-[#007AFF] bg-white shadow-md ring-2 ring-[#007AFF] dark:border-[#0A84FF] dark:bg-[#2C2C2E] dark:ring-[#0A84FF]'
                  : 'border-black/[0.05] bg-white/80 hover:bg-white dark:border-white/[0.08] dark:bg-[#1C1C1E]'
              }`}
            >
              <CatIcon icon={c.icon} color={c.color} size="md" />
              <span className="truncate text-center text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                {nm(c)}
              </span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => nav(`/categories?dir=${dir}&add=1`)}
          className="apple-press flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#007AFF]/40 p-2 text-[#007AFF] hover:bg-[#007AFF]/5 dark:text-[#0A84FF]"
        >
          <span className="text-2xl leading-none">+</span>
          <span className="text-xs font-semibold">{t('cat.new')}</span>
        </button>
      </div>

      {/* Entry form: built-in details + the category's own fields, in a grid */}
      {cat && (
        <div className="apple-card overflow-hidden">
          <div className="flex items-center gap-2.5 border-b border-black/[0.08] px-5 py-4 dark:border-white/[0.08]">
            {editing ? <Pencil className="h-5 w-5 text-neutral-700 dark:text-neutral-300" /> : <Plus className="h-6 w-6 stroke-[2.5] text-neutral-800 dark:text-neutral-200" />}
            <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
              {editing ? (hi ? 'एंट्री बदलें' : 'Edit entry') : hi ? 'नई एंट्री' : 'New entry'} ({nm(cat)})
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-x-5 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <span className={formLabelCls}>{t('add.date') || 'Date'}</span>
              <input
                type="date"
                className={formBoxCls}
                value={date}
                max={todayISO()}
                onChange={(e) => e.target.value && setDate(e.target.value)}
              />
            </div>
            <div>
              <span className={formLabelCls}>{t('add.wallet') || 'Wallet'}</span>
              <select className={formBoxCls} value={walletId ?? ''} onChange={(e) => setWalletId(e.target.value || null)}>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {nm(w)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <span className={formLabelCls}>{t('add.party') || 'Person / Party'}</span>
              <PartyPicker value={partyId} onChange={(id) => setPartyId(id)} />
            </div>

            {fieldList.filter((f) => !isAttachment(f)).map((f) => (
              <div key={f.id}>
                <span className={formLabelCls}>
                  {f.label}
                  {f.required && <span className="text-[#FF3B30]"> *</span>}
                </span>
                <div className={cx('rounded-xl', missing.has(f.id) && 'ring-2 ring-[#FF3B30]')}>
                  <FieldInput field={f} value={extra[f.id] ?? ''} onChange={(v) => setField(f.id, v)} />
                </div>
              </div>
            ))}

            <div className="sm:col-span-2 lg:col-span-1">
              <span className={formLabelCls}>{t('add.note') || 'Note'}</span>
              <TranslitInput value={note} onChange={setNote} placeholder={t('add.notePh') || 'Add a note or bill details...'} />
            </div>
            <div>
              <span className={formLabelCls}>{t('add.tags') || 'Tags'}</span>
              <TranslitInput value={tags} onChange={setTags} placeholder={t('add.tagsPh') || 'e.g. urgent, wholesale'} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-x-5 gap-y-4 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <span className={formLabelCls}>📷 {t('add.photo') || 'Bill photo'}</span>
              <AttachBox value={photoId} onChange={setPhotoId} hi={hi} />
            </div>
            {fieldList.filter(isAttachment).map((f) => (
              <div key={f.id}>
                <span className={formLabelCls}>
                  {f.type === 'file' ? '📄' : '📷'} {f.label}
                  {f.required && <span className="text-[#FF3B30]"> *</span>}
                </span>
                <div className={cx('rounded-xl', missing.has(f.id) && 'ring-2 ring-[#FF3B30]')}>
                  <AttachBox value={extra[f.id] || null} onChange={(id) => setField(f.id, id ?? '')} allowPdf={f.type === 'file'} hi={hi} />
                </div>
              </div>
            ))}
          </div>

          <div className="px-5 pb-3">
            <Link href={`/categories?edit=${cat.parentId && !(cat.fields ?? []).length && fieldList.length ? cat.parentId : cat.id}`} className="text-xs font-semibold text-[#007AFF] hover:underline">
              ⚙︎ {hi ? 'इस फ़ॉर्म में फ़ील्ड जोड़ें / बदलें' : 'Add or change fields in this form'}
            </Link>
            {editing && editing.history.length > 0 && (
              <p className="mt-2 flex items-center text-xs text-neutral-400">
                <Pencil className="mr-1 inline h-3 w-3" /> {t('add.history', { count: editing.history.length })}
              </p>
            )}
          </div>

          {err && <p className="px-5 pb-3 text-sm font-semibold text-[#FF3B30]">{err}</p>}

          <div className="sticky bottom-0 z-20 flex items-center justify-end gap-3 border-t border-black/[0.08] bg-white/95 px-5 py-4 backdrop-blur dark:border-white/[0.08] dark:bg-[#1C1C1E]/95">
            <button
              type="button"
              onClick={() => goBack(nav)}
              className="apple-press h-12 rounded-xl border border-black/15 px-5 text-base font-semibold text-neutral-800 dark:border-white/15 dark:text-neutral-200"
            >
              {t('act.cancel') || 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => save()}
              className={`apple-press flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-6 text-base font-bold text-white shadow-lg sm:flex-none ${
                dir === 'in' ? 'bg-[#34C759] shadow-[#34C759]/25 hover:bg-[#30B752]' : 'bg-[#FF3B30] shadow-[#FF3B30]/25 hover:bg-[#E0352A]'
              }`}
            >
              <Check className="h-5 w-5 stroke-[3]" />
              <span>{t('act.save') || 'Save'}</span>
              {paise ? <span className="tabular-numbers">· {money(paise)}</span> : null}
            </button>
          </div>
        </div>
      )}

      {!cat && err && <p className="mb-3 text-center text-xs font-semibold text-[#FF3B30]">{err}</p>}

      {editing && (
        <div className="mt-4">
          <button
            type="button"
            className="apple-press flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-[#FF3B30] hover:bg-rose-50 dark:hover:bg-rose-950/20"
            onClick={() => setAskDelete(true)}
          >
            <Trash2 className="h-4 w-4" />
            <span>{t('act.delete') || 'Delete Entry'}</span>
          </button>
          <Confirm
            open={askDelete}
            icon="Trash2"
            text={t('entries.deleteConfirm') || 'Move this entry to the recycle bin for 30 days?'}
            onNo={() => setAskDelete(false)}
            onYes={async () => {
              await softDelete(editing.id)
              toast({
                text: t('entries.deleted') || 'Entry moved to bin',
                tone: 'info',
                undo: () => undelete(editing.id),
              })
              goBack(nav)
            }}
          />
        </div>
      )}
    </div>
  )
}
