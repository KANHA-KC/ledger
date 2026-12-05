'use client'

import { useEffect, type ReactNode } from 'react'
import { useLocation, useNavigate } from '../lib/navigation'
import { useTranslation } from 'react-i18next'
import { AppleTabBar } from './apple/AppleTabBar'
import { AppleHeader } from './apple/AppleHeader'
import { DesktopBreadcrumb } from './DesktopBreadcrumb'

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const loc = useLocation()

  // Keyboard shortcuts: I = money in, O = money out, / = search
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || e.metaKey || e.ctrlKey || e.altKey) return
      if (loc.pathname.startsWith('/add')) return
      if (e.key === 'i' || e.key === 'I') {
        e.preventDefault()
        nav('/add/in')
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault()
        nav('/add/out')
      } else if (e.key === '/') {
        e.preventDefault()
        nav('/entries?focus=1')
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [nav, loc.pathname])

  return (
    <div className="flex min-h-screen flex-col bg-[#F2F2F7] text-neutral-900 antialiased dark:bg-black dark:text-white">
      {/* Full-Width Sticky Translucent Header */}
      <AppleHeader
        subtitle={t('app.name') || 'RegisterBook'}
        showBack={loc.pathname !== '/' && loc.pathname !== '/entries' && loc.pathname !== '/more'}
      />

      {/* Drawer + Main Content Row */}
      <div className="flex min-w-0 flex-1 flex-col md:flex-row">
        {/* Navigation (Desktop Sidebar Drawer & Mobile Floating Tab Bar) */}
        <AppleTabBar />

        {/* Main Content Area */}
        <div className="flex min-w-0 flex-1 flex-col pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-6">
          {/* Page Content */}
          <main className="w-full flex-1 px-4 py-4 md:px-6 md:py-6">
            <DesktopBreadcrumb />
            {children}
          </main>
        </div>
      </div>
    </div>
  )
}
