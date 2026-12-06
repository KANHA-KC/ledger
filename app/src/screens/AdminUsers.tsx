'use client'

// Platform admin: RegisterBook is invite-only, so every login is created here (or in the Supabase dashboard).
// Add a user by email or mobile, optionally straight into an existing shop; disable / re-enable access.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, KeyRound, RefreshCw, Search, ShieldCheck, UserPlus } from 'lucide-react'
import {
  adminCreateUser,
  adminListUsers,
  adminSetDisabled,
  adminSetPassword,
  isCloudEnabled,
  replaceRegisterAccessCloud,
  supabase,
  type AdminShop as Shop,
  type AdminUser,
} from '../lib/supabase'
import type { MemberRole } from '../db/types'
import { db } from '../db/db'
import { isMobile, normalizePhone } from '../lib/auth'
import { isSystemCategory } from '../lib/systemCategory'
import { useToast } from '../store'
import { Btn, cx, inputCls } from '../components/ui'

interface ShopRegister {
  id: string
  name_en: string
  name_hi: string
  direction: 'in' | 'out'
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never')

export function AdminUsers() {
  const toast = useToast()
  const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading')
  const [error, setError] = useState('')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [shops, setShops] = useState<Shop[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ contact: '', password: '', name: '', orgId: '', role: 'editor' })
  const [shopRegs, setShopRegs] = useState<ShopRegister[]>([])
  const [regsLoading, setRegsLoading] = useState(false)
  const [grants, setGrants] = useState<Record<string, 'editor' | 'viewer'>>({})

  const selectedShop = useMemo(() => shops.find((s) => s.orgId === form.orgId), [shops, form.orgId])

  useEffect(() => {
    setGrants({})
    if (!selectedShop || form.role !== 'editor') {
      setShopRegs([])
      return
    }
    let alive = true
    setRegsLoading(true)
    const loadRegs = async () => {
      try {
        if (supabase) {
          const { data } = await supabase
            .from('categories')
            .select('id, name_en, name_hi, direction, parent_id, special, key, deleted_at, sort')
            .eq('business_id', selectedShop.id)
            .is('deleted_at', null)
            .is('parent_id', null)
            .order('sort', { ascending: true })
          if (alive && data) {
            setShopRegs(
              data
                .filter((c) => !isSystemCategory(c as unknown as Parameters<typeof isSystemCategory>[0]))
                .map((c) => ({ id: c.id, name_en: c.name_en, name_hi: c.name_hi, direction: c.direction }))
            )
            return
          }
        }
        const local = await db.categories.where('businessId').equals(selectedShop.id).toArray()
        if (alive) {
          setShopRegs(
            local
              .filter((c) => !c.deletedAt && !c.parentId && !isSystemCategory(c))
              .sort((a, b) => a.sort - b.sort)
              .map((c) => ({ id: c.id, name_en: c.name_en, name_hi: c.name_hi, direction: c.direction }))
          )
        }
      } finally {
        if (alive) setRegsLoading(false)
      }
    }
    loadRegs()
    return () => { alive = false }
  }, [selectedShop, form.role])

  const load = useCallback(async () => {
    try {
      const r = await adminListUsers()
      setUsers(r.users)
      setShops(r.shops)
      setState('ready')
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (/JWT|not signed in|session/i.test(msg)) { setError('Sign in to the cloud first: More → Sign in to sync.'); setState('error'); return }
      setError(msg)
      setState(/only the platform admin/i.test(msg) ? 'denied' : 'error')
    }
  }, [])

