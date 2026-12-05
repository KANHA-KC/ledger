'use client'

// Custom entry fields: the editor used in category settings, and the inputs shown in the entry form.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDown, ArrowUp, Calendar, Camera, Check, ChevronDown, FileText, Image as ImageIcon, IndianRupee, Lock, Plus, Trash2, User, X } from 'lucide-react'
import { db, uuid } from '../db/db'
import type { BuiltinField, Category, CustomField, FieldType } from '../db/types'
import { compressImage } from '../lib/photo'
import { cx } from './ui'
import { formatAmountCommas } from '../lib/calc'
import { TranslitInput } from './TranslitInput'
import { cachedHindiLabel, toHindiLabel } from '../lib/hindiLabel'
import { hasDevanagari } from '../lib/translit'
import { AppleDatePicker } from './apple/AppleDatePicker'

/** Bordered input used by the entry form (matches the form layout: label on top, white box). */
export const formBoxCls =
  'w-full h-12 rounded-xl border border-black/15 bg-white px-3.5 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 dark:border-white/15 dark:bg-[#1C1C1E] dark:text-white dark:placeholder:text-[#8E8E93]'

export const formLabelCls = 'mb-1.5 block text-sm font-semibold text-neutral-800 dark:text-neutral-200'

export const TYPE_LABELS: Record<FieldType, { en: string; hi: string }> = {
  text: { en: 'Text', hi: 'लिखावट' },
  number: { en: 'Number', hi: 'संख्या' },
  date: { en: 'Date', hi: 'तारीख' },
  money: { en: 'Money (INR)', hi: 'रुपये (INR)' },
  select: { en: 'Dropdown', hi: 'विकल्प सूची' },
  photo: { en: 'Photo', hi: 'फ़ोटो' },
  file: { en: 'PDF / Document', hi: 'PDF / दस्तावेज़' },
}

const PICKABLE_TYPES: FieldType[] = ['text', 'number', 'date', 'money', 'photo', 'file']

export const isAttachment = (f: CustomField) => f.type === 'photo' || f.type === 'file'

/** Optional standard columns a register can add (kept on the entry itself). */
export const BUILTIN_FIELDS: Record<BuiltinField, { en: string; hi: string; icon: string; type: FieldType }> = {
  party: { en: 'Person / Party', hi: 'व्यक्ति / पार्टी', icon: '👤', type: 'text' },
  note: { en: 'Note', hi: 'नोट', icon: '📝', type: 'text' },
  photo: { en: 'Bill photo', hi: 'बिल फ़ोटो', icon: '📷', type: 'photo' },
}

/** The register's own columns (custom ones, stored in the entry's `extra`). */
export const isOwnField = (f: CustomField) => !f.builtin

/**
 * Column name in the app's language. In Hindi mode a name typed in English letters shows its Hindi
 * name: the saved one, else one worked out now (shown as typed until it arrives, or while offline).
 */
export function useColumnLabel(fields: CustomField[], hi: boolean) {
  const [, setTick] = useState(0)
  const missing = hi
    ? fields.filter((f) => !f.builtin && f.label && !f.label_hi && !hasDevanagari(f.label) && !cachedHindiLabel(f.label)).map((f) => f.label)
    : []
  const key = missing.join('\n')
  useEffect(() => {
    if (!key) return
    let live = true
    let tries = 0
    let timer: ReturnType<typeof setTimeout>
    const retry = () =>
      Promise.all(key.split('\n').map(toHindiLabel)).then((got) => {
        if (!live) return
        setTick((n) => n + 1)
        // A lookup failed (throttled or a bad connection): try again a little later.
        if (got.some((g) => !g) && ++tries < 4) timer = setTimeout(retry, 15000 * tries)
      })
    timer = setTimeout(retry, 500) // wait for typing to pause
    window.addEventListener('online', retry)
    return () => {
      live = false
      clearTimeout(timer)
      window.removeEventListener('online', retry)
    }
  }, [key])
  return useCallback(
    (f: CustomField) => {
      if (f.builtin && (!f.label || f.label === BUILTIN_FIELDS[f.builtin].en || f.label === BUILTIN_FIELDS[f.builtin].hi))
        return hi ? BUILTIN_FIELDS[f.builtin].hi : BUILTIN_FIELDS[f.builtin].en
      if (!hi || !f.label || hasDevanagari(f.label)) return f.label
      return f.label_hi || cachedHindiLabel(f.label) || f.label
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hi, key]
  )
}

