'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Globe,
  Sun,
  Lock,
  Download,
  HelpCircle,
  AlertTriangle,
  ChevronRight,
  Shield,
  Smartphone,
  Check,
  Cloud,
  Database,
  Users,
  Edit3,
  Eye,
  BookOpen,
  BarChart3,
  BookCopy,
  LogOut,
  Camera,
  Pencil,
} from 'lucide-react'
import { ProfileOrgSheet } from '../components/ProfileOrgSheet'
import { LogOutDialog } from '../components/LogOutDialog'
import { CloudSyncCard } from '../components/CloudSyncCard'
import { BusinessSwitcher } from '../components/BusinessSwitcher'
import { getRole, isManager } from '../lib/businesses'
import type { MemberRole } from '../db/types'
import { AdminLink } from '../components/AdminLink'
import { db, getSetting, setSetting } from '../db/db'
import { useData, useToast } from '../store'
import { setLanguage } from '../i18n'
import { checkPin, hasPin, setPin } from '../lib/auth'
import { fetchCurrentProfile, isCloudEnabled, updateMyProfile } from '../lib/supabase'
import { readStoredAvatar, readStoredUserName, resizeAvatarFile, writeLocalProfile } from '../lib/avatar'
import { exportAll } from '../lib/export'
import { exportLocalDeviceBackup } from '../lib/backup'
import { BackupSheet } from '../components/BackupSheet'
import { daysBetween, todayISO } from '../lib/format'
import { syncEnabled } from '../lib/sync'
import { Btn, Chip, Confirm, Sheet, inputCls } from '../components/ui'
import { AppleListItem } from '../components/apple/AppleListItem'
import { AppleSegmentedControl } from '../components/apple/AppleSegmentedControl'
import { PinPad } from './PinPad'

