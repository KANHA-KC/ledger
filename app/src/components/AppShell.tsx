'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db, getSetting } from '../db/db'
import type { Business } from '../db/types'
import { purgeBin } from '../db/ledger'
import { loadPersonalDict } from '../lib/translit'
import { noteNavigation, setNumerals } from '../lib/format'
import { usePathname, useRouter } from 'next/navigation'
import { markDirty, startSyncLoop } from '../lib/sync'
import { registerServiceWorker } from '../lib/offline'
import { flattenSubRegisters, renameLegacyDefaults } from '../db/seed'
import { checkAndRunScheduledBackup } from '../lib/backup'
import { removeLeftoverDemoShop } from '../lib/removeDemo'
import { hasPin } from '../lib/auth'
import { BUSINESS_CHANGED_EVENT } from '../lib/businesses'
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

    // Keep the app's own files on the phone so it opens without internet
    registerServiceWorker()

    // Request persistent storage to protect local ledger from mobile browser cache purges
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      navigator.storage.persist().catch(() => {})
    }

    ;(async () => {
      await loadPersonalDict()
      setNumerals(await getSetting('numerals', 'latn'))
      setHc(await getSetting('highContrast', false))
      await removeLeftoverDemoShop().catch(() => {})
      for (const c of await flattenSubRegisters().catch(() => [])) markDirty('categories', c.businessId, c.id)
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

  // Count in-app page visits so Back / Cancel can return to the previous page (see goBack).
  const pathname = usePathname()
  useEffect(() => {
    noteNavigation()
  }, [pathname])

  // Another shop was picked (switcher / new business): swap data in place. Pages that hold an id
  // from the previous shop (a register, a party, an entry being edited) go back to Home.
  const router = useRouter()
  const pathRef = useRef(pathname)
  pathRef.current = pathname
  useEffect(() => {
    const h = (e: Event) => {
      const next = (e as CustomEvent<Business>).detail
      if (!next) return
      setBusiness(next)
      const p = pathRef.current || '/'
      const scoped = /^\/(category|party|add)(\/|$)/.test(p) || (typeof location !== 'undefined' && location.search.includes('edit='))
      if (scoped) router.replace('/')
    }
    window.addEventListener(BUSINESS_CHANGED_EVENT, h)
    return () => window.removeEventListener(BUSINESS_CHANGED_EVENT, h)
  }, [router])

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
          <DataProvider key={business.id} business={business}>
            <Layout>{children}</Layout>
          </DataProvider>
        </ToastProvider>
      )}
    </div>
  )
}
