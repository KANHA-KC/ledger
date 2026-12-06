'use client'

// Shop switcher: lists every shop on this device plus every shop on the signed-in account
// (works offline with the local ones), switches between them, and creates a new one.

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, CloudDownload, Plus, Store, Trash2 } from 'lucide-react'
import type { Business, BusinessType, MemberRole } from '../db/types'
import { BUSINESS_TYPES } from '../db/seed'
import { createAnotherBusiness, isManager, listShops, switchBusiness, type ShopOption } from '../lib/businesses'
import { useData, useToast } from '../store'
import { AppIcon } from './AppIcon'
import { DeleteBusinessModal } from './ProfileOrgSheet'
import { TranslitInput } from './TranslitInput'
import { Btn, Field, Sheet, cx } from './ui'

const ROLE_LABEL: Record<MemberRole, string> = { owner: 'Admin', admin: 'Admin', editor: 'Editor', viewer: 'Viewer' }

function Portal({ children }: { children: React.ReactNode }) {
  // The header uses backdrop-blur, which traps position:fixed children; render sheets on <body>.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted ? createPortal(children, document.body) : null
}

function Initial({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cx('flex shrink-0 items-center justify-center rounded-full bg-[#007AFF] font-bold text-white', className)}>
      {name.trim().charAt(0).toUpperCase() || 'R'}
    </span>
  )
}

export function BusinessSwitcher({ variant }: { variant: 'header' | 'sidebar' | 'card' }) {
  const { business } = useData()
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  const name = business.name?.trim() || 'RegisterBook'

  return (
    <>
      {variant === 'header' && (
        <button type="button" onClick={() => setOpen(true)} aria-label="Switch Business"
          className="apple-press flex min-w-0 items-center gap-1.5 rounded-xl text-left">
          <span className="truncate text-sm font-semibold text-neutral-900 dark:text-white md:text-[15px]">
            {name}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
        </button>
      )}
      {variant === 'sidebar' && (
        <button type="button" onClick={() => setOpen(true)}
          className="apple-press mb-4 flex w-full items-center gap-2.5 rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-left shadow-sm dark:border-white/[0.08] dark:bg-[#2C2C2E]">
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-semibold text-neutral-400">Business</span>
            <span className="block truncate text-sm font-bold text-neutral-900 dark:text-white">{name}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-neutral-400" />
        </button>
      )}
      {variant === 'card' && (
        <div className="apple-card p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">Your Businesses</span>
            <button type="button" onClick={() => setCreating(true)} className="inline-flex items-center gap-1 text-xs font-bold text-[#007AFF]">
              <Plus className="h-3.5 w-3.5" /> New Business
            </button>
          </div>
          <ShopList onPicked={() => {}} onNew={() => setCreating(true)} compact />
        </div>
      )}

      <Portal>
        <Sheet open={open} onClose={() => setOpen(false)} title="Switch Business">
          <ShopList onPicked={() => setOpen(false)} onNew={() => { setOpen(false); setCreating(true) }} />
        </Sheet>
        <NewBusinessSheet open={creating} onClose={() => setCreating(false)} />
      </Portal>
    </>
  )
}

