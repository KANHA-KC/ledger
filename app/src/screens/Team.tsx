'use client'

// Team & Access: who is in this shop, their role (Admin or Member), and — for Members — which
// registers they can open, as Editor or Viewer. Phone: list → person (drill in). Desktop: side by side.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, ChevronRight, Edit3, Eye, Info, Pencil, Shield, Smartphone, Trash2, UserPlus, UserRound, Users, X } from 'lucide-react'
import type { Category, OrgMember } from '../db/types'
import { useData, useToast } from '../store'
import { useSearchParams } from '../lib/navigation'
import { roleIsCloudManaged } from '../lib/businesses'
import {
  ACCESS_CHANGED_EVENT,
  getAllGrants,
  isGrantableRegister,
  refreshGrants,
  saveMemberGrants,
  type AllGrants,
  type MemberGrants,
  type RegisterAccess,
} from '../lib/access'
import { actAsMember, addMember, changeMemberRole, loadMembers, removeMember, renameMember, teamRole, type TeamRole } from '../lib/team'
import { isCloudEnabled } from '../lib/supabase'
import { AppleSegmentedControl } from '../components/apple/AppleSegmentedControl'
import { TranslitInput } from '../components/TranslitInput'
import { Btn, CatIcon, Confirm, Field, cx, inputCls } from '../components/ui'

type Pick = 'none' | RegisterAccess

