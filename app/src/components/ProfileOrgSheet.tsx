'use client'

// Your name and photo, and (admins) the business name. Team, roles and register access live
// on their own screen: /team.

import React, { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { Shield, Lock, AlertCircle, AlertTriangle, Camera, ChevronRight, Trash2, UserRound, Users } from 'lucide-react'
import { db } from '../db/db'
import { markDirty } from '../lib/sync'
import type { Business, MemberRole } from '../db/types'
import { isCloudEnabled, fetchCurrentProfile, updateMyProfile, updateOrgNameCloud } from '../lib/supabase'
import { readStoredAvatar, readStoredUserName, resizeAvatarFile, writeLocalProfile } from '../lib/avatar'
import { deleteBusiness, getRole, isManager, ROLE_CHANGED_EVENT } from '../lib/businesses'
import { getCachedMembers, saveLocalMembers } from '../lib/team'
import { useToast } from '../store'
import { TranslitInput } from './TranslitInput'
import { Btn, Field, Sheet, inputCls } from './ui'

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
  const { t } = useTranslation()
  const toast = useToast()

  const [userName, setUserName] = useState('')
  const [userAvatar, setUserAvatar] = useState('')
  const [userRole, setUserRole] = useState<MemberRole>('owner')
  const [companyName, setCompanyName] = useState(business.name)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

  const isAdmin = isManager(userRole)

  useEffect(() => {
    if (!open) return
    setConfirmDeleteOpen(false)
    setUserName(readStoredUserName())
    setUserAvatar(readStoredAvatar())
    setUserRole(getRole(business.id))
    setCompanyName(business.name)
    if (!isCloudEnabled()) return
    fetchCurrentProfile()
      .then((prof) => {
        if (!prof) return
        setUserName(prof.name)
        setUserAvatar(prof.avatarUrl)
        writeLocalProfile({ name: prof.name, avatarUrl: prof.avatarUrl })
      })
      .catch(() => {})
  }, [open, business])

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
      writeLocalProfile({ name: userName.trim(), avatarUrl: userAvatar })
      if (isCloudEnabled()) await updateMyProfile({ name: userName.trim(), avatarUrl: userAvatar })

      if (isAdmin && companyName.trim() !== business.name) {
        await db.businesses.update(business.id, { name: companyName.trim() })
        await markDirty('businesses', business.id, business.id)
        if (isCloudEnabled()) await updateOrgNameCloud(business.orgId, business.id, companyName.trim())
      }

      // Keep your own row in the saved team list in step.
      const members = await getCachedMembers(business)
      if (members.length) {
        await saveLocalMembers(business, members.map((m) => (m.isCurrentUser ? { ...m, name: userName.trim(), avatarUrl: userAvatar } : m)))
      }

      window.dispatchEvent(new Event(ROLE_CHANGED_EVENT))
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

  const handleAvatarPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingAvatar(true)
    try {
      setUserAvatar(await resizeAvatarFile(file))
    } catch (err) {
      toast({ text: err instanceof Error ? err.message : 'Could not read image', tone: 'info' })
    } finally {
      setUploadingAvatar(false)
    }
  }

  return (
    <>
    <Sheet
      open={open}
      onClose={onClose}
      title={t('profile.title', { defaultValue: 'Profile & Company' })}
      widthCls="md:w-[520px]"
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <Btn tone="ghost" onClick={onClose} disabled={isSaving}>
            {t('act.cancel') || 'Cancel'}
          </Btn>
          <Btn tone="blue" onClick={handleSaveProfile} disabled={isSaving}>
            {isSaving ? 'Saving…' : t('act.saveChanges', { defaultValue: 'Save Changes' })}
          </Btn>
        </div>
      }
    >
      <div className="space-y-4">
        {/* You + photo */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-black/[0.06] bg-neutral-50 p-3.5 dark:border-white/[0.08] dark:bg-[#2C2C2E]/60">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#007AFF] text-base font-extrabold text-white shadow-sm">
              {userAvatar ? (
                <img src={userAvatar} alt={userName} className="h-full w-full object-cover" />
              ) : (
                userName.trim().charAt(0).toUpperCase() || 'U'
              )}
            </div>
            <div className="min-w-0">
              <div className={`truncate text-sm font-bold ${userName.trim() ? 'text-neutral-900 dark:text-white' : 'text-neutral-400 dark:text-neutral-500'}`}>
                {userName.trim() || 'Enter your name'}
              </div>
              <div className="mt-0.5">
                {isAdmin ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-purple-500/20 bg-purple-500/10 px-2 py-0.5 text-[11px] font-bold text-purple-700 dark:text-purple-300">
                    <Shield className="h-3 w-3" /> {userRole === 'owner' ? 'Owner' : 'Admin'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/20 bg-blue-500/10 px-2 py-0.5 text-[11px] font-bold text-[#007AFF]">
                    <UserRound className="h-3 w-3" /> Member
                  </span>
                )}
              </div>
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

        <Field label={t('profile.yourName') || 'Your Name'}>
          <TranslitInput value={userName} onChange={setUserName} placeholder="Enter your name" />
        </Field>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
              {t('profile.companyName') || 'Company / Business Name'}
            </span>
            {isAdmin ? (
              <span className="flex items-center gap-1 text-[11px] font-semibold text-[#007AFF]">
                <Shield className="h-3 w-3" /> Admin Editable
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                <Lock className="h-3 w-3" /> Admin Only
              </span>
            )}
          </div>
          {isAdmin ? (
            <TranslitInput value={companyName} onChange={setCompanyName} placeholder="e.g. Jai Gurudev Traders" />
          ) : (
            <div className="space-y-1.5">
              <input
                type="text"
                disabled
                value={companyName}
                className={`${inputCls} cursor-not-allowed bg-neutral-100 text-neutral-500 opacity-80 dark:bg-neutral-800`}
              />
              <p className="flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                <AlertCircle className="h-3 w-3 shrink-0" />
                <span>Only Admins can change the company name.</span>
              </p>
            </div>
          )}
        </div>

        <Link
          href="/team"
          onClick={onClose}
          className="apple-press flex items-center gap-3 rounded-2xl border border-black/[0.06] bg-white p-3.5 dark:border-white/[0.08] dark:bg-[#1C1C1E]"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#007AFF] text-white">
            <Users className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-neutral-900 dark:text-white">Team & Access</span>
            <span className="block text-xs text-neutral-500">
              {isAdmin ? 'Add people and choose which registers they can open' : 'See the registers you can open'}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 text-neutral-300" />
        </Link>

        {isAdmin && (
          <div className="rounded-2xl border border-[#FF3B30]/20 bg-[#FF3B30]/[0.04] p-3.5 dark:border-[#FF453A]/25 dark:bg-[#FF453A]/[0.08]">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#D70015] dark:text-[#FF453A]">
                  Delete Business
                </div>
                <div className="mt-0.5 text-[11px] text-[#6E6E73] dark:text-[#A1A1A6]">
                  Permanently remove {business.name} and all its entries.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="apple-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#FF3B30]/12 px-3 text-xs font-bold text-[#D70015] transition-colors hover:bg-[#FF3B30]/20 dark:bg-[#FF453A]/20 dark:text-[#FF453A]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>

    <DeleteBusinessModal
      open={confirmDeleteOpen}
      onClose={() => setConfirmDeleteOpen(false)}
      business={business}
      onDeleted={onClose}
    />
    </>
  )
}

export function DeleteBusinessModal({
  open,
  onClose,
  business,
  onDeleted,
}: {
  open: boolean
  onClose: () => void
  business: Pick<Business, 'id' | 'name' | 'orgId'>
  onDeleted?: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [confirmName, setConfirmName] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)

  useEffect(() => {
    if (open) setConfirmName('')
  }, [open])

  if (!open || typeof document === 'undefined') return null

  const handleDeleteBusiness = async () => {
    if (confirmName.trim().toLowerCase() !== business.name.trim().toLowerCase()) return
    setIsDeleting(true)
    try {
      const outcome = await deleteBusiness(business)
      onClose()
      onDeleted?.()
      toast({ text: `"${business.name}" deleted`, tone: 'ok' })
      if (outcome === 'empty' && typeof window !== 'undefined') {
        window.location.href = '/'
      }
    } catch (err) {
      toast({
        text: err instanceof Error ? err.message : 'Could not delete business',
        tone: 'info',
      })
    } finally {
      setIsDeleting(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={() => !isDeleting && onClose()}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-biz-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl dark:bg-[#1C1C1E]"
      >
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FF3B30]/12 text-[#FF3B30] dark:bg-[#FF453A]/20 dark:text-[#FF453A]">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h3 id="delete-biz-title" className="text-base font-bold text-neutral-900 dark:text-white">
            Delete &ldquo;{business.name}&rdquo;?
          </h3>
        </div>

        <p className="text-xs leading-relaxed text-[#6E6E73] dark:text-[#A1A1A6]">
          This will permanently delete <strong className="text-neutral-900 dark:text-white">{business.name}</strong> along with all its entries, registers, contacts, and team access. This action cannot be undone.
        </p>

        <div className="mt-4">
          <label className="mb-1.5 block text-[11px] font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
            Type <span className="font-bold text-neutral-900 dark:text-white">{business.name}</span> to confirm
          </label>
          <input
            type="text"
            autoFocus
            value={confirmName}
            onChange={(e) => setConfirmName(e.target.value)}
            placeholder={business.name}
            disabled={isDeleting}
            className={`${inputCls} h-10 text-base sm:text-sm`}
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <Btn
            tone="ghost"
            onClick={onClose}
            disabled={isDeleting}
          >
            {t('act.cancel') || 'Cancel'}
          </Btn>
          <Btn
            tone="danger"
            onClick={handleDeleteBusiness}
            disabled={
              isDeleting ||
              confirmName.trim().toLowerCase() !== business.name.trim().toLowerCase()
            }
          >
            {isDeleting ? 'Deleting…' : 'Delete Permanently'}
          </Btn>
        </div>
      </div>
    </div>,
    document.body
  )
}
