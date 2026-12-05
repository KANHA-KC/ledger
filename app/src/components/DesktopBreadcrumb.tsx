'use client'

import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Home } from 'lucide-react'
import { useLocation, useSearchParams } from '../lib/navigation'
import { useData } from '../store'

interface Crumb {
  label: string
  href?: string
}

export function DesktopBreadcrumb() {
  const { t, i18n } = useTranslation()
  const { pathname } = useLocation()
  const [sp] = useSearchParams()
  const { maps, nm } = useData()
  const hi = i18n.language === 'hi'

  const homeLabel = t('nav.home') || 'Home'
  const regLabel = t('nav.categories') || 'Registers'

  const crumbs: Crumb[] = [{ label: homeLabel, href: '/' }]

  if (pathname === '/') {
    crumbs[0].href = undefined
  } else if (pathname.startsWith('/entries')) {
    crumbs.push({ label: t('nav.entries') || 'Entries' })
  } else if (pathname.startsWith('/reports')) {
    crumbs.push({ label: t('nav.reports') || 'Reports' })
  } else if (pathname.startsWith('/categories')) {
    crumbs.push({ label: regLabel })
  } else if (pathname.startsWith('/category/')) {
    const id = pathname.slice('/category/'.length).split('/')[0]
    const cat = maps.cats.get(id)
    crumbs.push({ label: regLabel, href: '/categories' })
    if (cat?.parentId) {
      const parent = maps.cats.get(cat.parentId)
      if (parent) crumbs.push({ label: nm(parent), href: `/category/${parent.id}` })
    }
    crumbs.push({ label: cat ? nm(cat) : regLabel })
  } else if (pathname.startsWith('/udhaar')) {
    crumbs.push({ label: hi ? 'उधार' : 'Udhaar' })
  } else if (pathname.startsWith('/party/')) {
    const id = pathname.slice('/party/'.length).split('/')[0]
    const party = maps.parties.get(id)
    crumbs.push({ label: hi ? 'उधार' : 'Udhaar', href: '/udhaar' })
    crumbs.push({ label: party ? party.name : hi ? 'पार्टी' : 'Party' })
  } else if (pathname.startsWith('/add/')) {
    const dir = pathname.slice('/add/'.length).split('/')[0]
    const isEdit = !!sp?.get('edit')
    if (isEdit) {
      crumbs.push({ label: hi ? 'एंट्री बदलें' : 'Edit entry' })
    } else if (dir === 'out') {
      crumbs.push({ label: t('act.out') || 'Money Out' })
    } else {
      crumbs.push({ label: t('act.in') || 'Money In' })
    }
  } else if (pathname.startsWith('/team')) {
    crumbs.push({ label: t('nav.team') || 'Team' })
  } else if (pathname.startsWith('/bin')) {
    crumbs.push({ label: t('nav.bin') || (hi ? 'डिलीट किए गए' : 'Trash') })
  } else if (pathname.startsWith('/more')) {
    crumbs.push({ label: t('nav.more') || 'More' })
  } else if (pathname.startsWith('/admin')) {
    crumbs.push({ label: hi ? 'एडमिन' : 'Admin' })
  }

  return (
    <nav aria-label="Breadcrumb" className="mb-2 hidden items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400 md:flex">
      {crumbs.map((c, idx) => {
        const isFirst = idx === 0
        const isLast = idx === crumbs.length - 1
        return (
          <span key={`${idx}-${c.label}`} className="flex items-center gap-1.5 min-w-0">
            {idx > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-400" />}
            {c.href && !isLast ? (
              <Link
                href={c.href}
                className="flex items-center gap-1 truncate transition-colors hover:text-[#007AFF] dark:hover:text-[#0A84FF]"
              >
                {isFirst && <Home className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{c.label}</span>
              </Link>
            ) : (
              <span className="flex items-center gap-1 truncate font-semibold text-neutral-800 dark:text-neutral-200">
                {isFirst && <Home className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{c.label}</span>
              </span>
            )}
          </span>
        )
      })}
    </nav>
  )
}
