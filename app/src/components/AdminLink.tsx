'use client'

// Shows "Admin · Users" in More, only for the platform admin (checked in the database).
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ShieldCheck } from 'lucide-react'
import { isCloudEnabled, isPlatformAdminCloud, supabase } from '../lib/supabase'
import { AppleListItem } from './apple/AppleListItem'

export function AdminLink() {
  const [isAdmin, setIsAdmin] = useState(false)
  useEffect(() => {
    if (!isCloudEnabled() || !supabase) return
    const check = () => isPlatformAdminCloud().then(setIsAdmin).catch(() => setIsAdmin(false))
    check()
    const { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_IN' || e === 'SIGNED_OUT') check() })
    return () => data.subscription.unsubscribe()
  }, [])
  if (!isAdmin) return null
  return (
    <Link href="/admin" className="block">
      <AppleListItem icon={<ShieldCheck className="h-4 w-4" />} iconBg="bg-[#5856D6]" title="Admin · Users" subtitle="Add people, give shop access, disable logins" chevron />
    </Link>
  )
}
