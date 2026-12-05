'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, CloudUpload, Globe, WifiOff } from 'lucide-react'
import { getSyncState, syncEnabled } from '../../lib/sync'
import { setLanguage } from '../../i18n'
import { useData } from '../../store'
import { BusinessSwitcher } from '../BusinessSwitcher'
import { BrandMark } from '../Brand'
import { fetchCurrentProfile, isCloudEnabled } from '../../lib/supabase'
import { readStoredAvatar, readStoredUserName, writeLocalProfile } from '../../lib/avatar'

interface AppleHeaderProps {
  title?: string
  subtitle?: string
  showBack?: boolean
  onBack?: () => void
  rightAction?: React.ReactNode
  largeTitle?: boolean
}

export function AppleHeader({
  title,
  subtitle,
  showBack = false,
  onBack,
  rightAction,
  largeTitle = false,
}: AppleHeaderProps) {
  const router = useRouter()
  const { t, i18n } = useTranslation()
  const { business } = useData()
  const [online, setOnline] = useState(true)
  const [userName, setUserName] = useState('Dilip Chandravanshi')
  const [userAvatar, setUserAvatar] = useState('')
  const [pending, setPending] = useState(0)

  // Entries saved on the phone that have not reached the cloud yet
  useEffect(() => {
    if (!syncEnabled) return
    let alive = true
    const refresh = () => { getSyncState().then((s) => { if (alive) setPending(s.signedIn ? s.pending : 0) }).catch(() => {}) }
    refresh()
    window.addEventListener('registerbook_sync_state', refresh)
    return () => { alive = false; window.removeEventListener('registerbook_sync_state', refresh) }
  }, [])

  useEffect(() => {
    setOnline(navigator.onLine)
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)

    const syncUser = () => {
      setUserName(readStoredUserName())
      setUserAvatar(readStoredAvatar())
    }
    syncUser()
    if (isCloudEnabled()) {
      fetchCurrentProfile()
        .then((p) => {
          if (!p) return
          setUserName(p.name)
          setUserAvatar(p.avatarUrl)
          writeLocalProfile({ name: p.name, avatarUrl: p.avatarUrl })
        })
        .catch(() => {})
    }
    window.addEventListener('registerbook_user_updated', syncUser)

    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
      window.removeEventListener('registerbook_user_updated', syncUser)
    }
  }, [])

  const currentLang = i18n.language === 'hi' ? 'hi' : 'en'
  const toggleLang = () => {
    const next = currentLang === 'hi' ? 'en' : 'hi'
    setLanguage(next)
  }

  const handleBack = () => {
    if (onBack) {
      onBack()
    } else if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back()
    } else {
      router.push('/more')
    }
  }

  const rawBusinessName = business?.name?.trim() || ''
  const businessName = rawBusinessName || 'RegisterBook'
  const displayTitle = title || businessName
  const avatarInitial = (userName.trim() || businessName.trim()).charAt(0).toUpperCase() || 'D'

  return (
    <header className="sticky top-0 z-30 w-full border-b border-black/[0.05] bg-white/80 pt-[env(safe-area-inset-top,0px)] backdrop-blur-2xl transition-colors dark:border-white/[0.08] dark:bg-black/80">
      <div className="flex h-14 w-full items-center justify-between gap-3 px-4 md:h-16 md:px-6">
        {/* Left item: Optional Back button + Brand + Factory/Business name */}
        <div className="flex min-w-0 items-center gap-2">
          {showBack && (
            <button
              type="button"
              onClick={handleBack}
              aria-label={t('act.back') || 'Back'}
              title={t('act.back') || 'Back'}
              className="apple-press -ml-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#007AFF] hover:bg-neutral-100 dark:text-[#0A84FF] dark:hover:bg-neutral-800"
            >
              <ChevronLeft className="h-5 w-5 stroke-[2.5]" />
            </button>
          )}
          <Link
            href="/"
            className="apple-press hidden items-center rounded-xl focus:outline-none md:flex"
            aria-label="RegisterBook Home"
          >
            <BrandMark size={32} />
          </Link>
          <div className="min-w-0 md:hidden">
            <BusinessSwitcher variant="header" />
          </div>
        </div>

        {/* Right side items: Offline status, Language Switcher, and Profile Section */}
        <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
          {!online ? (
            <div
              className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400"
              title={currentLang === 'hi' ? 'सब फ़ोन में सेव है, इंटरनेट आने पर अपने आप सिंक होगा' : 'Everything is saved on this phone and will sync when internet is back'}
            >
              <WifiOff className="h-3.5 w-3.5" />
              <span>
                {currentLang === 'hi' ? 'ऑफ़लाइन' : 'Offline'}
                {pending > 0 && ` · ${pending}`}
              </span>
            </div>
          ) : pending > 0 ? (
            <div
              className="flex items-center gap-1 rounded-full bg-[#007AFF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#007AFF]"
              title={currentLang === 'hi' ? `${pending} बदलाव फ़ोन में सेव हैं, क्लाउड पर भेजे जा रहे हैं` : `${pending} changes saved on this phone, uploading to the cloud`}
            >
              <CloudUpload className="h-3.5 w-3.5" />
              <span>{pending}</span>
            </div>
          ) : null}

          {/* Language Switcher pill (icon-only on mobile) */}
          <button
            onClick={toggleLang}
            type="button"
            className="apple-press flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/[0.08] bg-neutral-100/80 text-xs font-semibold text-neutral-800 hover:bg-neutral-200 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-neutral-200 dark:hover:bg-[#3A3A3C] sm:w-auto sm:gap-1.5 sm:px-3"
            title="Toggle Hindi / English"
            aria-label="Toggle Hindi / English"
          >
            <Globe className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400 sm:h-3.5 sm:w-3.5" />
            <span className="hidden sm:inline">{currentLang === 'hi' ? 'English' : 'हिंदी'}</span>
          </button>

          {/* Profile avatar, top right on every screen size */}
          <Link
            href="/more"
            className="apple-press flex items-center justify-center rounded-full p-0.5 transition-transform hover:scale-105 active:scale-95"
            title={`${businessName} (${userName}) — ${t('nav.more') || 'Profile & Settings'}`}
            aria-label={t('nav.more') || 'Profile & Settings'}
          >
            {/* Circular Profile Avatar Pill */}
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#007AFF] text-sm font-bold md:h-9 md:w-9 text-white shadow-sm ring-2 ring-black/[0.06] dark:ring-white/[0.1]">
              {userAvatar ? (
                <img src={userAvatar} alt={userName} className="h-full w-full rounded-full object-cover" />
              ) : (
                avatarInitial
              )}
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#34C759] ring-2 ring-white dark:ring-[#1C1C1E]" />
            </div>
          </Link>

          {rightAction}

        </div>
      </div>

      {largeTitle && (
        <div className="w-full px-4 pb-2 pt-1 md:px-6">
          <h1 className="apple-large-title text-neutral-950 dark:text-white">
            {displayTitle}
          </h1>
          {subtitle && (
            <p className="mt-0.5 text-sm text-[#6E6E73] dark:text-[#A1A1A6]">
              {subtitle}
            </p>
          )}
        </div>
      )}
    </header>
  )
}
