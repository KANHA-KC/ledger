'use client'

import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import {
  User,
  Building2,
  Shield,
  ShieldAlert,
  UserPlus,
  Trash2,
  Check,
  Edit3,
  Eye,
  Lock,
  ArrowRightLeft,
  Users,
  Smartphone,
  Mail,
  AlertCircle,
  Camera,
} from 'lucide-react'
import { db, getSetting, setSetting, uuid } from '../db/db'
import { markDirty } from '../lib/sync'
import type { Business, MemberRole, OrgMember } from '../db/types'
import {
  isCloudEnabled,
  fetchCurrentProfile,
  fetchOrgMembers,
  inviteMemberCloud,
  removeMemberCloud,
  updateMyProfile,
  updateOrgNameCloud,
} from '../lib/supabase'
import { readStoredAvatar, readStoredUserName, resizeAvatarFile, writeLocalProfile } from '../lib/avatar'
import { getRole, isManager, roleIsCloudManaged, setRole } from '../lib/businesses'
import { normalizePhone } from '../lib/auth'
import { useToast } from '../store'
import { TranslitInput } from './TranslitInput'
import { Btn, Confirm, Field, Sheet, cx, inputCls } from './ui'
import { AppleSegmentedControl } from './apple/AppleSegmentedControl'


export function ProfileOrgSheet({
  open,
  onClose,
  business,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  business: Business
  onSaved?: () => void
}) {
  const { t, i18n } = useTranslation()
  const toast = useToast()

  // Active Tab: 'profile' or 'team'
  const [tab, setTab] = useState<'profile' | 'team'>('profile')

  // User Profile State
  const [userName, setUserName] = useState('Dilip Chandravanshi')
  const [userAvatar, setUserAvatar] = useState('')
  const [userRole, setUserRole] = useState<MemberRole>('admin')
  const [companyName, setCompanyName] = useState(business.name)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)

  // Team Members State
  const [members, setMembers] = useState<OrgMember[]>([])
  const [showAddMember, setShowAddMember] = useState(false)
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberPhone, setNewMemberPhone] = useState('')
  const [newMemberRole, setNewMemberRole] = useState<MemberRole>('editor')
  const [newMemberPassword, setNewMemberPassword] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<OrgMember | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const isAdmin = isManager(userRole)
  // Signed in to the cloud: your role in this shop comes from the server and cannot be changed here.
  const cloudManaged = roleIsCloudManaged(business)
  // The offline team list is kept per shop (per org once it is on the cloud).
  const ORG_MEMBERS_KEY = `org_members_${business.orgId ?? business.id}`

  // Load initial profile and team members from storage / cloud
  useEffect(() => {
    if (!open) return

    setUserName(readStoredUserName())
    setUserAvatar(readStoredAvatar())
    setUserRole(getRole(business.id))
    setCompanyName(business.name)

    ;(async () => {
      if (isCloudEnabled()) {
        try {
          const prof = await fetchCurrentProfile()
          if (prof) {
            setUserName(prof.name)
            setUserAvatar(prof.avatarUrl)
            writeLocalProfile({ name: prof.name, avatarUrl: prof.avatarUrl })
          }
        } catch {
          /* ignore */
        }
      }
      if (business.orgId && isCloudEnabled()) {
        try {
          const cloudData = await fetchOrgMembers(business.orgId)
          if (cloudData && cloudData.members.length > 0) {
            const mappedMembers: OrgMember[] = cloudData.members.map((m) => ({
              id: m.userId,
              name: m.name,
              phone: m.phone,
              avatarUrl: m.avatarUrl,
              role: m.role,
              addedAt: new Date().toISOString(),
              isCurrentUser: m.isCurrentUser,
            }))
            setMembers(mappedMembers)
            const currentMem = cloudData.members.find((m) => m.isCurrentUser)
            if (currentMem) {
              setUserName(currentMem.name)
              if (currentMem.avatarUrl) setUserAvatar(currentMem.avatarUrl)
              setUserRole(currentMem.role)
              writeLocalProfile({ name: currentMem.name, avatarUrl: currentMem.avatarUrl || undefined })
              setRole(business.id, currentMem.role)
            }
            return
          }
        } catch (e) {
          console.warn('[ProfileOrgSheet] Cloud members fetch fallback:', e)
        }
      }

      const initialDefaultMembers: OrgMember[] = [
        {
          id: 'member-owner',
          name: localStorage.getItem('hisaab_user_name') || 'Dilip Chandravanshi',
          phone: business.ownerPhone ? `+91 ${business.ownerPhone}` : '+91 9876543210',
          role: 'admin',
          addedAt: new Date().toISOString(),
          isCurrentUser: true,
        },
        {
          id: 'member-editor-1',
          name: 'Ramesh Kumar (Data Entry)',
          phone: '+91 9811223344',
          role: 'editor',
          addedAt: new Date().toISOString(),
        },
        {
          id: 'member-viewer-1',
          name: 'Anita Verma (Accountant)',
          phone: '+91 9877001122',
          role: 'viewer',
          addedAt: new Date().toISOString(),
        },
      ]

      const stored = await getSetting<OrgMember[]>(ORG_MEMBERS_KEY, initialDefaultMembers)
      setMembers(stored)
    })()
  }, [open, business])

  // Save Profile & Company Changes
  const handleSaveProfile = async () => {
    if (!userName.trim()) {
      toast({ text: 'User name cannot be empty', tone: 'info' })
      return
    }

    if (isAdmin && !companyName.trim()) {
      toast({ text: 'Company name cannot be empty', tone: 'info' })
      return
    }

    setIsSaving(true)
    try {
      // 1. Update localStorage & cloud profile (name + avatar)
      writeLocalProfile({ name: userName.trim(), avatarUrl: userAvatar })
      if (!cloudManaged) setRole(business.id, userRole)
      if (isCloudEnabled()) {
        await updateMyProfile({ name: userName.trim(), avatarUrl: userAvatar })
      }

      // 2. If Admin, update business/org name in Dexie & Supabase
      if (isAdmin && companyName.trim() !== business.name) {
        await db.businesses.update(business.id, { name: companyName.trim() })
        await markDirty('businesses', business.id, business.id)
        if (isCloudEnabled()) {
          await updateOrgNameCloud(business.orgId, business.id, companyName.trim())
        }
      }

      // 3. Update current user entry in team members
      const updatedMembers = members.map((m) =>
        m.isCurrentUser || m.id === 'member-owner'
          ? { ...m, name: userName.trim(), role: userRole }
          : m
      )
      await setSetting(ORG_MEMBERS_KEY, updatedMembers)
      setMembers(updatedMembers)

      // Broadcast update event so headers & screens refresh instantly
      window.dispatchEvent(new Event('registerbook_user_updated'))

      toast({ text: t('profile.saved') || 'Profile & Organization updated successfully', tone: 'ok' })
      onSaved?.()
      onClose()
    } catch (err) {
      console.error('Failed to save profile:', err)
      toast({ text: 'Failed to save changes', tone: 'info' })
    } finally {
      setIsSaving(false)
    }
  }

  // Add a new member to organization
  const handleAddMember = async () => {
    if (!newMemberName.trim()) {
      toast({ text: 'Member name is required', tone: 'info' })
      return
    }

    const digits = newMemberPhone.replace(/\D/g, '').slice(-10)
    if (isCloudEnabled() && business.orgId && digits.length !== 10) {
      toast({ text: 'Enter their 10-digit mobile number (it is their login)', tone: 'info' })
      return
    }
    const mobile = digits.length === 10 ? normalizePhone(digits) : ''
    if (business.orgId && isCloudEnabled() && mobile) {
      try {
        const r = await inviteMemberCloud(business.orgId, mobile, newMemberRole, newMemberPassword, newMemberName.trim())
        setNewMemberPassword('')
        toast({
          text: r.created
            ? `${mobile} can now sign in with this mobile number and the password you set.`
            : `${mobile} already had an account. Added to this shop.`,
          tone: 'ok',
        })
      } catch (err: any) {
        console.error('Failed to send cloud invite:', err)
        toast({ text: err.message || 'Failed to add member', tone: 'info' })
        return
      }
    }

    const newMember: OrgMember = {
      id: uuid(),
      name: newMemberName.trim(),
      phone: mobile ? mobile.replace(/^\+91/, '+91 ') : newMemberPhone.trim() || undefined,
      role: newMemberRole,
      addedAt: new Date().toISOString(),
    }

    const updated = [...members, newMember]
    setMembers(updated)
    await setSetting(ORG_MEMBERS_KEY, updated)

    setNewMemberName('')
    setNewMemberPhone('')
    setNewMemberRole('editor')
    setShowAddMember(false)

    toast({
      text: `${newMember.name} added as ${getRoleLabel(newMember.role)}`,
      tone: 'ok',
    })
  }

  // Change existing member role
  const handleChangeMemberRole = async (memberId: string, role: MemberRole) => {
    const updated = members.map((m) => (m.id === memberId ? { ...m, role } : m))
    setMembers(updated)
    await setSetting(ORG_MEMBERS_KEY, updated)

    // If changing current user's role (device-only shops; cloud roles are set by the server)
    const member = members.find((m) => m.id === memberId)
    if (!cloudManaged && (member?.isCurrentUser || member?.name === userName)) {
      setUserRole(role)
      setRole(business.id, role)
    }

    toast({ text: 'Member role updated', tone: 'info' })
  }

  // Remove member
  const handleConfirmDeleteMember = async () => {
    if (!deleteTarget) return

    if (business.orgId && isCloudEnabled() && deleteTarget.id) {
      try {
        await removeMemberCloud(business.orgId, deleteTarget.id)
      } catch (err) {
        console.warn('Could not remove from cloud (offline/mock):', err)
      }
    }

    const updated = members.filter((m) => m.id !== deleteTarget.id)
    setMembers(updated)
    await setSetting(ORG_MEMBERS_KEY, updated)
    setDeleteTarget(null)
    toast({ text: `${deleteTarget.name} removed from organization`, tone: 'info' })
  }

  // Switch Active Persona/User
  const handleSwitchToMember = (m: OrgMember) => {
    if (cloudManaged) return // a real login decides who you are
    setUserName(m.name)
    setUserRole(m.role)
    localStorage.setItem('hisaab_user_name', m.name)
    setRole(business.id, m.role)

    // Update isCurrentUser flag
    const updated = members.map((mem) => ({
      ...mem,
      isCurrentUser: mem.id === m.id,
    }))
    setMembers(updated)
    setSetting(ORG_MEMBERS_KEY, updated)

    window.dispatchEvent(new Event('registerbook_user_updated'))
    toast({
      text: `Switched active user to ${m.name} (${getRoleLabel(m.role)})`,
      tone: 'ok',
    })
  }

  const handleAvatarPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingAvatar(true)
    try {
      const dataUrl = await resizeAvatarFile(file)
      setUserAvatar(dataUrl)
    } catch (err) {
      toast({ text: err instanceof Error ? err.message : 'Could not read image', tone: 'info' })
    } finally {
      setUploadingAvatar(false)
    }
  }

  const getRoleLabel = (role: MemberRole) => {
    switch (role) {
      case 'owner':
      case 'admin':
        return 'Admin'
      case 'editor':
        return 'Editor (Data Entry)'
      case 'viewer':
        return 'Viewer (Read-only)'
    }
  }

  const getRoleBadge = (role: MemberRole) => {
    switch (role) {
      case 'owner':
      case 'admin':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 px-2 py-0.5 text-[11px] font-bold text-purple-700 dark:text-purple-300 border border-purple-500/20">
            <Shield className="h-3 w-3" />
            <span>Admin</span>
          </span>
        )
      case 'editor':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-bold text-[#007AFF] border border-blue-500/20">
            <Edit3 className="h-3 w-3" />
            <span>Editor (Data Entry)</span>
          </span>
        )
      case 'viewer':
        return (
          <span className="inline-flex items-center gap-1 rounded-full bg-neutral-500/10 px-2 py-0.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-400 border border-neutral-500/20">
            <Eye className="h-3 w-3" />
            <span>Viewer</span>
          </span>
        )
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('profile.settingsTitle') || 'Profile & Organization Settings'}
      widthCls="md:w-[560px]"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Btn tone="ghost" onClick={onClose} disabled={isSaving}>
            {t('act.cancel') || 'Cancel'}
          </Btn>
          <Btn tone="blue" onClick={handleSaveProfile} disabled={isSaving}>
            {isSaving
              ? 'Saving…'
              : t('act.saveChanges', { defaultValue: 'Save Changes' })}
          </Btn>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Apple Segmented Control for Tabs */}
        <AppleSegmentedControl
          value={tab}
          onChange={(v) => setTab(v as 'profile' | 'team')}
          options={[
            {
              value: 'profile',
              label: (
                <span className="flex items-center justify-center gap-1.5 font-bold">
                  <User className="h-3.5 w-3.5" />
                  <span>Profile & Company</span>
                </span>
              ),
            },
            {
              value: 'team',
              label: (
                <span className="flex items-center justify-center gap-1.5 font-bold">
                  <Users className="h-3.5 w-3.5" />
                  <span>Team & Roles ({members.length})</span>
                </span>
              ),
            },
          ]}
        />

        {/* TAB 1: PROFILE & COMPANY INFO */}
        {tab === 'profile' && (
          <div className="space-y-4">
            {/* Active User Persona Banner + Profile Picture Picker */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-black/[0.06] bg-neutral-50 p-3.5 dark:border-white/[0.08] dark:bg-[#2C2C2E]/60">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#007AFF] text-base font-extrabold text-white shadow-sm">
                  {userAvatar ? (
                    <img src={userAvatar} alt={userName} className="h-full w-full object-cover" />
                  ) : (
                    userName.trim() ? userName.trim().charAt(0).toUpperCase() : 'U'
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-neutral-900 dark:text-white">
                    {userName}
                  </div>
                  <div className="mt-0.5">{getRoleBadge(userRole)}</div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <label className="apple-press inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#007AFF]/10 px-2.5 text-xs font-semibold text-[#007AFF] hover:bg-[#007AFF]/15 dark:bg-[#0A84FF]/15 dark:text-[#0A84FF]">
                  <Camera className="h-3.5 w-3.5" />
                  <span>{uploadingAvatar ? 'Loading…' : userAvatar ? 'Change' : 'Photo'}</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleAvatarPick} disabled={uploadingAvatar} />
                </label>
                {userAvatar && (
                  <button
                    type="button"
                    onClick={() => setUserAvatar('')}
                    className="apple-press h-8 rounded-lg px-2 text-xs font-semibold text-neutral-500 hover:bg-neutral-200/70 dark:hover:bg-neutral-700"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            {/* Field: Your Full Name */}
            <Field label={t('profile.yourName') || 'Your Name'}>
              <TranslitInput
                value={userName}
                onChange={setUserName}
                placeholder="e.g. Dilip Chandravanshi"
              />
            </Field>

            {/* Field: Company / Organization Name */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
                  {t('profile.companyName') || 'Company / Business Name'}
                </span>
                {isAdmin ? (
                  <span className="text-[11px] font-semibold text-[#007AFF] flex items-center gap-1">
                    <Shield className="h-3 w-3" /> Admin Editable
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <Lock className="h-3 w-3" /> Admin Only
                  </span>
                )}
              </div>
              {isAdmin ? (
                <TranslitInput
                  value={companyName}
                  onChange={setCompanyName}
                  placeholder="e.g. Jai Gurudev Traders"
                />
              ) : (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    disabled
                    value={companyName}
                    className={`${inputCls} bg-neutral-100 dark:bg-neutral-800 text-neutral-500 cursor-not-allowed opacity-80`}
                  />
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    <span>Only Admins can change the company name. You are currently logged in as a {getRoleLabel(userRole)}.</span>
                  </p>
                </div>
              )}
            </div>

            {/* Field: Your Role */}
            <Field label={t('profile.role') || 'Your Role in Organization'}>
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    id: 'admin' as MemberRole,
                    title: 'Admin',
                    sub: 'Full access & settings',
                    icon: Shield,
                    color: 'text-purple-600 dark:text-purple-400',
                  },
                  {
                    id: 'editor' as MemberRole,
                    title: 'Editor',
                    sub: 'Data entry person',
                    icon: Edit3,
                    color: 'text-[#007AFF]',
                  },
                  {
                    id: 'viewer' as MemberRole,
                    title: 'Viewer',
                    sub: 'View only access',
                    icon: Eye,
                    color: 'text-neutral-600 dark:text-neutral-400',
                  },
                ].map((r) => {
                  const Icon = r.icon
                  const active = userRole === r.id || (r.id === 'admin' && userRole === 'owner')
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={cloudManaged}
                      onClick={() => !cloudManaged && setUserRole(r.id)}
                      className={`apple-press flex flex-col items-center justify-center gap-1 rounded-2xl border p-3 text-center transition-all ${
                        active
                          ? 'border-[#007AFF] bg-[#007AFF]/10 shadow-sm ring-2 ring-[#007AFF]'
                          : 'border-black/[0.06] bg-neutral-50 hover:bg-neutral-100 dark:border-white/[0.08] dark:bg-neutral-800 dark:hover:bg-neutral-700'
                      }`}
                    >
                      <Icon className={`h-5 w-5 ${r.color}`} />
                      <span className="text-xs font-bold text-neutral-900 dark:text-white">
                        {r.title}
                      </span>
                      <span className="text-[10px] text-neutral-500 leading-tight">
                        {r.sub}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Field>
          </div>
        )}

        {/* TAB 2: ORGANIZATION TEAM & ROLES */}
        {tab === 'team' && (
          <div className="space-y-4">
            {/* Header with Permissions Summary & Add Button */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Organization Members
                </h3>
                <p className="text-xs text-neutral-500">
                  {isAdmin
                    ? 'You can add people as Editors (data entry) or Viewers'
                    : 'Viewing organization member directory'}
                </p>
              </div>

              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => setShowAddMember(!showAddMember)}
                  className="apple-press inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#007AFF] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#0066CC]"
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" />
                  <span>Add Person</span>
                </button>
              ) : (
                <span className="shrink-0 whitespace-nowrap rounded-full bg-neutral-200/60 px-2.5 py-1 text-[11px] font-semibold text-neutral-500 dark:bg-neutral-800">
                  Admin Only to Add
                </span>
              )}
            </div>

            {/* Add Person Drawer / Sub-Form */}
            {showAddMember && isAdmin && (
              <div className="space-y-3.5 rounded-2xl border border-[#007AFF]/25 bg-[#007AFF]/5 p-4 dark:border-[#007AFF]/35 dark:bg-[#007AFF]/10 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between border-b border-black/[0.04] pb-2 dark:border-white/[0.06]">
                  <span className="text-xs font-bold text-[#007AFF]">
                    Add New Team Member
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddMember(false)}
                    className="apple-press text-xs font-semibold text-neutral-400 hover:text-neutral-700"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Field label="Full Name">
                    <TranslitInput
                      value={newMemberName}
                      onChange={setNewMemberName}
                      placeholder="e.g. Rahul Sharma"
                      autoFocus
                    />
                  </Field>

                  <Field label={isCloudEnabled() ? 'Mobile number (their login)' : 'Phone / Mobile (Optional)'}>
                    <div className="flex gap-2">
                      <div className="flex min-h-[46px] items-center rounded-xl border border-black/10 bg-neutral-100 px-3 text-sm font-bold text-neutral-700 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300">+91</div>
                      <input
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        maxLength={10}
                        value={newMemberPhone}
                        onChange={(e) => setNewMemberPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="98xxxxxxxx"
                        className={inputCls}
                      />
                    </div>
                  </Field>
                </div>

                {isCloudEnabled() && (
                  <Field label="Starting password (only for someone new)">
                    <input
                      type="text"
                      autoComplete="new-password"
                      value={newMemberPassword}
                      onChange={(e) => setNewMemberPassword(e.target.value)}
                      placeholder="At least 6 characters — share it with them"
                      className={inputCls}
                    />
                  </Field>
                )}

                <Field label="Select Role in Organization">
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setNewMemberRole('editor')}
                      className={`apple-press flex flex-col items-center justify-center rounded-xl border p-2 text-center transition-all ${
                        newMemberRole === 'editor'
                          ? 'border-[#007AFF] bg-[#007AFF]/10 shadow-sm ring-1 ring-[#007AFF]'
                          : 'border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-[#2C2C2E]'
                      }`}
                    >
                      <Edit3 className="h-4 w-4 text-[#007AFF] mb-0.5" />
                      <span className="text-xs font-bold text-neutral-900 dark:text-white">Editor</span>
                      <span className="text-[10px] text-neutral-500">Data Entry Person</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setNewMemberRole('viewer')}
                      className={`apple-press flex flex-col items-center justify-center rounded-xl border p-2 text-center transition-all ${
                        newMemberRole === 'viewer'
                          ? 'border-[#007AFF] bg-[#007AFF]/10 shadow-sm ring-1 ring-[#007AFF]'
                          : 'border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-[#2C2C2E]'
                      }`}
                    >
                      <Eye className="h-4 w-4 text-neutral-600 dark:text-neutral-300 mb-0.5" />
                      <span className="text-xs font-bold text-neutral-900 dark:text-white">Viewer</span>
                      <span className="text-[10px] text-neutral-500">View Reports Only</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setNewMemberRole('admin')}
                      className={`apple-press flex flex-col items-center justify-center rounded-xl border p-2 text-center transition-all ${
                        newMemberRole === 'admin'
                          ? 'border-[#007AFF] bg-[#007AFF]/10 shadow-sm ring-1 ring-[#007AFF]'
                          : 'border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-[#2C2C2E]'
                      }`}
                    >
                      <Shield className="h-4 w-4 text-purple-600 dark:text-purple-400 mb-0.5" />
                      <span className="text-xs font-bold text-neutral-900 dark:text-white">Admin</span>
                      <span className="text-[10px] text-neutral-500">Co-Manager</span>
                    </button>
                  </div>
                </Field>

                <div className="flex justify-end pt-1">
                  <Btn tone="blue" onClick={handleAddMember}>
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    <span>Confirm & Add Member</span>
                  </Btn>
                </div>
              </div>
            )}

            {/* Member List */}
            <div className="divide-y divide-black/[0.04] overflow-hidden rounded-2xl border border-black/[0.06] bg-white dark:divide-white/[0.06] dark:border-white/[0.08] dark:bg-[#1C1C1E]">
              {members.map((m) => {
                const isCurrent = m.isCurrentUser || m.name === userName
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 p-3.5 transition-colors hover:bg-neutral-50/70 dark:hover:bg-[#2C2C2E]/60"
                  >
                    {/* Left: Avatar & Member Info */}
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-tr from-neutral-200 to-neutral-300 text-sm font-bold text-neutral-700 dark:from-neutral-700 dark:to-neutral-600 dark:text-neutral-100 shadow-sm">
                        {m.avatarUrl ? (
                          <img src={m.avatarUrl} alt={m.name} className="h-full w-full object-cover" />
                        ) : (
                          m.name.trim() ? m.name.trim().charAt(0).toUpperCase() : 'U'
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-nowrap">
                          <span className="truncate text-sm font-bold text-neutral-900 dark:text-white">
                            {m.name}
                          </span>
                          {isCurrent && (
                            <span className="shrink-0 rounded-full bg-green-500/15 px-2 py-0.5 text-[10px] font-extrabold text-[#1C7430] dark:text-[#30D158]">
                              YOU
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-neutral-500 whitespace-nowrap overflow-hidden">
                          {m.phone && (
                            <span className="flex items-center gap-1 shrink-0">
                              <Smartphone className="h-3 w-3 text-neutral-400" />
                              <span>{m.phone}</span>
                            </span>
                          )}
                          {!isAdmin && (
                            <>
                              <span>·</span>
                              <span className="shrink-0">{getRoleBadge(m.role)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Actions */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Switch Active User button */}
                      {!isCurrent && !cloudManaged && (
                        <button
                          type="button"
                          onClick={() => handleSwitchToMember(m)}
                          className="apple-press inline-flex h-8 items-center gap-1 rounded-lg border border-black/[0.08] bg-white px-2.5 text-xs font-semibold text-neutral-700 shadow-sm hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-neutral-200 whitespace-nowrap"
                          title="Switch active user session"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5 text-[#007AFF] shrink-0" />
                          <span>Switch</span>
                        </button>
                      )}

                      {/* Admin role change control */}
                      {isAdmin && !cloudManaged ? (
                        <select
                          value={m.role}
                          onChange={(e) => handleChangeMemberRole(m.id, e.target.value as MemberRole)}
                          className="apple-press h-8 rounded-lg border border-black/[0.08] bg-white px-2.5 text-xs font-semibold text-neutral-800 shadow-sm outline-none dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-neutral-200 cursor-pointer"
                        >
                          <option value="admin">Admin</option>
                          <option value="editor">Editor</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      ) : null}

                      {/* Admin delete member (cannot delete if only 1 member left) */}
                      {isAdmin && members.length > 1 && !isCurrent && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          className="apple-press inline-flex h-8 w-8 items-center justify-center rounded-lg border border-black/[0.06] bg-white text-neutral-400 hover:text-[#FF3B30] hover:border-red-200 dark:border-white/[0.08] dark:bg-[#2C2C2E] dark:hover:text-[#FF453A] shrink-0"
                          title="Remove from Organization"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Confirmation to remove member */}
      <Confirm
        open={!!deleteTarget}
        icon="Trash2"
        yesTone="danger"
        text={`Remove "${deleteTarget?.name}" from your organization? They will lose access to this ledger.`}
        onNo={() => setDeleteTarget(null)}
        onYes={handleConfirmDeleteMember}
      />
    </Sheet>
  )
}