function ShopList({ onPicked, onNew, compact }: { onPicked: () => void; onNew: () => void; compact?: boolean }) {
  const { business } = useData()
  const toast = useToast()
  const [shops, setShops] = useState<ShopOption[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Pick<Business, 'id' | 'name' | 'orgId'> | null>(null)

  const load = useCallback(() => { listShops().then(setShops).catch(() => setShops([])) }, [])
  useEffect(() => {
    load()
    window.addEventListener('online', load)
    return () => window.removeEventListener('online', load)
  }, [load, business.id])

  const pick = async (s: ShopOption) => {
    if (s.id === business.id) return onPicked()
    setBusyId(s.id)
    try {
      await switchBusiness(s)
      onPicked()
    } catch (e) {
      toast({ text: 'Could not open shop: ' + (e instanceof Error ? e.message : String(e)), tone: 'info' })
    } finally {
      setBusyId(null)
    }
  }

  if (!shops) return <div className="py-4 text-center text-sm text-neutral-500">Loading…</div>

  // Always show the open shop even if listing failed.
  const list = shops.some((s) => s.id === business.id)
    ? shops
    : [{ id: business.id, name: business.name, role: 'owner' as MemberRole, local: true }, ...shops]

  return (
    <div className="grid gap-1.5">
      {list.map((s) => {
        const active = s.id === business.id
        return (
          <div
            key={s.id}
            className={cx(
              'flex w-full items-center gap-2 rounded-xl px-3 py-2.5',
              active ? 'bg-[#007AFF]/10 ring-1 ring-[#007AFF]/40' : 'bg-neutral-100 dark:bg-neutral-800'
            )}
          >
            <button
              type="button"
              disabled={!!busyId}
              onClick={() => pick(s)}
              className="apple-press flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <Initial name={s.name} className="h-8 w-8 text-sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-neutral-900 dark:text-white">{s.name}</span>
                <span className="flex items-center gap-1 text-[11px] text-neutral-500">
                  {ROLE_LABEL[s.role]}
                  {!s.local && <><span>·</span><CloudDownload className="h-3 w-3" /> on your account</>}
                </span>
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              {busyId === s.id ? (
                <span className="text-xs text-neutral-500">Opening…</span>
              ) : active ? (
                <Check className="h-4 w-4 text-[#007AFF]" />
              ) : null}
              {isManager(s.role) && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setDeleteTarget({
                      id: s.id,
                      name: s.name,
                      orgId: s.cloud?.org_id ?? (active ? business.orgId : undefined),
                    })
                  }}
                  aria-label={`Delete ${s.name}`}
                  title={`Delete ${s.name}`}
                  className="apple-press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#FF3B30]/10 px-2 text-xs font-bold text-[#D70015] transition-colors hover:bg-[#FF3B30]/20 dark:bg-[#FF453A]/20 dark:text-[#FF453A] sm:px-2.5"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              )}
            </div>
          </div>
        )
      })}
      {deleteTarget && (
        <DeleteBusinessModal
          open={!!deleteTarget}
          onClose={() => setDeleteTarget(null)}
          business={deleteTarget}
          onDeleted={() => {
            setDeleteTarget(null)
            load()
          }}
        />
      )}
      {!compact && (
        <button type="button" onClick={onNew}
          className="apple-press mt-1 flex w-full items-center gap-3 rounded-xl border border-dashed border-[#007AFF]/40 px-3 py-2.5 text-left text-sm font-bold text-[#007AFF]">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#007AFF]/10"><Plus className="h-4 w-4" /></span>
          Create New Business
        </button>
      )}
    </div>
  )
}

export function NewBusinessSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const { business } = useData()
  const toast = useToast()
  const [type, setType] = useState<BusinessType | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) { setType(null); setName('') }
  }, [open])

  const create = async () => {
    if (!type) return
    setBusy(true)
    try {
      const b = await createAnotherBusiness({
        name: name.trim() || t(`onb.type.${type}`) || 'My Shop',
        type,
        language: i18n.language === 'en' ? 'en' : 'hi',
        openingCash: 0,
        ownerPhone: business.ownerPhone,
      })
      onClose()
      toast({ text: `${b.name} created`, tone: 'ok' })
    } catch (e) {
      toast({ text: 'Could not create shop: ' + (e instanceof Error ? e.message : String(e)), tone: 'info' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="New Business"
      footer={<Btn tone="blue" className="w-full" disabled={!type || busy} onClick={create}>{busy ? 'Creating…' : 'Create & open'}</Btn>}>
      <p className="mb-3 flex items-center gap-1.5 text-xs text-neutral-500">
        <Store className="h-3.5 w-3.5" /> A separate book with its own wallets, registers and team.
      </p>
      <div className="mb-4 grid grid-cols-4 gap-2">
        {BUSINESS_TYPES.map((b) => (
          <button key={b.type} type="button" onClick={() => setType(b.type)}
            className={cx('apple-press flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border p-1.5',
              type === b.type ? 'border-[#007AFF] bg-[#007AFF]/10 text-[#007AFF] ring-2 ring-[#007AFF]'
                : 'border-black/[0.06] bg-neutral-50 text-neutral-800 dark:border-white/[0.08] dark:bg-neutral-800 dark:text-neutral-200')}>
            <AppIcon name={b.icon} className="h-5 w-5 stroke-[1.75]" />
            <span className="text-center text-[11px] font-bold leading-tight">{t(`onb.type.${b.type}`) || b.type}</span>
          </button>
        ))}
      </div>
      <Field label={t('onb.bizName') || 'Business Name'}>
        <TranslitInput value={name} onChange={setName} placeholder={t('onb.bizNamePh') || 'e.g. Gupta General Store'} />
      </Field>
    </Sheet>
  )
}
