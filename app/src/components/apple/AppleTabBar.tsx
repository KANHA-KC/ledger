'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslation } from 'react-i18next'
import {
  Home,
  BookOpen,
  Plus,
  BarChart3,
  BookCopy,
  ArrowDownLeft,
  ArrowUpRight,
  X,
} from 'lucide-react'
import { CategoryNav } from '../CategoryNav'
import { BusinessSwitcher } from '../BusinessSwitcher'
import { useData } from '../../store'
import { backdropClose } from '../ui'

export function AppleTabBar() {
  const pathname = usePathname()
  const router = useRouter()
  const { t } = useTranslation()
  const { maps, access } = useData()
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [showRegisters, setShowRegisters] = useState(false)

  // If the user is viewing a register (/category/<id>), quick-add pre-selects that register.
  const catMatch = pathname.match(/^\/category\/([^/]+)\/?$/)
  let activeCatId: string | null = null
  if (catMatch) {
    try {
      activeCatId = decodeURIComponent(catMatch[1])
    } catch {
      activeCatId = catMatch[1]
    }
  }
  const activeCat = activeCatId ? maps.cats.get(activeCatId) : undefined
  // Quick add jumps into the open register only if this person may add entries there.
  const scopedCat = activeCat && !activeCat.deletedAt && access.canEdit(activeCat.id) ? activeCat : undefined
  const addHref = (dir: 'in' | 'out') =>
    scopedCat?.direction === dir ? `/add/${dir}?cat=${encodeURIComponent(scopedCat.id)}` : `/add/${dir}`

  // Close open mobile sheets on Escape or navigation.
  useEffect(() => {
    if (!showAddMenu && !showRegisters) return
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAddMenu(false)
        setShowRegisters(false)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [showAddMenu, showRegisters])

  useEffect(() => {
    setShowAddMenu(false)
    setShowRegisters(false)
  }, [pathname])


  const navItems = [
    { href: '/', label: t('nav.home') || 'Home', icon: Home, match: (p: string) => p === '/' },
    { href: '/entries', label: t('nav.entries') || 'Entries', icon: BookOpen, match: (p: string) => p.startsWith('/entries') },
    // Reports now live inside Profile, and Profile is the avatar at the top right of the header.
  ]

  const sidebarItems = [
    { href: '/', label: t('nav.home') || 'Home', icon: Home, match: (p: string) => p === '/' },
    { href: '/entries', label: t('nav.entries') || 'Entries', icon: BookOpen, match: (p: string) => p.startsWith('/entries') },
    { href: '/reports', label: t('nav.reports') || 'Reports', icon: BarChart3, match: (p: string) => p.startsWith('/reports') },
    { href: '/categories', label: t('nav.categories') || 'Registers', icon: BookCopy, match: (p: string) => p.startsWith('/categories') },
  ]

  return (
    <>
      {/* Desktop Sidebar Drawer (macOS style, docked below full-width top bar) */}
      <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-64 shrink-0 flex-col border-r border-black/[0.06] bg-white/70 p-4 backdrop-blur-2xl dark:border-white/[0.08] dark:bg-[#1C1C1E]/80 md:flex">
        <BusinessSwitcher variant="sidebar" />

        {/* Quick Add Buttons on Desktop */}
        <div className={access.canWriteAny ? 'mb-6 grid grid-cols-2 gap-2' : 'hidden'}>
          <button
            onClick={() => router.push(addHref('in'))}
            className="apple-press flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#34C759] px-3 text-[13px] font-bold text-white shadow-sm"
          >
            <ArrowDownLeft className="h-4 w-4 shrink-0 stroke-[2.5]" />
            <span>{t('act.in') || 'Money In'}</span>
          </button>
          <button
            onClick={() => router.push(addHref('out'))}
            className="apple-press flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#FF3B30] px-3 text-[13px] font-bold text-white shadow-sm"
          >
            <ArrowUpRight className="h-4 w-4 shrink-0 stroke-[2.5]" />
            <span>{t('act.out') || 'Money Out'}</span>
          </button>
        </div>

        {/* Navigation Links */}
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
          <div className="shrink-0 px-2 text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">
            Menu
          </div>
          {sidebarItems.map((item) => {
            const active = item.match(pathname)
            const Icon = item.icon
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`apple-press flex h-10 shrink-0 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#2C2C2E]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-[#8E8E93] dark:text-[#A1A1A6]'}`} />
                <span className="truncate">{item.label}</span>
              </Link>
            )
          })}

          <div className="mb-1 mt-5 flex shrink-0 items-center justify-between px-2 text-[11px] font-semibold text-[#8E8E93] dark:text-[#A1A1A6]">
            <span>{t('nav.categories') || 'Registers'}</span>
            <Link href="/categories" className="text-[#007AFF] dark:text-[#0A84FF]">Edit</Link>
          </div>
          <CategoryNav />
        </div>
      </aside>

      {/* Soft progressive blur scrim behind bottom dock (and Save bar on /add/*) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-x-0 bottom-0 z-[15] bg-gradient-to-t from-[#F2F2F7]/95 via-[#F2F2F7]/70 to-transparent backdrop-blur-md [mask-image:linear-gradient(to_top,black_60%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_top,black_60%,transparent_100%)] dark:from-black/95 dark:via-black/70 md:hidden ${
          pathname.startsWith('/add')
            ? 'h-[calc(11.75rem+env(safe-area-inset-bottom,0px))]'
            : 'h-[calc(6.75rem+env(safe-area-inset-bottom,0px))]'
        }`}
      />

      {/* Mobile Floating Island Tab Bar + Detached Quick Add Button (iOS Style) */}
      <div className="pointer-events-none fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom,0px)+12px)] z-40 mx-auto flex max-w-[400px] items-center gap-2.5 md:hidden">
          <nav
            aria-label="Mobile Navigation"
            className="pointer-events-auto grid h-[60px] min-w-0 flex-1 grid-cols-3 items-center gap-1 rounded-full border border-black/[0.06] bg-white/85 p-1.5 shadow-[0_8px_32px_rgba(0,0,0,0.12),0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-inset ring-white/80 backdrop-blur-2xl backdrop-saturate-150 transition-all dark:border-white/[0.1] dark:bg-[#1C1C1E]/85 dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] dark:ring-white/[0.06]"
          >
            {navItems.map((item) => {
              const active = !showRegisters && item.match(pathname)
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setShowRegisters(false)}
                  aria-current={active ? 'page' : undefined}
                  className={`apple-press select-none [-webkit-touch-callout:none] flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-full px-2 transition-colors ${
                    active
                      ? 'bg-[#007AFF]/[0.12] text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]'
                      : 'text-[#6E6E73] [@media(hover:hover)]:hover:bg-black/[0.04] [@media(hover:hover)]:hover:text-neutral-900 dark:text-[#A1A1A6] dark:[@media(hover:hover)]:hover:bg-white/[0.06] dark:[@media(hover:hover)]:hover:text-white'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={active ? 2.4 : 1.9} />
                  <span className="truncate text-[11px] font-semibold leading-none tracking-[-0.01em]">
                    {item.label}
                  </span>
                </Link>
              )
            })}

            {(() => {
              const registersActive =
                showRegisters || pathname.startsWith('/categories') || pathname.startsWith('/category')
              return (
                <button
                  type="button"
                  onClick={() => {
                    setShowAddMenu(false)
                    setShowRegisters((v) => !v)
                  }}
                  aria-label={t('nav.categories') || 'Registers'}
                  aria-expanded={showRegisters}
                  aria-current={
                    pathname.startsWith('/categories') || pathname.startsWith('/category')
                      ? 'page'
                      : undefined
                  }
                  className={`apple-press select-none [-webkit-touch-callout:none] flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-full px-2 transition-colors ${
                    registersActive
                      ? 'bg-[#007AFF]/[0.12] text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]'
                      : 'text-[#6E6E73] [@media(hover:hover)]:hover:bg-black/[0.04] [@media(hover:hover)]:hover:text-neutral-900 dark:text-[#A1A1A6] dark:[@media(hover:hover)]:hover:bg-white/[0.06] dark:[@media(hover:hover)]:hover:text-white'
                  }`}
                >
                  <BookCopy className="h-[19px] w-[19px] shrink-0" strokeWidth={registersActive ? 2.4 : 1.9} />
                  <span className="truncate text-[11px] font-semibold leading-none tracking-[-0.01em]">
                    {t('nav.categories') || 'Registers'}
                  </span>
                </button>
              )
            })()}
          </nav>

          {/* Separate Quick Add Floating Button (right, outside the dock) */}
          {access.canWriteAny && <button
            onClick={() => {
              setShowRegisters(false)
              if (scopedCat) {
                setShowAddMenu(false)
                router.push(addHref(scopedCat.direction))
                return
              }
              setShowAddMenu((v) => !v)
            }}
            type="button"
            aria-label="Add transaction"
            aria-expanded={scopedCat ? undefined : showAddMenu}
            className="pointer-events-auto apple-press select-none [-webkit-touch-callout:none] flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#1A88FF] to-[#0066E6] text-white shadow-[0_8px_24px_rgba(0,122,255,0.4),0_2px_6px_rgba(0,0,0,0.12),inset_0_1px_0_rgba(255,255,255,0.32)] ring-1 ring-[#0066E6]/20"
          >
            <Plus
              className={`h-6 w-6 stroke-[2.5] transition-transform duration-200 ${
                showAddMenu ? 'rotate-45' : ''
              }`}
            />
          </button>}
      </div>

      {/* Mobile Bottom Drawer for Registers */}
      <RegistersBottomDrawer
        open={showRegisters}
        onClose={() => setShowRegisters(false)}
        title={t('nav.categories') || 'Registers'}
        manageLabel={t('add.moreCategories') || 'Manage'}
        closeLabel={t('act.close') || 'Close'}
      />

      {/* iOS Action Sheet for Quick Add */}
      {showAddMenu && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Add Menu"
          className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50 backdrop-blur-sm transition-opacity"
          {...backdropClose(() => setShowAddMenu(false))}
        >
          <div
            className="apple-card mx-auto mb-[max(1.5rem,env(safe-area-inset-bottom,0px))] w-[92%] max-w-sm rounded-[28px] p-4 shadow-2xl dark:bg-[#1C1C1E] border border-black/5 dark:border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Grab handle */}
            <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-neutral-300 dark:bg-neutral-600" />

            <div className="mb-4 text-center">
              <h3 className="apple-headline text-neutral-900 dark:text-white">
                New Transaction / नया हिसाब
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => {
                  setShowAddMenu(false)
                  router.push('/add/in')
                }}
                className="apple-press flex flex-col items-center justify-center gap-2 rounded-2xl bg-[#34C759] p-4 text-white shadow-lg shadow-[#34C759]/25 hover:bg-[#30B752]"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/20">
                  <ArrowDownLeft className="h-6 w-6 stroke-[3]" />
                </div>
                <span className="text-base font-bold">{t('act.in') || 'Money In'}</span>
              </button>

              <button
                onClick={() => {
                  setShowAddMenu(false)
                  router.push('/add/out')
                }}
                className="apple-press flex flex-col items-center justify-center gap-2 rounded-2xl bg-[#FF3B30] p-4 text-white shadow-lg shadow-[#FF3B30]/25 hover:bg-[#E0352A]"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/20">
                  <ArrowUpRight className="h-6 w-6 stroke-[3]" />
                </div>
                <span className="text-base font-bold">{t('act.out') || 'Money Out'}</span>
              </button>
            </div>

            <button
              onClick={() => setShowAddMenu(false)}
              className="apple-press mt-4 flex h-11 w-full items-center justify-center rounded-xl bg-neutral-100 px-4 text-sm font-semibold text-neutral-800 dark:bg-[#2C2C2E] dark:text-neutral-200 dark:hover:bg-[#3A3A3C]"
            >
              <X className="mr-1.5 h-4 w-4" /> Cancel
            </button>
          </div>
        </div>
      )}
    </>
  )
}

/** Edge-to-edge mobile bottom drawer for Registers with slide-up motion and swipe-to-dismiss. */
function RegistersBottomDrawer({
  open,
  onClose,
  title,
  manageLabel,
  closeLabel,
}: {
  open: boolean
  onClose: () => void
  title: string
  manageLabel: string
  closeLabel: string
}) {
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)
  const dragStart = useRef<{ y: number; t: number; dy: number } | null>(null)

  useEffect(() => {
    if (open) {
      setMounted(true)
      setDragY(0)
      let raf2 = 0
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true))
      })
      return () => {
        cancelAnimationFrame(raf1)
        cancelAnimationFrame(raf2)
      }
    }
    setVisible(false)
    setDragging(false)
    const timer = setTimeout(() => {
      setMounted(false)
      setDragY(0)
    }, 280)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!mounted) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [mounted])

  if (!mounted) return null

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return
    dragStart.current = { y: e.touches[0].clientY, t: performance.now(), dy: 0 }
    setDragging(true)
  }

  const onTouchMove = (e: React.TouchEvent) => {
    if (!dragStart.current || e.touches.length !== 1) return
    const dy = Math.max(0, e.touches[0].clientY - dragStart.current.y)
    dragStart.current.dy = dy
    setDragY(dy)
  }

  const onTouchEnd = () => {
    if (!dragStart.current) return
    const { t, dy } = dragStart.current
    const elapsed = Math.max(1, performance.now() - t)
    const velocity = dy / elapsed
    dragStart.current = null
    setDragging(false)
    if (dy > 80 || velocity > 0.45) {
      onClose()
    } else {
      setDragY(0)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      {...backdropClose(onClose)}
      className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50 backdrop-blur-sm transition-opacity duration-[260ms] md:hidden"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-[28px] border-t border-black/[0.08] bg-white shadow-[0_-12px_40px_rgba(0,0,0,0.2)] dark:border-white/[0.12] dark:bg-[#1C1C1E]"
        style={{
          transform: visible ? `translateY(${dragY}px)` : 'translateY(100%)',
          transition: dragging ? 'none' : 'transform 280ms var(--ease-drawer, cubic-bezier(0.32, 0.72, 0, 1))',
        }}
      >
        {/* Drag handle & sticky drawer header */}
        <div
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
          className="shrink-0 select-none [-webkit-touch-callout:none] touch-none border-b border-black/[0.06] px-4 pb-3 pt-2.5 dark:border-white/[0.08]"
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-neutral-300 dark:bg-neutral-600" />
          <div className="flex items-center justify-between gap-2 px-1">
            <h3 className="apple-headline text-neutral-900 dark:text-white">{title}</h3>
            <div className="flex items-center gap-2">
              <Link
                href="/categories"
                onClick={onClose}
                className="apple-press rounded-full bg-[#007AFF]/10 px-3 py-1.5 text-xs font-semibold text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
              >
                {manageLabel}
              </Link>
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="apple-press flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 dark:bg-[#2C2C2E] dark:text-neutral-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
          <CategoryNav onNavigate={onClose} />
        </div>
      </div>
    </div>
  )
}
