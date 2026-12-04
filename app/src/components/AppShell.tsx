'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db, getSetting } from '../db/db'
import type { Business } from '../db/types'
import { purgeBin } from '../db/ledger'
import { loadPersonalDict } from '../lib/translit'
import { setNumerals } from '../lib/format'
import { markDirty, startSyncLoop } from '../lib/sync'
import { renameLegacyDefaults } from '../db/seed'
import { checkAndRunScheduledBackup } from '../lib/backup'
import { removeLeftoverDemoShop } from '../lib/removeDemo'
import { hasPin } from '../lib/auth'
import { DataProvider, ToastProvider } from '../store'
import { Layout } from './Layout'
import { Onboarding } from '../screens/Onboarding'
import { Lock } from '../screens/Lock'
import '../i18n'
import { BrandLoader } from './Brand'

const RELOCK_AFTER_MS = 2 * 60 * 1000

export function AppShell({ children }: { children: React.ReactNode }) {
  const { i18n } = useTranslation()
  const [business, setBusiness] = useState<Business | null | undefined>(undefined)
  const [locked, setLocked] = useState(true)
  const [hc, setHc] = useState(false)
  const [renderKey, force] = useState(0)
  const hiddenAt = useRef<number | null>(null)

  useEffect(() => {
    // Theme synchronization: default to Apple Light Mode unless explicitly set to 'dark'
    const syncTheme = () => {
      try {
        const stored = localStorage.getItem('theme')
        // Default to clean Apple Light Mode
        if (stored === 'dark') {
          document.documentElement.classList.add('dark')
        } else {
          document.documentElement.classList.remove('dark')
        }
      } catch {
        /* ignore */
      }
    }
    syncTheme()

    // Request persistent storage to protect local ledger from mobile browser cache purges
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      navigator.storage.persist().catch(() => {})
    }

    ;(async () => {
      await loadPersonalDict()
      setNumerals(await getSetting('numerals', 'latn'))
      setHc(await getSetting('highContrast', false))
      await removeLeftoverDemoShop().catch(() => {})
      const id = await getSetting<string>('activeBusiness', '')
      const b = id ? await db.businesses.get(id) : undefined
      if (b) {
        const renamed = await renameLegacyDefaults(b.id).catch(() => [] as string[])
        for (const cid of renamed) markDirty('categories', b.id, cid)
      }
      if (!(await hasPin())) setLocked(false) // no PIN set → the app opens straight away
      setBusiness(b ?? null)
      purgeBin().catch(() => {})
      startSyncLoop()
      checkAndRunScheduledBackup().catch((err) => console.error('Scheduled backup error:', err))
    })()
  }, [])

  // Passcode lock on app open and after 2 min in background
  useEffect(() => {
    const h = () => {
      if (document.hidden) {
        hiddenAt.current = Date.now()
      } else if (hiddenAt.current && Date.now() - hiddenAt.current > RELOCK_AFTER_MS) {
        hasPin().then((yes) => yes && setLocked(true))
      }
    }
    document.addEventListener('visibilitychange', h)
    const lockNow = () => hasPin().then((yes) => yes && setLocked(true))
    window.addEventListener('registerbook_lock', lockNow)
    return () => {
      document.removeEventListener('visibilitychange', h)
      window.removeEventListener('registerbook_lock', lockNow)
    }
  }, [])

  const onSettings = useCallback((s: { numerals: 'latn' | 'deva'; highContrast: boolean }) => {
    setNumerals(s.numerals)
    setHc(s.highContrast)
    force((n) => n + 1)
  }, [])

  // High contrast goes on <html>: see the .hc rule in globals.css.
  useEffect(() => {
    document.documentElement.classList.toggle('hc', hc)
  }, [hc])

  // The Profile page lives under the router, so it reports Numerals / High Contrast changes by event.
  useEffect(() => {
    const h = (e: Event) => onSettings((e as CustomEvent).detail)
    window.addEventListener('registerbook_settings', h)
    return () => window.removeEventListener('registerbook_settings', h)
  }, [onSettings])

  if (business === undefined) {
    return (
      <BrandLoader />
    )
  }

  if (business === null) {
    return (
      <Onboarding
        onDone={(b) => {
          setBusiness(b)
          setLocked(false)
        }}
      />
    )
  }

  return (
    <div className="h-full" key={`${i18n.language}-${renderKey}`}>
      {locked && (
        <Lock
          businessName={business.name}
          phone={business.ownerPhone}
          onUnlock={() => setLocked(false)}
        />
      )}
      {!locked && (
        <ToastProvider>
          <DataProvider business={business}>
            <Layout>{children}</Layout>
          </DataProvider>
        </ToastProvider>
      )}
    </div>
  )
}