/** Fill in Hindi names for columns typed in English letters (kept as is when offline). */
export async function withHindiLabels(fields: CustomField[]): Promise<CustomField[]> {
  return Promise.all(
    fields.map(async (f) => {
      if (f.builtin || !f.label || f.label_hi || hasDevanagari(f.label)) return f
      const h = await toHindiLabel(f.label)
      return h ? { ...f, label_hi: h } : f
    })
  )
}

export const hasBuiltin = (fields: CustomField[], key: BuiltinField) => fields.some((f) => f.builtin === key)

/** The register's entry-form fields. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function fieldsFor(cat: Category | undefined, _cats?: Map<string, Category>): CustomField[] {
  return cat?.fields ?? []
}

// ---------------------------------------------------------------------------
// Editor (category settings)
// ---------------------------------------------------------------------------

export function FieldsEditor({
  value,
  onChange,
  hi,
}: {
  value: CustomField[]
  onChange: (v: CustomField[]) => void
  hi: boolean
}) {
  const autoHindi = useColumnLabel(value, true)
  const set = (i: number, patch: Partial<CustomField>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= value.length) return
    const next = [...value]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }

  const fixed = [
    { label: hi ? 'रकम' : 'Amount', Icon: IndianRupee },
    { label: hi ? 'तारीख' : 'Date', Icon: Calendar },
    { label: hi ? 'व्यक्ति / पार्टी' : 'Person', Icon: User },
    { label: hi ? 'नोट्स' : 'Notes', Icon: FileText },
  ]

  return (
    <div className="space-y-2.5">
      <div>
        <div className="mb-1.5 text-sm font-semibold text-neutral-900 dark:text-white">{hi ? 'कॉलम' : 'Columns'}</div>
        <div className="flex flex-wrap gap-1.5">
          {fixed.map(({ label, Icon }) => (
            <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.06] bg-neutral-100 px-2.5 py-1 text-xs font-semibold text-neutral-600 dark:border-white/[0.08] dark:bg-neutral-800 dark:text-neutral-300">
              <Icon className="h-3.5 w-3.5 shrink-0 text-neutral-500 dark:text-neutral-400" aria-hidden />
              {label}
              <Lock className="h-3 w-3 text-neutral-400" aria-label={hi ? 'हर रजिस्टर में' : 'In every register'} />
            </span>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-neutral-500">
          {hi
            ? 'हर एंट्री में ये कॉलम होते हैं। नीचे अपने और कॉलम जोड़ें।'
            : 'Every entry has these columns. Add your own columns below.'}
        </p>
      </div>
      {value.map((f, i) => (
        <div key={f.id} className="rounded-xl border border-black/10 p-3 dark:border-white/10">
          <div className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-xs font-bold text-neutral-400">{i + 1}</span>
            <input
              className={cx(formBoxCls, 'h-10 flex-1 text-sm')}
              value={f.label}
              placeholder={hi ? 'फ़ील्ड का नाम, जैसे खसरा नं.' : 'Field name, e.g. Khasra no.'}
              onChange={(e) => set(i, { label: e.target.value, label_hi: undefined })}
              aria-label={hi ? 'फ़ील्ड का नाम' : 'Field name'}
            />
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="apple-press rounded-lg p-1.5 text-neutral-500 disabled:opacity-30" aria-label="Move up">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => move(i, 1)} disabled={i === value.length - 1} className="apple-press rounded-lg p-1.5 text-neutral-500 disabled:opacity-30" aria-label="Move down">
              <ArrowDown className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="apple-press rounded-lg p-1.5 text-[#FF3B30]" aria-label={hi ? 'हटाएँ' : 'Remove field'}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {!f.builtin && f.label.trim() && !hasDevanagari(f.label) && (
            <label className="mt-2 flex items-center gap-2 pl-7">
              <span className="shrink-0 text-xs font-semibold text-neutral-500">हिंदी नाम</span>
              <input
                className={cx(formBoxCls, 'h-9 flex-1 text-sm')}
                value={f.label_hi ?? ''}
                placeholder={autoHindi(f) !== f.label ? autoHindi(f) : hi ? 'अपने आप बनेगा' : 'Filled in automatically'}
                onChange={(e) => set(i, { label_hi: e.target.value || undefined })}
                aria-label={hi ? 'हिंदी में कॉलम का नाम' : 'Column name in Hindi'}
              />
            </label>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
            {f.builtin ? (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-neutral-100 px-3 text-sm font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                <span aria-hidden>{BUILTIN_FIELDS[f.builtin].icon}</span>
                {hi ? BUILTIN_FIELDS[f.builtin].hi : BUILTIN_FIELDS[f.builtin].en}
              </span>
            ) : (
              <TypeSelect
                value={f.type}
                onChange={(v) => set(i, { type: v })}
                hi={hi}
              />
            )}
            <label className="flex items-center gap-1.5 text-sm text-neutral-700 dark:text-neutral-300">
              <input type="checkbox" checked={!!f.required} onChange={(e) => set(i, { required: e.target.checked })} className="h-4 w-4 accent-[#007AFF]" />
              {hi ? 'ज़रूरी *' : 'Required *'}
            </label>
          </div>

          {f.type === 'select' && (
            <div className="mt-2 pl-7">
              <input
                className={cx(formBoxCls, 'h-9 text-sm')}
                value={(f.options ?? []).join(', ')}
                placeholder={hi ? 'विकल्प, कॉमा से अलग: DCS, PV' : 'Choices, comma separated: DCS, PV'}
                onChange={(e) => set(i, { options: e.target.value.split(',').map((s) => s.trimStart()) })}
                onBlur={() => set(i, { options: (f.options ?? []).map((s) => s.trim()).filter(Boolean) })}
                aria-label={hi ? 'विकल्प' : 'Choices'}
              />
            </div>
          )}
        </div>
      ))}

      <button
        type="button"
        onClick={() => onChange([...value, { id: uuid(), label: '', type: 'text' }])}
        className="apple-press flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#007AFF]/50 px-4 text-sm font-semibold text-[#007AFF] hover:bg-[#007AFF]/5"
      >
        <Plus className="h-4 w-4" /> {hi ? 'कॉलम जोड़ें' : 'Add column'}
      </button>
    </div>
  )
}

function TypeSelect({
  value,
  onChange,
  hi,
}: {
  value: FieldType
  onChange: (v: FieldType) => void
  hi: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={hi ? 'प्रकार' : 'Type'}
        className={cx(
          formBoxCls,
          'apple-press flex h-9 w-auto min-w-[144px] items-center justify-between gap-2 pr-2.5 text-sm font-medium'
        )}
      >
        <span>{hi ? TYPE_LABELS[value].hi : TYPE_LABELS[value].en}</span>
        <ChevronDown
          className={cx(
            'h-4 w-4 shrink-0 text-neutral-400 transition-transform',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 top-full z-30 mt-1.5 min-w-[184px] overflow-hidden rounded-xl border border-black/[0.08] bg-white p-1 shadow-xl dark:border-white/[0.1] dark:bg-[#2C2C2E]"
        >
          {PICKABLE_TYPES.map((k) => {
            const active = k === value
            return (
              <button
                key={k}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(k)
                  setOpen(false)
                }}
                className={cx(
                  'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                  active
                    ? 'bg-[#007AFF]/10 font-semibold text-[#007AFF]'
                    : 'text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-white/10'
                )}
              >
                <span>{hi ? TYPE_LABELS[k].hi : TYPE_LABELS[k].en}</span>
                {active && <Check className="h-4 w-4 shrink-0 text-[#007AFF]" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Entry form inputs
// ---------------------------------------------------------------------------

export function FieldInput({
  field,
  value,
  onChange,
}: {
  field: CustomField
  value: string
  onChange: (v: string) => void
}) {
  if (field.type === 'select') {
    return (
      <select className={formBoxCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {(field.options ?? []).filter(Boolean).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    )
  }
  if (field.type === 'text') {
    return <TranslitInput inputClassName={formBoxCls} value={value} onChange={onChange} placeholder={field.placeholder || ''} ariaLabel={field.label} />
  }
  if (field.type === 'date') {
    return <AppleDatePicker value={value} onChange={onChange} ariaLabel={field.label} />
  }
  if (field.type === 'money') {
    return (
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-semibold text-neutral-500 dark:text-neutral-400">
          ₹
        </span>
        <input
          className={cx(formBoxCls, 'pl-8 tabular-numbers')}
          type="text"
          inputMode="decimal"
          value={formatAmountCommas(value)}
          placeholder={field.placeholder || '0'}
          onChange={(e) => {
            const raw = e.target.value.replace(/,/g, '').replace(/[^\d.]/g, '')
            const parts = raw.split('.')
            onChange(parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('')}` : raw)
          }}
        />
      </div>
    )
  }
  return (
    <input
      className={formBoxCls}
      type="text"
      inputMode={field.type === 'number' ? 'decimal' : undefined}
      value={value}
      placeholder={field.placeholder || ''}
      onChange={(e) => onChange(field.type === 'number' ? e.target.value.replace(/[^\d.,/-]/g, '') : e.target.value)}
    />
  )
}

/** Dashed box with Camera / Gallery buttons; value is a photo id in db.photos. */
export function AttachBox({
  value,
  onChange,
  allowPdf,
  hi,
}: {
  value: string | null
  onChange: (id: string | null) => void
  allowPdf?: boolean
  hi: boolean
}) {
  const file = useLiveQuery(async () => (value ? db.photos.get(value) : undefined), [value])
  const url = useLiveQuery(async () => (file ? URL.createObjectURL(file.blob) : null), [file])
  const isImg = !!file?.blob.type.startsWith('image/')

  const store = async (f: File) => {
    const isImg = f.type.startsWith('image/')
    const blob = isImg ? await compressImage(f) : f
    const id = uuid()
    await db.photos.add({ id, blob, name: f.name, createdAt: new Date().toISOString() })
    onChange(id)
  }
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (f) store(f)
  }

  const btn = 'apple-press flex h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-semibold'

  return (
    <div className="flex min-h-[72px] flex-wrap items-center gap-2.5 rounded-xl border border-dashed border-black/20 bg-neutral-50/70 p-3 dark:border-white/20 dark:bg-white/[0.03]">
      {value && file ? (
        <>
          {isImg && url ? (
            <a href={url} target="_blank" rel="noreferrer">
              <img src={url} alt="" className="h-14 w-14 rounded-lg border border-black/10 object-cover" />
            </a>
          ) : (
            <a
              href={url ?? undefined}
              target="_blank"
              rel="noreferrer"
              className="flex min-w-0 items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-medium text-neutral-800 shadow-sm dark:bg-[#2C2C2E] dark:text-neutral-200"
            >
              <FileText className="h-5 w-5 shrink-0 text-[#FF3B30]" />
              <span className="max-w-[180px] truncate">{file.name || 'Document'}</span>
            </a>
          )}
          <button type="button" onClick={() => onChange(null)} className="apple-press flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-semibold text-[#FF3B30]">
            <X className="h-4 w-4" /> {hi ? 'हटाएँ' : 'Remove'}
          </button>
        </>
      ) : (
        <>
          <label className={cx(btn, 'border-[#34C759]/60 bg-[#34C759]/5 text-[#1C7430] dark:text-[#30D158]')}>
            <Camera className="h-4 w-4" /> {hi ? 'कैमरा' : 'Camera'}
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
          </label>
          <label className={cx(btn, 'border-[#007AFF]/60 bg-[#007AFF]/5 text-[#007AFF]')}>
            <ImageIcon className="h-4 w-4" /> {hi ? 'गैलरी' : 'Gallery'}
            {allowPdf ? ' / PDF' : ''}
            <input type="file" accept={allowPdf ? 'image/*,application/pdf' : 'image/*'} className="hidden" onChange={pick} />
          </label>
        </>
      )}
    </div>
  )
}
