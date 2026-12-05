'use client'

// Custom entry fields: the editor used in category settings, and the inputs shown in the entry form.

import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDown, ArrowUp, Camera, FileText, Image as ImageIcon, Plus, Trash2, X } from 'lucide-react'
import { db, uuid } from '../db/db'
import type { Category, CustomField, FieldType } from '../db/types'
import { compressImage } from '../lib/photo'
import { cx } from './ui'
import { TranslitInput } from './TranslitInput'
import { AppleDatePicker } from './apple/AppleDatePicker'

/** Bordered input used by the entry form (matches the form layout: label on top, white box). */
export const formBoxCls =
  'w-full h-12 rounded-xl border border-black/15 bg-white px-3.5 text-base text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 dark:border-white/15 dark:bg-[#1C1C1E] dark:text-white dark:placeholder:text-[#8E8E93]'

export const formLabelCls = 'mb-1.5 block text-sm font-semibold text-neutral-800 dark:text-neutral-200'

export const TYPE_LABELS: Record<FieldType, { en: string; hi: string }> = {
  text: { en: 'Text', hi: 'लिखावट' },
  number: { en: 'Number', hi: 'संख्या' },
  date: { en: 'Date', hi: 'तारीख' },
  select: { en: 'Dropdown', hi: 'विकल्प सूची' },
  photo: { en: 'Photo', hi: 'फ़ोटो' },
  file: { en: 'PDF / Document', hi: 'PDF / दस्तावेज़' },
}

export const isAttachment = (f: CustomField) => f.type === 'photo' || f.type === 'file'

/** Fields of the parent category first, then the category's own. */
export function fieldsFor(cat: Category | undefined, cats: Map<string, Category>): CustomField[] {
  if (!cat) return []
  const parent = cat.parentId ? cats.get(cat.parentId) : undefined
  return [...(parent?.fields ?? []), ...(cat.fields ?? [])]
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
  const set = (i: number, patch: Partial<CustomField>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= value.length) return
    const next = [...value]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }

  return (
    <div className="space-y-2.5">
      {value.length === 0 && (
        <p className="rounded-xl bg-neutral-100/70 p-3 text-xs text-neutral-500 dark:bg-neutral-800/60 dark:text-neutral-400">
          {hi
            ? 'इस रजिस्टर की एंट्री में और क्या भरना है? जैसे खसरा नं., रकबा, ग्राम, फ़ोटो या पंचनामा PDF।'
            : 'What else should an entry in this register ask for? e.g. Khasra no., area, village, a site photo or a PDF.'}
        </p>
      )}

      {value.map((f, i) => (
        <div key={f.id} className="rounded-xl border border-black/10 p-3 dark:border-white/10">
          <div className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-xs font-bold text-neutral-400">{i + 1}</span>
            <input
              className={cx(formBoxCls, 'h-10 flex-1 text-sm')}
              value={f.label}
              placeholder={hi ? 'फ़ील्ड का नाम, जैसे खसरा नं.' : 'Field name, e.g. Khasra no.'}
              onChange={(e) => set(i, { label: e.target.value })}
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

          <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
            <select
              className={cx(formBoxCls, 'h-9 w-auto pr-8 text-sm')}
              value={f.type}
              onChange={(e) => set(i, { type: e.target.value as FieldType })}
              aria-label={hi ? 'प्रकार' : 'Type'}
            >
              {(Object.keys(TYPE_LABELS) as FieldType[]).map((k) => (
                <option key={k} value={k}>
                  {hi ? TYPE_LABELS[k].hi : TYPE_LABELS[k].en}
                </option>
              ))}
            </select>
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
          {!isAttachment(f) && f.type !== 'select' && (
            <div className="mt-2 pl-7">
              <input
                className={cx(formBoxCls, 'h-9 text-sm')}
                value={f.placeholder ?? ''}
                placeholder={hi ? 'उदाहरण (वैकल्पिक): उदा. 31/1' : 'Example hint (optional): e.g. 31/1'}
                onChange={(e) => set(i, { placeholder: e.target.value })}
                aria-label={hi ? 'उदाहरण' : 'Example hint'}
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
        <Plus className="h-4 w-4" /> {hi ? 'फ़ील्ड जोड़ें' : 'Add field'}
      </button>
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