export function Team() {
  const { business, access, lang } = useData()
  const hi = lang === 'hi'
  const toast = useToast()
  const [sp, setSp] = useSearchParams()
  const [members, setMembers] = useState<OrgMember[] | null>(null)
  const [grants, setGrants] = useState<AllGrants>({})
  const cloud = roleIsCloudManaged(business)
  const isAdmin = access.isAdmin

  const reload = useCallback(async () => {
    const [list, g] = await Promise.all([loadMembers(business), getAllGrants(business.id)])
    setMembers(list)
    setGrants(g)
  }, [business])

  useEffect(() => {
    reload()
    refreshGrants(business).then(setGrants).catch(() => {})
    const onAccess = () => getAllGrants(business.id).then(setGrants)
    window.addEventListener(ACCESS_CHANGED_EVENT, onAccess)
    return () => window.removeEventListener(ACCESS_CHANGED_EVENT, onAccess)
  }, [business, reload])

  const selectedId = sp.get('m')
  const adding = sp.get('add') === '1' && isAdmin
  const selected = members?.find((m) => m.id === selectedId) ?? null
  const open = (q: Record<string, string>) => setSp(new URLSearchParams(q))
  const close = () => setSp(new URLSearchParams())
  const detailOpen = adding || !!selected

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="apple-large-title truncate text-neutral-900 dark:text-white">
            {hi ? 'टीम और पहुँच' : 'Team & Access'}
          </h1>
          <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
            {hi
              ? 'एडमिन सब देख सकते हैं। सदस्य केवल वही रजिस्टर देख सकते हैं जो आप उनके साथ साझा करते हैं।'
              : 'Admins see everything. Members see only the registers you share with them.'}
          </p>
        </div>
        {isAdmin && (
          <button type="button" onClick={() => open({ add: '1' })}
            className="apple-press flex h-9 items-center gap-1.5 rounded-full bg-[#007AFF] px-3.5 text-xs font-bold text-white shadow-sm hover:bg-[#0071E3]">
            <UserPlus className="h-4 w-4 stroke-[2.5]" />
            <span>{hi ? 'व्यक्ति जोड़ें' : 'Add person'}</span>
          </button>
        )}
      </div>

      <div className="grid items-start gap-4 md:grid-cols-[minmax(260px,340px)_1fr]">
        {/* People */}
        <div className={cx('apple-card overflow-hidden', detailOpen && 'hidden md:block')}>
          <div className="border-b border-black/[0.04] px-4 py-2 text-[11px] font-semibold text-[#8E8E93] dark:border-white/[0.06] dark:text-[#A1A1A6]">
            {hi ? 'लोग' : 'People'} {members ? `(${members.length})` : ''}
          </div>
          {!members ? (
            <div className="py-8 text-center text-sm text-neutral-500">{hi ? 'लोड हो रहा है…' : 'Loading…'}</div>
          ) : (
            <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
              {members.map((m) => (
                <button key={m.id} type="button" onClick={() => open({ m: m.id })}
                  className={cx('apple-press flex w-full items-center gap-3 p-3.5 text-left hover:bg-neutral-50/70 dark:hover:bg-[#2C2C2E]/60',
                    m.id === selectedId && 'bg-[#007AFF]/[0.06]')}>
                  <Avatar m={m} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-neutral-900 dark:text-white">{m.name}</span>
                      {m.isCurrentUser && <YouTag hi={hi} />}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-neutral-500">
                      {summary(m, grants, hi)}
                    </span>
                  </span>
                  <RoleChip m={m} hi={hi} />
                  <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300 dark:text-neutral-600" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Person / add */}
        <div className={cx(!detailOpen && 'hidden md:block')}>
          {adding ? (
            <AddPerson cloud={cloud} onDone={async (id) => { await reload(); open({ m: id }) }} onCancel={close} />
          ) : selected ? (
            <PersonDetail
              key={selected.id}
              m={selected}
              grants={grants[selected.id]}
              isAdmin={isAdmin}
              cloud={cloud}
              onChanged={reload}
              onRemoved={async () => { await reload(); close() }}
              toast={toast}
            />
          ) : (
            <div className="apple-card flex flex-col items-center gap-2 px-6 py-12 text-center">
              <Users className="h-8 w-8 text-neutral-300" />
              <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-200">
                {hi ? 'किसी व्यक्ति को चुनें' : 'Pick a person'}
              </p>
              <p className="max-w-xs text-xs text-neutral-500">
                {isAdmin
                  ? (hi ? 'चुनें कि कौन प्रत्येक रजिस्टर खोल सकता है, और क्या वे इसे बदल सकते हैं या केवल देख सकते हैं।' : 'Choose who can open each register, and whether they can change it or only view it.')
                  : (hi ? 'देखें कि इस बिज़नेस में कौन है और आप क्या खोल सकते हैं।' : 'See who is in this business and what you can open.')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function summary(m: OrgMember, grants: AllGrants, hi: boolean) {
  if (teamRole(m.role) === 'admin') return m.phone || (hi ? 'पूरी पहुँच' : 'Full access')
  const g = grants[m.id]
  if (!g) return m.role === 'viewer' ? (hi ? 'सभी रजिस्टर देखते हैं' : 'Views all registers') : (hi ? 'सभी रजिस्टर बदलते हैं' : 'Edits all registers')
  const n = Object.keys(g).length
  const ed = Object.values(g).filter((v) => v === 'editor').length
  if (!n) return hi ? 'अभी कोई रजिस्टर नहीं' : 'No registers yet'
  if (hi) return `${n} रजिस्टर${ed ? ` · ${ed} बदल सकते हैं` : ' · केवल देखें'}`
  return `${n} register${n === 1 ? '' : 's'}${ed ? ` · edits ${ed}` : ' · view only'}`
}

// ---------------------------------------------------------------------------

function PersonDetail({ m, grants, isAdmin, cloud, onChanged, onRemoved, toast }: {
  m: OrgMember
  grants: MemberGrants | undefined
  isAdmin: boolean
  cloud: boolean
  onChanged: () => Promise<void>
  onRemoved: () => Promise<void>
  toast: ReturnType<typeof useToast>
}) {
  const { business, lang } = useData()
  const hi = lang === 'hi'
  const [busy, setBusy] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(m.name)
  const [savingName, setSavingName] = useState(false)
  const role = teamRole(m.role)
  const isOwner = m.role === 'owner'
  const canManage = isAdmin && !isOwner && !(cloud && m.isCurrentUser)

  useEffect(() => {
    setEditingName(false)
    setNameDraft(m.name)
  }, [m.id, m.name])

  const saveName = async () => {
    const clean = nameDraft.trim()
    if (!clean || clean === m.name) {
      setEditingName(false)
      setNameDraft(m.name)
      return
    }
    setSavingName(true)
    try {
      await renameMember(business, m, clean)
      await onChanged()
      setEditingName(false)
      toast({ text: hi ? 'नाम अपडेट हो गया' : 'Name updated', tone: 'ok' })
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : (hi ? 'नाम नहीं बदल सका' : 'Could not update name'), tone: 'info' })
    } finally {
      setSavingName(false)
    }
  }

  const setRoleTo = async (r: TeamRole) => {
    if (r === role) return
    setBusy(true)
    try {
      await changeMemberRole(business, m, r)
      await onChanged()
      toast({
        text: r === 'admin'
          ? (hi ? `${m.name} अब एडमिन हैं` : `${m.name} is now an Admin`)
          : (hi ? `${m.name} अब सदस्य हैं। नीचे उनके रजिस्टर चुनें।` : `${m.name} is now a Member. Pick their registers below.`),
        tone: 'ok',
      })
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : (hi ? 'भूमिका नहीं बदल सकी' : 'Could not change the role'), tone: 'info' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="apple-card flex items-center gap-3.5 p-4">
        <Avatar m={m} size="lg" />
        <div className="min-w-0 flex-1">
          {editingName ? (
            <form
              onSubmit={(e) => { e.preventDefault(); void saveName() }}
              className="flex items-center gap-1.5"
            >
              <input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') { setEditingName(false); setNameDraft(m.name) } }}
                autoFocus
                maxLength={60}
                className={cx(inputCls, 'h-9 px-2.5 text-sm font-semibold')}
                placeholder={hi ? 'सदस्य का नाम' : 'Member name'}
              />
              <button
                type="submit"
                disabled={savingName || !nameDraft.trim()}
                aria-label={hi ? 'नाम सेव करें' : 'Save name'}
                className="apple-press flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#007AFF] text-white disabled:opacity-50"
              >
                <Check className="h-4 w-4 stroke-[2.5]" />
              </button>
              <button
                type="button"
                onClick={() => { setEditingName(false); setNameDraft(m.name) }}
                aria-label={hi ? 'रद्द करें' : 'Cancel'}
                className="apple-press flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-600 dark:bg-[#2C2C2E] dark:text-neutral-300"
              >
                <X className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="truncate text-base font-bold text-neutral-900 dark:text-white">{m.name}</span>
              {m.isCurrentUser && <YouTag hi={hi} />}
              {(canManage || m.isCurrentUser) && (
                <button
                  type="button"
                  onClick={() => { setNameDraft(m.name); setEditingName(true) }}
                  aria-label={hi ? 'नाम बदलें' : 'Edit name'}
                  title={hi ? 'नाम बदलें' : 'Edit name'}
                  className="apple-press flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-[#007AFF] dark:hover:bg-[#2C2C2E]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
          {m.phone && (
            <div className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
              <Smartphone className="h-3 w-3" /> {m.phone}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {canManage ? (
            <button
              type="button"
              onClick={() => void setRoleTo(role === 'admin' ? 'member' : 'admin')}
              disabled={busy}
              title={role === 'admin' ? (hi ? 'सदस्य पर बदलें' : 'Switch to Member') : (hi ? 'एडमिन पर बदलें' : 'Switch to Admin')}
              className="apple-press rounded-full transition-opacity disabled:opacity-50"
            >
              <RoleChip m={m} hi={hi} />
            </button>
          ) : (
            <RoleChip m={m} hi={hi} />
          )}
          {canManage && !m.isCurrentUser && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              aria-label={hi ? 'बिज़नेस से हटाएँ' : 'Remove from business'}
              title={hi ? 'बिज़नेस से हटाएँ' : 'Remove from business'}
              className="apple-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FF3B30]/[0.08] text-[#FF3B30] hover:bg-[#FF3B30]/15 dark:bg-[#FF453A]/15 dark:text-[#FF453A]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {canManage && (
        <div className="apple-card p-4">
          <div className="mb-2 text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">{hi ? 'भूमिका' : 'Role'}</div>
          <AppleSegmentedControl<TeamRole>
            value={role}
            onChange={setRoleTo}
            options={[
              { value: 'admin', label: <span className="flex items-center justify-center gap-1.5"><Shield className="h-3.5 w-3.5" />{hi ? 'एडमिन' : 'Admin'}</span> },
              { value: 'member', label: <span className="flex items-center justify-center gap-1.5"><UserRound className="h-3.5 w-3.5" />{hi ? 'सदस्य' : 'Member'}</span> },
            ]}
          />
          <p className="mt-2 text-xs text-neutral-500">
            {role === 'admin'
              ? (hi ? 'एडमिन हर रजिस्टर खोल और बदल सकते हैं, नए रजिस्टर बना सकते हैं और टीम संभाल सकते हैं।' : 'Admins open and change every register, create new registers and manage the team.')
              : (hi ? 'सदस्य केवल नीचे साझा किए गए रजिस्टर ही देख सकते हैं।' : 'Members only see the registers you share below.')}
          </p>
          {busy && <p className="mt-1 text-xs text-neutral-500">{hi ? 'सेव हो रहा है…' : 'Saving…'}</p>}
        </div>
      )}

      {role === 'admin' ? (
        <div className="apple-card flex gap-2.5 p-4 text-sm text-neutral-600 dark:text-neutral-300">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
          <span>{hi ? 'हर रजिस्टर की पूरी पहुँच।' : 'Full access to every register.'}</span>
        </div>
      ) : isAdmin ? (
        <AccessEditor m={m} grants={grants} toast={toast} />
      ) : m.isCurrentUser ? (
        <MyAccess />
      ) : null}

      {!cloud && !m.isCurrentUser && (
        <button type="button"
          onClick={async () => { await actAsMember(business, m); toast({ text: hi ? `अब ${m.name} के रूप में ऐप उपयोग हो रहा है` : `Now using the app as ${m.name}`, tone: 'ok' }); await onChanged() }}
          className="apple-press flex w-full items-center justify-center gap-1.5 rounded-xl border border-black/[0.08] bg-white py-2.5 text-sm font-semibold text-neutral-700 dark:border-white/[0.1] dark:bg-[#1C1C1E] dark:text-neutral-200">
          <Eye className="h-4 w-4 text-[#007AFF]" /> {hi ? `${m.name} के रूप में ऐप चलाएँ` : `Use the app as ${m.name}`}
        </button>
      )}

      {canManage && !m.isCurrentUser && (
        <button type="button" onClick={() => setConfirmRemove(true)}
          className="apple-press flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#FF3B30]/[0.08] py-2.5 text-sm font-bold text-[#FF3B30] dark:bg-[#FF453A]/15 dark:text-[#FF453A]">
          <Trash2 className="h-4 w-4" /> {hi ? 'बिज़नेस से हटाएँ' : 'Remove from business'}
        </button>
      )}

      <Confirm
        open={confirmRemove}
        icon="Trash2"
        yesTone="danger"
        text={hi ? `"${m.name}" को इस बिज़नेस से हटाएँ? वे सभी रजिस्टर की पहुँच खो देंगे।` : `Remove "${m.name}" from this business? They will lose access to every register.`}
        onNo={() => setConfirmRemove(false)}
        onYes={async () => {
          setConfirmRemove(false)
          try {
            await removeMember(business, m)
            toast({ text: hi ? `${m.name} को हटाया गया` : `${m.name} removed`, tone: 'info' })
            await onRemoved()
          } catch (e) {
            toast({ text: e instanceof Error ? e.message : (hi ? 'हटाया नहीं जा सका' : 'Could not remove'), tone: 'info' })
          }
        }}
      />
    </div>
  )
}

/** Admin: per-register Editor / Viewer for one member. Saves as soon as something changes. */
function AccessEditor({ m, grants, toast }: { m: OrgMember; grants: MemberGrants | undefined; toast: ReturnType<typeof useToast> }) {
  const { business, categories, lang } = useData()
  const hi = lang === 'hi'
  // Nothing saved yet (added before per-register access): they still have their old role everywhere.
  const [draft, setDraft] = useState<MemberGrants>(() =>
    grants ?? Object.fromEntries(categories.filter(isGrantableRegister).map((c) => [c.id, m.role === 'viewer' ? 'viewer' : 'editor']))
  )
  const [saving, setSaving] = useState(false)

  const apply = async (next: MemberGrants) => {
    const prev = draft
    setDraft(next)
    setSaving(true)
    try {
      await saveMemberGrants(business, m.id, next)
    } catch (e) {
      setDraft(prev)
      toast({ text: e instanceof Error ? e.message : (hi ? 'पहुँच सेव नहीं हो सकी' : 'Could not save access'), tone: 'info' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="apple-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-black/[0.04] px-4 py-2 dark:border-white/[0.06]">
        <span className="text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">
          {hi ? 'रजिस्टर पहुँच' : 'Register access'}
        </span>
        <span className="text-[11px] text-neutral-400">
          {saving ? (hi ? 'सेव हो रहा है…' : 'Saving…') : (hi ? 'अपने आप सेव हो गया' : 'Saved automatically')}
        </span>
      </div>
      <RegisterAccessList value={draft} onChange={apply} />
    </div>
  )
}

/** Member looking at their own access (read only). */
function MyAccess() {
  const { categories, nm, access, lang } = useData()
  const hi = lang === 'hi'
  const regs = categories.filter(isGrantableRegister)
  return (
    <div className="apple-card overflow-hidden">
      <div className="border-b border-black/[0.04] px-4 py-2 text-[11px] font-semibold text-[#8E8E93] dark:border-white/[0.06] dark:text-[#A1A1A6]">
        {hi ? 'रजिस्टर जो आप खोल सकते हैं' : 'Registers you can open'}
      </div>
      {regs.length === 0 ? (
        <p className="p-4 text-sm text-neutral-500">
          {hi ? 'अभी आपके साथ कोई रजिस्टर साझा नहीं किया गया है। एडमिन से पूछें।' : 'No registers shared with you yet. Ask an admin.'}
        </p>
      ) : (
        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
          {regs.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-4 py-2.5">
              <CatIcon icon={c.icon} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-neutral-900 dark:text-white">{nm(c)}</span>
              <LevelTag level={access.canEdit(c.id) ? 'editor' : 'viewer'} hi={hi} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function getPickOptions(hi: boolean): { value: Pick; label: React.ReactNode }[] {
  return [
    { value: 'none', label: hi ? 'कोई नहीं' : 'None' },
    { value: 'viewer', label: <span className="flex items-center justify-center gap-1"><Eye className="h-3 w-3" />{hi ? 'देखें' : 'View'}</span> },
    { value: 'editor', label: <span className="flex items-center justify-center gap-1"><Edit3 className="h-3 w-3" />{hi ? 'बदलें' : 'Edit'}</span> },
  ]
}

/** Every register of the business with a None / View / Edit switch, plus one for all at once. */
function RegisterAccessList({ value, onChange }: { value: MemberGrants; onChange: (g: MemberGrants) => void }) {
  const { categories, nm, lang } = useData()
  const hi = lang === 'hi'
  const pickOptions = useMemo(() => getPickOptions(hi), [hi])
  const regs = useMemo(() => categories.filter(isGrantableRegister), [categories])
  const groups: [string, Category[]][] = [
    [hi ? 'आवक' : 'Money In', regs.filter((c) => c.direction === 'in')],
    [hi ? 'जावक' : 'Money Out', regs.filter((c) => c.direction === 'out')],
  ]
  const subCount = (id: string) => categories.filter((c) => c.parentId === id).length

  const set = (id: string, p: Pick) => {
    const next = { ...value }
    if (p === 'none') delete next[id]
    else next[id] = p
    onChange(next)
  }
  const all = (p: Pick) => onChange(p === 'none' ? {} : Object.fromEntries(regs.map((c) => [c.id, p])))
  const picks = regs.map((c) => value[c.id] ?? 'none')
  const allValue = (picks.length && picks.every((p) => p === picks[0]) ? picks[0] : 'mixed') as Pick

  if (!regs.length) {
    return (
      <p className="p-4 text-sm text-neutral-500">
        {hi ? 'अभी कोई रजिस्टर नहीं है। रजिस्टर में जाकर एक बनाएँ।' : 'No registers yet. Create one under Registers.'}
      </p>
    )
  }

  return (
    <div>
      <div className="flex items-center gap-3 bg-neutral-50 px-4 py-3 dark:bg-[#2C2C2E]/50">
        <span className="min-w-0 flex-1 text-sm font-bold text-neutral-900 dark:text-white">
          {hi ? 'सभी रजिस्टर' : 'All registers'}
        </span>
        <div className="w-[184px] shrink-0"><AppleSegmentedControl<Pick> size="sm" value={allValue} onChange={all} options={pickOptions} /></div>
      </div>
      {groups.filter(([, list]) => list.length).map(([title, list]) => (
        <div key={title}>
          <div className="px-4 pb-1 pt-3 text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">{title}</div>
          <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
            {list.map((c) => {
              const n = subCount(c.id)
              return (
                <div key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  <CatIcon icon={c.icon} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-neutral-900 dark:text-white">{nm(c)}</span>
                    {n > 0 && (
                      <span className="block text-[11px] text-neutral-500">
                        {hi ? `+ ${n} उप-रजिस्टर` : `+ ${n} sub-register${n === 1 ? '' : 's'}`}
                      </span>
                    )}
                  </span>
                  <div className="w-[184px] shrink-0"><AppleSegmentedControl<Pick> size="sm" value={value[c.id] ?? 'none'} onChange={(p) => set(c.id, p)} options={pickOptions} /></div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <p className="flex gap-1.5 px-4 py-3 text-[11px] text-neutral-500">
        <Info className="mt-px h-3 w-3 shrink-0" />
        <span>
          {hi ? (
            <><b>बदलें</b>: एंट्री और रजिस्टर के फ़ील्ड जोड़ें व बदलें। <b>देखें</b>: केवल देखने के लिए। उधार हर सदस्य के साथ साझा होता है।</>
          ) : (
            <><b>Edit</b>: add and change entries and the register&apos;s fields. <b>View</b>: read only. Udhaar is shared with every member.</>
          )}
        </span>
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------

function AddPerson({ cloud, onDone, onCancel }: { cloud: boolean; onDone: (id: string) => void; onCancel: () => void }) {
  const { business, lang } = useData()
  const hi = lang === 'hi'
  const toast = useToast()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<TeamRole>('member')
  const [grants, setGrants] = useState<MemberGrants>({})
  const [busy, setBusy] = useState(false)
  const needPhone = cloud || isCloudEnabled()

  const submit = async () => {
    if (!name.trim()) return toast({ text: hi ? 'उनका नाम लिखें' : 'Enter their name', tone: 'info' })
    if (needPhone && phone.length !== 10) {
      return toast({
        text: hi ? 'उनका 10 अंकों का मोबाइल नंबर लिखें (यही उनका लॉगिन है)' : 'Enter their 10-digit mobile number (it is their login)',
        tone: 'info',
      })
    }
    setBusy(true)
    try {
      const { member, created } = await addMember(business, { name: name.trim(), mobile10: phone, password, role, grants })
      toast({
        text: cloud
          ? created
            ? (hi ? `${member.name} अब ${member.phone} और आपके दिए गए पासवर्ड से साइन इन कर सकते हैं` : `${member.name} can sign in with ${member.phone} and the password you set`)
            : (hi ? `${member.name} का अकाउंट पहले से था। इस बिज़नेस में जोड़ दिया गया।` : `${member.name} already had an account. Added to this business.`)
          : (hi ? `${member.name} जोड़ा गया` : `${member.name} added`),
        tone: 'ok',
      })
      onDone(member.id)
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : (hi ? 'जोड़ा नहीं जा सका' : 'Could not add'), tone: 'info' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="apple-card p-4">
        <div className="mb-3 text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">
          {hi ? 'नया व्यक्ति' : 'New person'}
        </div>
        <Field label={hi ? 'पूरा नाम' : 'Full name'}>
          <TranslitInput value={name} onChange={setName} placeholder={hi ? 'जैसे राहुल शर्मा' : 'e.g. Rahul Sharma'} autoFocus />
        </Field>
        <Field label={needPhone ? (hi ? 'मोबाइल नंबर (उनका लॉगिन)' : 'Mobile number (their login)') : (hi ? 'मोबाइल नंबर (वैकल्पिक)' : 'Mobile number (optional)')}>
          <div className="flex gap-2">
            <div className="flex min-h-[46px] items-center rounded-xl border border-black/10 bg-neutral-100 px-3 text-sm font-bold text-neutral-700 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300">+91</div>
            <input type="tel" inputMode="numeric" autoComplete="off" maxLength={10} value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98xxxxxxxx" className={inputCls} />
          </div>
        </Field>
        {cloud && (
          <Field label={hi ? 'शुरुआती पासवर्ड (केवल नए व्यक्ति के लिए)' : 'Starting password (only for someone new)'}>
            <input type="text" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder={hi ? 'कम से कम 6 अक्षर। उनके साथ साझा करें' : 'At least 6 characters. Share it with them'} className={inputCls} />
          </Field>
        )}
        <div className="mb-1.5 text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
          {hi ? 'भूमिका' : 'Role'}
        </div>
        <AppleSegmentedControl<TeamRole>
          value={role}
          onChange={setRole}
          options={[
            { value: 'member', label: <span className="flex items-center justify-center gap-1.5"><UserRound className="h-3.5 w-3.5" />{hi ? 'सदस्य' : 'Member'}</span> },
            { value: 'admin', label: <span className="flex items-center justify-center gap-1.5"><Shield className="h-3.5 w-3.5" />{hi ? 'एडमिन' : 'Admin'}</span> },
          ]}
        />
        <p className="mt-2 text-xs text-neutral-500">
          {role === 'admin'
            ? (hi ? 'हर रजिस्टर की पूरी पहुँच, नए रजिस्टर बना सकते हैं और टीम संभाल सकते हैं।' : 'Full access to every register, can create registers and manage the team.')
            : (hi ? 'केवल वही रजिस्टर देख सकेंगे जो आप नीचे चुनेंगे।' : 'Sees only the registers you pick below.')}
        </p>
      </div>

      {role === 'member' && (
        <div className="apple-card overflow-hidden">
          <div className="border-b border-black/[0.04] px-4 py-2 text-[11px] font-semibold text-[#8E8E93] dark:border-white/[0.06] dark:text-[#A1A1A6]">
            {hi ? 'रजिस्टर पहुँच' : 'Register access'}
          </div>
          <RegisterAccessList value={grants} onChange={setGrants} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <Btn tone="ghost" onClick={onCancel} disabled={busy}>{hi ? 'रद्द करें' : 'Cancel'}</Btn>
        <Btn tone="blue" onClick={submit} disabled={busy || !name.trim()}>
          {busy ? (hi ? 'जोड़ रहे हैं…' : 'Adding…') : (hi ? 'व्यक्ति जोड़ें' : 'Add person')}
        </Btn>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------

function Avatar({ m, size = 'md' }: { m: OrgMember; size?: 'md' | 'lg' }) {
  return (
    <span className={cx('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-tr from-neutral-200 to-neutral-300 font-bold text-neutral-700 dark:from-neutral-700 dark:to-neutral-600 dark:text-neutral-100',
      size === 'lg' ? 'h-14 w-14 text-lg' : 'h-10 w-10 text-sm')}>
      {m.avatarUrl ? <img src={m.avatarUrl} alt="" className="h-full w-full object-cover" /> : m.name.trim().charAt(0).toUpperCase() || 'U'}
    </span>
  )
}

function YouTag({ hi }: { hi: boolean }) {
  return <span className="shrink-0 rounded-full bg-green-500/15 px-2 py-0.5 text-[10px] font-extrabold text-[#1C7430] dark:text-[#30D158]">{hi ? 'आप' : 'YOU'}</span>
}

function RoleChip({ m, hi }: { m: OrgMember; hi: boolean }) {
  return teamRole(m.role) === 'admin' ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-purple-500/20 bg-purple-500/10 px-2 py-0.5 text-[11px] font-bold text-purple-700 dark:text-purple-300">
      <Shield className="h-3 w-3" />{hi ? 'एडमिन' : 'Admin'}
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-500/20 bg-blue-500/10 px-2 py-0.5 text-[11px] font-bold text-[#007AFF]">
      <UserRound className="h-3 w-3" />{hi ? 'सदस्य' : 'Member'}
    </span>
  )
}

function LevelTag({ level, hi }: { level: RegisterAccess; hi: boolean }) {
  return level === 'editor' ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-bold text-[#007AFF]"><Edit3 className="h-3 w-3" />{hi ? 'बदलें' : 'Editor'}</span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-500/10 px-2 py-0.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-400"><Eye className="h-3 w-3" />{hi ? 'देखें' : 'Viewer'}</span>
  )
}
