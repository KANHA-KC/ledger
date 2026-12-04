'use client'

import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Globe, Menu, WifiOff, X } from 'lucide-react'
import { CategoryNav } from '../CategoryNav'
import { setLanguage } from '../../i18n'
import { useData } from '../../store'
import { Logo } from '../Brand'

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
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    setOnline(navigator.onLine)
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)

    const syncUser = () => {
      try {
        const stored = localStorage.getItem('hisaab_user_name')
        if (stored) setUserName(stored)
      } catch {
        /* ignore */
      }
    }
    syncUser()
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
    } else {
      router.back()
    }
  }

  const businessName = business?.name || 'RegisterBook'
  const displayTitle = title || businessName
  const avatarInitial = businessName.trim() ? businessName.trim().charAt(0).toUpperCase() : 'H'

  return (
    <header className="sticky top-0 z-30 w-full border-b border-black/[0.05] bg-white/80 backdrop-blur-2xl transition-colors dark:border-white/[0.08] dark:bg-black/80">
      <div className="flex h-14 w-full items-center justify-between px-4 md:px-6">
        {/* Left item */}
        <div className="flex items-center gap-2">
          {showBack ? (
            <button
              onClick={handleBack}
              aria-label="Back"
              className="apple-press -ml-1 flex h-10 items-center gap-1 rounded-full px-2 text-[#007AFF] hover:bg-neutral-100 dark:text-[#0A84FF] dark:hover:bg-neutral-800"
            >
              <ChevronLeft className="h-6 w-6 stroke-[2.5]" />
              <span className="text-base font-medium">{t('act.cancel') || 'Back'}</span>
            </button>
          ) : (
            /* Brand badge + category menu button for mobile when sidebar is hidden */
            <div className="flex items-center gap-2 md:hidden">
              <Logo size={32} />
              <span className="text-base font-bold tracking-tight text-neutral-900 dark:text-white">
                Register<span className="text-[#007AFF]">Book</span>
              </span>
            </div>
          )}
        </div>

        {/* Right side items: Offline status, Language Switcher, and Profile Section */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {!online && (
            <div className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              <WifiOff className="h-3.5 w-3.5" />
              <span>Offline</span>
            </div>
          )}

          {/* Language Switcher pill */}
          <button
            onClick={toggleLang}
            type="button"
            className="apple-press flex h-8 items-center gap-1.5 rounded-full border border-black/[0.08] bg-neutral-100/80 px-2.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-200 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-neutral-200 dark:hover:bg-[#3A3A3C]"
            title="Toggle Hindi / English"
          >
            <Globe className="h-3.5 w-3.5 text-neutral-500 dark:text-neutral-400" />
            <span>{currentLang === 'hi' ? 'English' : 'हिंदी'}</span>
          </button>

          {/* Profile Pill on Right Side (Avatar only on desktop; on mobile the bottom tab bar has the profile button) */}
          <Link
            href="/more"
            className="apple-press hidden md:flex items-center justify-center rounded-full p-0.5 transition-transform hover:scale-105 active:scale-95"
            title={`${businessName} (${userName}) — ${t('nav.more') || 'Profile & Settings'}`}
            aria-label={t('nav.more') || 'Profile & Settings'}
          >
            {/* Circular Profile Avatar Pill */}
            <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#007AFF] text-sm font-bold text-white shadow-sm ring-2 ring-black/[0.06] dark:ring-white/[0.1]">
              {avatarInitial}
              <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-[#34C759] ring-2 ring-white dark:ring-[#1C1C1E]" />
            </div>
          </Link>

          {rightAction}

          {/* Category menu button: mobile only, on the right (desktop has the sidebar) */}
          {!showBack && (
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open registers menu"
              className="apple-press -mr-1 flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}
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
      {menuOpen && createPortal(
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Registers menu">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[82%] max-w-xs flex-col bg-white shadow-2xl dark:bg-[#1C1C1E]">
            <div className="flex h-14 items-center justify-between border-b border-black/[0.06] px-4 dark:border-white/[0.08]">
              <span className="apple-headline text-neutral-900 dark:text-white">{t('nav.categories') || 'Registers'}</span>
              <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu"
                className="apple-press flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100 dark:bg-[#2C2C2E]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              <CategoryNav onNavigate={() => setMenuOpen(false)} />
              <Link href="/categories" onClick={() => setMenuOpen(false)}
                className="mt-2 block rounded-xl px-3 py-2 text-sm font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                {t('nav.categories') || 'Registers'} — Edit
              </Link>
            </div>
          </div>
        </div>,
        document.body
      )}
    </header>
  )
}
