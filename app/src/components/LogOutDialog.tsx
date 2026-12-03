'use client'

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { logOut } from '../lib/logout'
import { Btn } from './ui'

/** "Log out?" confirmation. Warns before throwing away changes that have not reached the cloud. */
export function LogOutDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<number | null>(null)

  const go = async () => {
    setBusy(true)
    const r = await logOut({ force: pending !== null })
    if (!r.ok) {
      setPending(r.pending ?? 0)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-6" role="dialog" aria-modal="true" aria-label="Log out">
      <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-xl dark:bg-[#1C1C1E]">
        <h2 className="apple-headline text-neutral-900 dark:text-white">Log out?</h2>
        <p className="mt-1.5 text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
          {pending !== null
            ? `${pending} change(s) on this device have not reached the cloud yet (are you offline?). Logging out now will lose them.`
            : 'Your shop stays safe in the cloud and is removed from this device. You can then sign in with any account.'}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <Btn tone="ghost" disabled={busy} onClick={onClose}>
            {t('act.cancel') || 'Cancel'}
          </Btn>
          <Btn tone="danger" disabled={busy} onClick={go}>
            {busy ? 'Logging out…' : pending !== null ? 'Log out anyway' : 'Log out'}
          </Btn>
        </div>
      </div>
    </div>
  )
}