  useEffect(() => {
    if (isCloudEnabled()) load()
    else { setError('Supabase is not configured in this build.'); setState('error') }
  }, [load])

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await adminCreateUser({ contact: normalizePhone(form.contact), password: form.password, name: form.name.trim(), orgId: form.orgId || undefined, role: form.role as MemberRole })
      if (selectedShop && form.role === 'editor') {
        await replaceRegisterAccessCloud(selectedShop.id, r.user_id, grants)
      }
      toast({ text: r.created ? `${form.contact} can now sign in with the password you set` : `${form.contact} already had an account${form.orgId ? ' — added to the shop' : ' (password unchanged)'}`, tone: 'ok' })
      setForm({ contact: '', password: '', name: '', orgId: '', role: 'editor' })
      setGrants({})
      await load()
    } catch (err) {
      toast({ text: err instanceof Error ? err.message : 'Could not add user', tone: 'info' })
    }
    setBusy(false)
  }

  const toggle = async (u: AdminUser) => {
    setBusy(true)
    try {
      await adminSetDisabled(u.id, !u.disabled)
      toast({ text: `${u.phone || u.email} ${u.disabled ? 'enabled' : 'disabled'}`, tone: 'ok' })
      await load()
    } catch (err) {
      toast({ text: err instanceof Error ? err.message : 'Failed', tone: 'info' })
    }
    setBusy(false)
  }

  const resetPassword = async (u: AdminUser) => {
    const pw = window.prompt(`New password for ${u.phone || u.email} (at least 6 characters):`)
    if (!pw) return
    setBusy(true)
    try {
      await adminSetPassword(u.id, pw)
      toast({ text: `Password changed for ${u.phone || u.email}. Share it with them.`, tone: 'ok' })
    } catch (err) {
      toast({ text: err instanceof Error ? err.message : 'Failed', tone: 'info' })
    }
    setBusy(false)
  }

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    if (!n) return users
    return users.filter((u) => [u.email, u.phone, u.name, ...u.shops.map((s) => s.name)].some((s) => s && s.toLowerCase().includes(n)))
  }, [users, q])

  if (state === 'loading') return <div className="py-16 text-center text-sm text-neutral-500">Loading users…</div>
  if (state !== 'ready') {
    return (
      <div className="mx-auto max-w-lg space-y-3">
        <h1 className="apple-title-2 text-neutral-900 dark:text-white">Users</h1>
        <div className="apple-card p-6 text-center">
          <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-neutral-400" />
          <p className="apple-headline text-neutral-900 dark:text-white">{state === 'denied' ? 'Admins only' : 'Admin panel unavailable'}</p>
          <p className="mt-1 text-sm text-neutral-500">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h1 className="apple-title-2 text-neutral-900 dark:text-white">Users</h1>
        <p className="text-xs text-neutral-500">RegisterBook is invite-only. Add someone with a starting password, share it with them, and they sign in with their mobile number + password. If the number already has an account, only the shop access is added.</p>
      </div>

      <form onSubmit={add} className="apple-card grid gap-3 p-4 md:grid-cols-3 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr_0.8fr_auto] md:items-end">
        <label className="text-xs font-semibold text-neutral-500">
          Mobile number
          <input className={cx(inputCls, 'mt-1 h-10 text-sm')} type="tel" inputMode="numeric" autoComplete="off" required value={form.contact}
            onChange={(e) => setForm({ ...form, contact: e.target.value.replace(/[^\d+ ]/g, '') })} placeholder="98xxxxxxxx" />
        </label>
        <label className="text-xs font-semibold text-neutral-500">
          Starting password
          <input className={cx(inputCls, 'mt-1 h-10 text-sm')} type="text" autoComplete="new-password" value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="6+ characters" />
        </label>
        <label className="text-xs font-semibold text-neutral-500">
          Name (optional)
          <input className={cx(inputCls, 'mt-1 h-10 text-sm')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <div className="text-xs font-semibold text-neutral-500">
          Add to shop
          <SelectDropdown
            value={form.orgId}
            onChange={(orgId) => setForm({ ...form, orgId })}
            ariaLabel="Add to shop"
            options={[
              { value: '', label: '— None: they create their own shop —' },
              ...shops.map((s) => ({ value: s.orgId, label: s.name })),
            ]}
          />
        </div>
        <div className="text-xs font-semibold text-neutral-500">
          Role
          <SelectDropdown
            value={form.role}
            disabled={!form.orgId}
            onChange={(role) => setForm({ ...form, role })}
            ariaLabel="Role"
            options={[
              { value: 'editor', label: 'Member' },
              { value: 'admin', label: 'Admin' },
            ]}
          />
        </div>
        <Btn tone="blue" type="submit" disabled={busy || !isMobile(form.contact)} className="h-10">
          <span className="inline-flex items-center gap-1.5"><UserPlus className="h-4 w-4" /> Add user</span>
        </Btn>

        {selectedShop && form.role === 'editor' && (
          <div className="mt-1 rounded-2xl border border-black/[0.06] bg-neutral-50/80 p-3.5 dark:border-white/[0.08] dark:bg-[#2C2C2E]/50 md:col-span-3 lg:col-span-6">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-neutral-900 dark:text-white">
                  Table / Register Permissions for {selectedShop.name}
                </div>
                <div className="text-[11px] text-neutral-500">
                  Choose which registers this Member can view or edit.
                </div>
              </div>
              {shopRegs.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGrants(Object.fromEntries(shopRegs.map((r) => [r.id, 'viewer'])))}
                    className="apple-press rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 shadow-sm ring-1 ring-black/[0.06] hover:bg-neutral-100 dark:bg-[#1C1C1E] dark:text-neutral-200 dark:ring-white/[0.1]"
                  >
                    All View
                  </button>
                  <button
                    type="button"
                    onClick={() => setGrants(Object.fromEntries(shopRegs.map((r) => [r.id, 'editor'])))}
                    className="apple-press rounded-lg bg-[#007AFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#007AFF] hover:bg-[#007AFF]/15"
                  >
                    All Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setGrants({})}
                    className="apple-press rounded-lg px-2 py-1 text-[11px] font-semibold text-neutral-500 hover:text-neutral-800 dark:hover:text-white"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {regsLoading ? (
              <div className="py-3 text-xs text-neutral-500">Loading registers…</div>
            ) : shopRegs.length === 0 ? (
              <div className="py-2 text-xs text-neutral-500">No registers found for this shop yet.</div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {shopRegs.map((reg) => {
                  const level: 'none' | 'viewer' | 'editor' = grants[reg.id] ?? 'none'
                  return (
                    <div
                      key={reg.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-black/[0.06] bg-white px-3 py-2 dark:border-white/[0.08] dark:bg-[#1C1C1E]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                          {reg.name_en || reg.name_hi}
                        </div>
                        <div className="text-[10px] text-neutral-500">
                          {reg.direction === 'in' ? 'Money In' : 'Money Out'}
                        </div>
                      </div>
                      <div className="inline-flex shrink-0 rounded-lg bg-neutral-100 p-0.5 dark:bg-[#2C2C2E]">
                        {(['none', 'viewer', 'editor'] as const).map((opt) => {
                          const isOff = opt === 'none'
                          const active = level === opt
                          const label = isOff ? 'Off' : opt === 'viewer' ? 'View' : 'Edit'
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => {
                                setGrants((prev) => {
                                  const next = { ...prev }
                                  if (isOff) delete next[reg.id]
                                  else next[reg.id] = opt
                                  return next
                                })
                              }}
                              className={cx(
                                'rounded-md px-2 py-1 text-[11px] font-semibold transition-colors',
                                active
                                  ? isOff
                                    ? 'bg-white text-neutral-700 shadow-sm dark:bg-[#3A3A3C] dark:text-white'
                                    : 'bg-[#007AFF] text-white shadow-sm'
                                  : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
                              )}
                            >
                              {label}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </form>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <input className={cx(inputCls, 'h-9 pl-9 text-sm')} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users or shops" />
        </div>
        <button type="button" onClick={() => load()} aria-label="Refresh"
          className="apple-press flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-100 dark:bg-[#2C2C2E]">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      <div className="apple-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-black/[0.06] bg-neutral-50 text-left text-xs text-neutral-500 dark:border-white/[0.08] dark:bg-[#2C2C2E]/60">
                <th className="px-4 py-2.5 font-semibold">User</th>
                <th className="px-3 py-2.5 font-semibold">Shops</th>
                <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">Added</th>
                <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">Last sign-in</th>
                <th className="px-4 py-2.5 text-right font-semibold">Access</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id} className="border-b border-black/[0.04] last:border-0 dark:border-white/[0.06]">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-neutral-900 dark:text-white">{u.phone || u.email}</div>
                    {(u.name || (u.email && u.phone)) && <div className="text-xs text-neutral-500">{[u.name, u.phone && u.email].filter(Boolean).join(' · ')}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">
                    {u.shops.length ? u.shops.map((s) => <div key={s.id}>{s.name} <span className="text-neutral-400">· {s.role}</span></div>) : <span className="text-neutral-400">No shop yet</span>}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs text-neutral-500 sm:table-cell">{when(u.createdAt)}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs text-neutral-500 sm:table-cell">{when(u.lastSignInAt)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    <button type="button" disabled={busy} onClick={() => resetPassword(u)} title="Set a new password"
                      className="apple-press mr-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-neutral-100 align-middle text-neutral-600 dark:bg-[#2C2C2E] dark:text-neutral-300">
                      <KeyRound className="h-3.5 w-3.5" />
                    </button>
                    {u.isAdmin ? <span className="rounded-full bg-[#5856D6]/15 px-3 py-1 text-xs font-semibold text-[#5856D6]">Platform admin</span> :
                    <button type="button" disabled={busy} onClick={() => toggle(u)}
                      className={cx('apple-press rounded-full px-3 py-1 text-xs font-semibold',
                        u.disabled ? 'bg-[#FF3B30]/10 text-[#D70015]' : 'bg-[#34C759]/15 text-[#1C7430] dark:text-[#30D158]')}>
                      {u.disabled ? 'Disabled — enable' : 'Active — disable'}
                    </button>}
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-neutral-500">No users yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function SelectDropdown({
  value,
  onChange,
  options,
  disabled,
  ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  disabled?: boolean
  ariaLabel: string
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

  const selected = options.find((o) => o.value === value) ?? options[0]

  return (
    <div ref={ref} className="relative mt-1">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={cx(
          inputCls,
          'apple-press flex h-10 w-full items-center justify-between gap-2 text-left text-sm font-medium',
          disabled && 'cursor-not-allowed opacity-50'
        )}
      >
        <span className="truncate">{selected?.label ?? ''}</span>
        <ChevronDown
          className={cx(
            'h-4 w-4 shrink-0 text-neutral-400 transition-transform',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          className="absolute left-0 top-full z-30 mt-1.5 min-w-full max-w-[280px] overflow-hidden rounded-xl border border-black/[0.08] bg-white p-1 shadow-xl dark:border-white/[0.1] dark:bg-[#2C2C2E]"
        >
          {options.map((opt) => {
            const active = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
                className={cx(
                  'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                  active
                    ? 'bg-[#007AFF]/10 font-semibold text-[#007AFF]'
                    : 'text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-white/10'
                )}
              >
                <span className="truncate">{opt.label}</span>
                {active && <Check className="h-4 w-4 shrink-0 text-[#007AFF]" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
