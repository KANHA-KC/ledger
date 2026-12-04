'use client'

// Shows whether this device is really connected to the cloud, and lets the user sign in,
// and sync now. Other shops on the account are opened from the shop switcher (BusinessSwitcher).

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Cloud, CloudOff, KeyRound, RefreshCw } from 'lucide-react'
import type { Business } from '../db/types'
import { changePassword, getCurrentCloudUser } from '../lib/auth'
import { LogOutDialog } from './LogOutDialog'
import { claimInvitesCloud, isCloudEnabled, myBusinessesCloud } from '../lib/supabase'
import { setRole } from '../lib/businesses'
import { fullSync, getSyncState, type SyncState } from '../lib/sync'
import { CloudLogin } from './CloudLogin'
import { Btn, Sheet, inputCls } from './ui'
import { useToast } from '../store'

function ago(iso: string | null) {
  if (!iso) return 'never'
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  return new Date(iso).toLocaleString()
}

export function CloudSyncCard({ business }: { business: Business }) {
  const [state, setState] = useState<SyncState | null>(null)
  const [account, setAccount] = useState<string>('')
  const [loginOpen, setLoginOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const [logOutOpen, setLogOutOpen] = useState(false)
  const [newPw, setNewPw] = useState('')
  const [pwErr, setPwErr] = useState('')
  const toast = useToast()

  const refresh = useCallback(async () => {
    setState(await getSyncState())
    const u = await getCurrentCloudUser().catch(() => null)
    setAccount(u ? (u.phone ? '+' + u.phone : u.email || '') : '')
    if (u) {
      // keep this device's idea of "my role in this shop" in step with the server
      const list = await myBusinessesCloud().catch(() => [])
      for (const r of list) setRole(r.business_id, r.role)
    }
  }, [business.id])

  useEffect(() => {
    refresh()
    const h = () => { getSyncState().then(setState) }
    window.addEventListener('registerbook_sync_state', h)
    return () => window.removeEventListener('registerbook_sync_state', h)
  }, [refresh])

  const syncNow = async () => {
    setBusy(true)
    await fullSync()
    await refresh()
    setBusy(false)
  }

  if (!isCloudEnabled()) {
    return (
      <Card icon={<CloudOff className="h-5 w-5" />} tone="grey" title="Cloud sync is off"
        text="Supabase keys are not set in this build, so data stays on this device only." />
    )
  }
  const signedIn = !!account
  const error = state?.lastError
  return (
    <>
      <Card
        icon={signedIn && !error ? <CheckCircle2 className="h-5 w-5" /> : signedIn ? <AlertTriangle className="h-5 w-5" /> : <Cloud className="h-5 w-5" />}
        tone={signedIn && !error ? 'green' : signedIn ? 'amber' : 'blue'}
        title={signedIn ? (error ? 'Sync problem' : 'Synced to cloud') : 'Not signed in — data is only on this phone'}
        text={
          signedIn
            ? `${account} · last sync ${ago(state?.lastOkAt ?? null)}${state?.pending ? ` · ${state.pending} change(s) waiting` : ''}`
            : 'Sign in with your mobile number and password on every device to see the same entries everywhere.'
        }
      >
        {error && <p className="mt-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-300">{error}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {signedIn ? (
            <>
              <Btn tone="blue" className="flex-1" disabled={busy} onClick={syncNow}>
                <span className="inline-flex items-center gap-1.5"><RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} /> Sync now</span>
              </Btn>
              <Btn tone="ghost" onClick={() => { setNewPw(''); setPwErr(''); setPwOpen(true) }}>
                <span className="inline-flex items-center gap-1.5"><KeyRound className="h-4 w-4" /> Password</span>
              </Btn>
              <Btn tone="ghost" onClick={() => setLogOutOpen(true)}>Log out</Btn>
            </>
          ) : (
            <Btn tone="blue" className="w-full" onClick={() => setLoginOpen(true)}>Sign in to sync</Btn>
          )}
        </div>
      </Card>

      <Sheet open={pwOpen} onClose={() => setPwOpen(false)} title="Change password">
        <form onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          const r = await changePassword(newPw)
          setBusy(false)
          if (!r.ok) return setPwErr(r.error || 'Could not change password')
          setPwOpen(false)
          toast({ text: 'Password changed', tone: 'ok' })
        }}>
          <input className={inputCls} type="password" autoComplete="new-password" autoFocus value={newPw}
            onChange={(e) => setNewPw(e.target.value)} placeholder="New password (6+ characters)" aria-label="New password" />
          {pwErr && <p className="mt-2 text-sm font-semibold text-[#FF3B30]">{pwErr}</p>}
          <Btn tone="blue" type="submit" className="mt-3 w-full" disabled={busy || newPw.length < 6}>Save password</Btn>
        </form>
      </Sheet>

      <Sheet open={loginOpen} onClose={() => setLoginOpen(false)} title="Sign in to sync">
        <CloudLogin
          initialPhone={business.ownerPhone}
          onSignedIn={async () => {
            setLoginOpen(false)
            setBusy(true)
            await claimInvitesCloud()
            await fullSync() // registers this shop on your account and uploads it
            await refresh()
            setBusy(false)
          }}
        />
      </Sheet>
      {logOutOpen && <LogOutDialog onClose={() => setLogOutOpen(false)} />}
    </>
  )
}

function Card({ icon, title, text, tone, children }: {
  icon: React.ReactNode; title: string; text: string; tone: 'green' | 'amber' | 'blue' | 'grey'; children?: React.ReactNode
}) {
  const bg = { green: 'bg-[#34C759]', amber: 'bg-[#FF9500]', blue: 'bg-[#007AFF]', grey: 'bg-neutral-400' }[tone]
  return (
    <div className="apple-card p-4">
      <div className="flex items-start gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white ${bg}`}>{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="font-bold text-neutral-900 dark:text-white">{title}</div>
          <div className="break-words text-xs text-neutral-500">{text}</div>
        </div>
      </div>
      {children}
    </div>
  )
}