export function More({
  onLock,
  onSettings,
}: {
  onLock: () => void
  onSettings: (s: { numerals: 'latn' | 'deva'; highContrast: boolean }) => void
}) {
  const { t, i18n } = useTranslation()
  const { business } = useData()
  const toast = useToast()
  const numerals =
    useLiveQuery(() => getSetting<'latn' | 'deva'>('numerals', 'latn'), []) ?? 'latn'
  const hc = useLiveQuery(() => getSetting('highContrast', false), []) ?? false
  const pending =
    useLiveQuery(
      () => db.txns.where('businessId').equals(business.id).filter((t) => t.syncStatus === 'pending').count(),
      [business.id],
    ) ?? 0
  const [pinStep, setPinStep] = useState<'old' | 'new' | null>(null)
  const [pinErr, setPinErr] = useState('')
  const [reset, setReset] = useState(false)
  const [resetText, setResetText] = useState('')
  const [lockAsk, setLockAsk] = useState(false)
  const [pinOn, setPinOn] = useState(true)
  useEffect(() => {
    hasPin().then(setPinOn)
  }, [])
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [backupOpen, setBackupOpen] = useState(false)
  const [profileSheetOpen, setProfileSheetOpen] = useState(false)
  const [logOutOpen, setLogOutOpen] = useState(false)
  const [currentUserName, setCurrentUserName] = useState('Dilip Chandravanshi')
  const [currentUserAvatar, setCurrentUserAvatar] = useState('')
  const [currentUserRole, setCurrentUserRole] = useState<MemberRole>(() => getRole(business.id))
  const [cloudPhone, setCloudPhone] = useState('')
  useEffect(() => {
    if (!isCloudEnabled()) return
    let alive = true
    fetchCurrentProfile()
      .then((p) => {
        if (!alive || !p) return
        setCloudPhone(p.phone.replace(/\D/g, '').slice(-10))
        setCurrentUserName(p.name)
        setCurrentUserAvatar(p.avatarUrl)
        writeLocalProfile({ name: p.name, avatarUrl: p.avatarUrl })
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  const shownPhone = (business.ownerPhone || cloudPhone || '').replace(/\D/g, '').slice(-10)
  const trialDays = Math.max(0, daysBetween(todayISO(), business.trialEndsAt))

  useEffect(() => {
    try {
      const th = localStorage.getItem('theme')
      if (th === 'dark') setTheme('dark')
    } catch {}

    const syncUser = () => {
      setCurrentUserName(readStoredUserName())
      setCurrentUserAvatar(readStoredAvatar())
      setCurrentUserRole(getRole(business.id))
    }
    syncUser()
    window.addEventListener('registerbook_user_updated', syncUser)
    return () => window.removeEventListener('registerbook_user_updated', syncUser)
  }, [business.id])

  const handleQuickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const dataUrl = await resizeAvatarFile(file)
      setCurrentUserAvatar(dataUrl)
      writeLocalProfile({ avatarUrl: dataUrl })
      if (isCloudEnabled()) {
        await updateMyProfile({ avatarUrl: dataUrl })
      }
      window.dispatchEvent(new Event('registerbook_user_updated'))
      toast({ text: 'Profile picture updated', tone: 'ok' })
    } catch (err) {
      toast({ text: err instanceof Error ? err.message : 'Could not update picture', tone: 'info' })
    }
  }

  const links = [
    { to: '/entries', icon: BookOpen, label: t('nav.entries') || 'Entries', bg: 'bg-[#007AFF]' },
    { to: '/reports', icon: BarChart3, label: t('nav.reports') || 'Reports', bg: 'bg-[#007AFF]' },
    { to: '/categories', icon: BookCopy, label: t('nav.categories') || 'Registers', bg: 'bg-[#007AFF]' },
  ]

  return (
    <div className="space-y-5">
      {/* Settings Header */}
      <div>
        <h1 className="apple-large-title text-neutral-900 dark:text-white">
          {t('more.title') || 'Settings'}
        </h1>
        <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6]">Preferences, security, and data management</p>
      </div>

      {/* Business Profile Inset Card */}
      <div className="apple-card p-4">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-3.5">
            <label
              className="apple-press relative flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#007AFF] text-xl font-extrabold text-white shadow-sm ring-2 ring-black/[0.06] dark:ring-white/[0.1]"
              title="Change profile picture"
            >
              {currentUserAvatar ? (
                <img src={currentUserAvatar} alt={currentUserName} className="h-full w-full rounded-full object-cover" />
              ) : (
                currentUserName.trim().charAt(0).toUpperCase() || 'D'
              )}
              <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-neutral-700 shadow ring-1 ring-black/10 dark:bg-[#2C2C2E] dark:text-neutral-200 dark:ring-white/15">
                <Camera className="h-3 w-3" />
              </span>
              <input type="file" accept="image/*" className="hidden" onChange={handleQuickAvatar} />
            </label>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-base font-bold leading-snug text-neutral-900 dark:text-white">
                  {business.name}
                </span>
                <button
                  type="button"
                  onClick={() => setProfileSheetOpen(true)}
                  aria-label="Edit name and organisation"
                  className="apple-press flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-[#007AFF] dark:hover:bg-[#2C2C2E]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="truncate font-semibold text-neutral-800 dark:text-neutral-200">
                  {currentUserName}
                </span>
                {isManager(currentUserRole) ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-purple-500/20 bg-purple-500/10 px-2 py-0.5 text-[11px] font-bold text-purple-700 dark:text-purple-300">
                    <Shield className="h-3 w-3 shrink-0" />
                    <span>Admin</span>
                  </span>
                ) : currentUserRole === 'editor' ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-blue-500/20 bg-blue-500/10 px-2 py-0.5 text-[11px] font-bold text-[#007AFF]">
                    <Edit3 className="h-3 w-3 shrink-0" />
                    <span>Editor</span>
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-neutral-500/20 bg-neutral-500/10 px-2 py-0.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-400">
                    <Eye className="h-3 w-3 shrink-0" />
                    <span>Viewer</span>
                  </span>
                )}
              </div>
              {shownPhone && (
                <div className="flex items-center gap-1 text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                  <Smartphone className="h-3 w-3 shrink-0 text-[#8E8E93]" />
                  <span className="tabular-numbers">+91 {shownPhone}</span>
                </div>
              )}
            </div>
          </div>
          {/* Profile & Organization Settings, and Log out */}
          <div className="grid grid-cols-2 gap-2.5 border-t border-black/[0.05] pt-3.5 dark:border-white/[0.08] sm:flex sm:shrink-0 sm:items-center sm:gap-2 sm:border-t-0 sm:pt-0">
            <button
              type="button"
              onClick={() => setProfileSheetOpen(true)}
              className="apple-press inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#007AFF]/10 px-3.5 text-xs font-bold text-[#007AFF] transition-colors hover:bg-[#007AFF]/15 dark:bg-[#0A84FF]/15 dark:text-[#0A84FF] dark:hover:bg-[#0A84FF]/25 sm:h-9"
            >
              <Users className="h-4 w-4 shrink-0" />
              <span>Profile & Roles</span>
            </button>
            <button
              type="button"
              onClick={() => setLogOutOpen(true)}
              className="apple-press inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#FF3B30]/[0.08] px-3.5 text-xs font-bold text-[#FF3B30] transition-colors hover:bg-[#FF3B30]/15 dark:bg-[#FF453A]/15 dark:text-[#FF453A] dark:hover:bg-[#FF453A]/25 sm:h-9"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      </div>


      {/* Reports moved here from the bottom bar */}
      <Link href="/reports" className="apple-card block overflow-hidden" aria-label={t('nav.reports') || 'Reports'}>
        <AppleListItem
          icon={<BarChart3 className="h-4 w-4" />}
          iconBg="bg-[#34C759]"
          title={t('nav.reports') || 'Reports'}
          chevron
          className="apple-press hover:bg-neutral-50 dark:hover:bg-[#2C2C2E]"
        />
      </Link>

      {/* Settings Grid on Desktop: Preferences & Security */}
      <div className="grid gap-4 md:grid-cols-2 items-start">
        {/* Inset Group 1: General & Localization */}
        <div className="apple-card overflow-hidden">
        <div className="border-b border-black/[0.04] px-4 py-2 text-[11px] font-semibold text-[#8E8E93] dark:border-white/[0.06] dark:text-[#A1A1A6]">
          {t('more.language') || 'Language & Display'}
        </div>
        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
          {/* Language selector */}
          <div className="flex items-center justify-between p-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#007AFF] text-white">
                <Globe className="h-4 w-4" />
              </div>
              <div className="text-sm font-semibold text-neutral-900 dark:text-white">
                {t('more.language') || 'Language'}
              </div>
            </div>
            <div className="w-36">
              <AppleSegmentedControl
                size="sm"
                value={i18n.language === 'hi' ? 'hi' : 'en'}
                onChange={(l) => setLanguage(l as 'hi' | 'en')}
                options={[
                  { value: 'hi', label: 'हिंदी' },
                  { value: 'en', label: 'English' },
                ]}
              />
            </div>
          </div>

          {/* Appearance selector */}
          <div className="flex items-center justify-between p-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#007AFF] text-white">
                <Sun className="h-4 w-4" />
              </div>
              <div className="text-sm font-semibold text-neutral-900 dark:text-white">
                Appearance / थीम
              </div>
            </div>
            <div className="w-36">
              <AppleSegmentedControl
                size="sm"
                value={theme}
                onChange={(th) => {
                  setTheme(th)
                  try {
                    localStorage.setItem('theme', th)
                    if (th === 'dark') {
                      document.documentElement.classList.add('dark')
                    } else {
                      document.documentElement.classList.remove('dark')
                    }
                  } catch {}
                }}
                options={[
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            </div>
          </div>

          {/* Numerals selector */}
          <div className="flex items-center justify-between p-3.5">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#007AFF] text-white text-xs font-bold">
                123
              </div>
              <div className="text-sm font-semibold text-neutral-900 dark:text-white">
                {t('more.numerals') || 'Numerals'}
              </div>
            </div>
            <div className="w-36">
              <AppleSegmentedControl
                size="sm"
                value={numerals}
                onChange={async (n) => {
                  await setSetting('numerals', n)
                  onSettings({ numerals: n, highContrast: hc })
                }}
                options={[
                  { value: 'latn', label: '1 2 3' },
                  { value: 'deva', label: '१ २ ३' },
                ]}
              />
            </div>
          </div>

          {/* High contrast mode toggle */}
          <label className="flex cursor-pointer items-center justify-between p-3.5 hover:bg-neutral-50/50 dark:hover:bg-[#2C2C2E]/60">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#007AFF] text-white">
                <Sun className="h-4 w-4" />
              </div>
              <div className="text-sm font-semibold text-neutral-900 dark:text-white">
                {t('more.highContrast') || 'High Contrast'}
              </div>
            </div>
            <input
              type="checkbox"
              className="h-5 w-5 rounded text-[#007AFF] focus:ring-[#007AFF]"
              checked={hc}
              onChange={async (e) => {
                await setSetting('highContrast', e.target.checked)
                onSettings({ numerals, highContrast: e.target.checked })
              }}
            />
          </label>
        </div>
      </div>

      {/* Inset Group 2: Security & App Lock */}
      <div className="apple-card overflow-hidden">
        <div className="border-b border-black/[0.04] px-4 py-2 text-[11px] font-semibold text-neutral-400 dark:border-white/[0.06]">
          Security & Access
        </div>
        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
          <AppleListItem
            icon={<Lock className="h-4 w-4" />}
            iconBg="bg-[#007AFF]"
            title={pinOn ? t('more.pin') || 'Change 4-Digit Passcode' : 'Set app PIN'}
            chevron
            onClick={() => setPinStep(pinOn ? 'old' : 'new')}
          />
          <AppleListItem
            icon={<Shield className="h-4 w-4" />}
            iconBg="bg-[#007AFF]"
            title={t('more.lock') || 'Lock App Now'}
            chevron
            onClick={() => (pinOn ? setLockAsk(true) : setPinStep('new'))}
          />
          <AppleListItem
            icon={<Users className="h-4 w-4" />}
            iconBg="bg-[#007AFF]"
            title={t('more.org') || 'Profile, Company & Team Roles'}
            chevron
            onClick={() => setProfileSheetOpen(true)}
          />
        </div>
      </div>
      </div>

      <BusinessSwitcher variant="card" />
      <CloudSyncCard business={business} />
      <AdminLink />

      {/* Settings Grid on Desktop: Data & Danger */}
      <div className="grid gap-4 md:grid-cols-2 items-start">
        {/* Inset Group 3: Data & Export */}
        <div className="apple-card overflow-hidden">
        <div className="border-b border-black/[0.04] px-4 py-2 text-[11px] font-semibold text-neutral-400 dark:border-white/[0.06]">
          Data & Backup
        </div>
        <div className="divide-y divide-black/[0.04] dark:divide-white/[0.06]">
          <AppleListItem
            icon={<Cloud className="h-4 w-4" />}
            iconBg="bg-[#007AFF]"
            title={t('more.cloudBackup') || 'Google Drive & Cloud Backup'}
            chevron
            onClick={() => setBackupOpen(true)}
          />
          <AppleListItem
            icon={<Download className="h-4 w-4" />}
            iconBg="bg-[#007AFF]"
            title={t('more.deviceBackup') || 'Download Backup to Device'}
            chevron
            onClick={async () => {
              try {
                await exportLocalDeviceBackup()
                toast({ text: 'Offline backup saved to your device!', tone: 'ok' })
              } catch (e: any) {
                toast({ text: 'Backup failed', tone: 'info' })
              }
            }}
          />
          <a
            href={`https://wa.me/?text=${encodeURIComponent('RegisterBook app — madad chahiye')}`}
            target="_blank"
            rel="noreferrer"
            className="block"
          >
            <AppleListItem
              icon={<HelpCircle className="h-4 w-4" />}
              iconBg="bg-[#007AFF]"
              title={t('more.help') || 'Customer Support on WhatsApp'}
              chevron
            />
          </a>
        </div>
      </div>

      {/* Danger Zone: Reset Data */}
      <div className="apple-card overflow-hidden border border-rose-500/20 bg-rose-500/5">
        <button
          type="button"
          onClick={() => setReset(true)}
          className="apple-press flex w-full items-center justify-between p-4 text-left text-sm font-semibold text-[#FF3B30]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            <span>{t('more.reset') || 'Reset & Delete All Business Data'}</span>
          </div>
          <ChevronRight className="h-4 w-4 opacity-50" />
        </button>
      </div>
      </div>

      {/* Passcode Change Sheet */}
      <Sheet
        open={!!pinStep}
        onClose={() => {
          setPinStep(null)
          setPinErr('')
        }}
        title={t('more.pin') || 'Change Passcode'}
      >
        <div className="py-4">
          {pinStep === 'old' && (
            <PinPad
              title={t('lock.title') || 'Enter Current Passcode'}
              error={pinErr}
              onDone={async (p) => {
                if (await checkPin(p)) {
                  setPinErr('')
                  setPinStep('new')
                } else {
                  setPinErr(t('lock.wrong') || 'Wrong passcode')
                }
              }}
            />
          )}
          {pinStep === 'new' && (
            <PinPad
              title={t('onb.pinTitle') || 'Enter New 4-Digit Passcode'}
              onDone={async (p) => {
                await setPin(p)
                setPinOn(true)
                setPinStep(null)
                toast({ text: t('add.saved') || 'New passcode saved', tone: 'ok' })
              }}
            />
          )}
        </div>
      </Sheet>

      {/* Lock Confirm Modal */}
      <Confirm
        open={lockAsk}
        icon="Lock"
        yesTone="blue"
        text={t('more.lock') + '?'}
        onNo={() => setLockAsk(false)}
        onYes={() => {
          setLockAsk(false)
          onLock()
        }}
      />

      {/* Danger Reset Sheet */}
      <Sheet open={reset} onClose={() => setReset(false)} title={t('more.reset') || 'Reset All Data'}>
        <div className="space-y-4 py-2 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/10 text-[#FF3B30]">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {t('more.resetConfirm') ||
              'This will permanently erase all business ledgers, transactions, and registers from this device. Type DELETE to confirm.'}
          </p>
          <input
            className={`${inputCls} text-center font-bold tracking-widest`}
            value={resetText}
            onChange={(e) => setResetText(e.target.value)}
            placeholder="DELETE"
          />
          <Btn
            tone="danger"
            className="w-full"
            disabled={resetText !== 'DELETE'}
            onClick={async () => {
              await db.delete()
              if (typeof localStorage !== 'undefined') localStorage.clear()
              location.href = '/'
            }}
          >
            {t('act.delete') || 'Permanently Delete Everything'}
          </Btn>
        </div>
      </Sheet>

      {/* WhatsApp Style Google Drive & Local Backup Sheet */}
      <BackupSheet open={backupOpen} onClose={() => setBackupOpen(false)} />

      {/* Profile & Organization Roles Settings Sheet */}
      <ProfileOrgSheet
        open={profileSheetOpen}
        onClose={() => setProfileSheetOpen(false)}
        business={business}
      />
      {logOutOpen && <LogOutDialog onClose={() => setLogOutOpen(false)} />}
    </div>
  )
}
