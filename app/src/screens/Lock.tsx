'use client'

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock as LockIcon, LogOut } from 'lucide-react'
import { checkPin, setPin, verifyOtp, sendOtp, getCurrentCloudUser, type LoginMethod } from '../lib/auth'
import { Btn, inputCls } from '../components/ui'
import { PinPad } from './PinPad'
import { LogOutDialog } from '../components/LogOutDialog'
import { Logo } from '../components/Brand'


export function Lock({
  onUnlock,
  businessName,
  phone,
}: {
  onUnlock: () => void
  businessName: string
  phone: string
}) {
  const { t } = useTranslation()
  const [err, setErr] = useState('')
  const [mode, setMode] = useState<'pin' | 'otp' | 'newPin'>('pin')
  const [otp, setOtp] = useState('')
  // Forgot-PIN re-verifies with the account's mobile number (or its email if it has no mobile).
  const [contact, setContact] = useState<{ value: string; method: LoginMethod }>({ value: phone, method: 'phone' })
  const [leaving, setLeaving] = useState(false)

  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-y-auto bg-[#F2F2F7]/95 p-6 backdrop-blur-2xl dark:bg-black/95">
      {/* Brand Icon */}
      <Logo size={64} className="mb-2 drop-shadow-lg" />
      <div className="mb-8 flex items-center gap-1.5 text-sm font-semibold text-[#6E6E73] dark:text-[#A1A1A6]">
        <LockIcon className="h-4 w-4" />
        <span>{businessName}</span>
      </div>

      {mode === 'pin' && (
        <>
          <PinPad
            key="pin"
            title={t('lock.title') || 'Enter Passcode'}
            subtitle="RegisterBook is locked"
            error={err}
            onDone={async (p) => {
              if (await checkPin(p)) {
                onUnlock()
              } else {
                setErr(t('lock.wrong') || 'Wrong passcode, try again')
                try {
                  navigator.vibrate?.([60, 40, 60])
                } catch {
                  /* noop */
                }
              }
            }}
          />
          <div className="mt-6 flex flex-col items-center gap-3">

            <button
              className="apple-press text-xs font-semibold text-[#007AFF] dark:text-[#0A84FF] hover:underline"
              onClick={() => {
                setErr('')
                setMode('otp')
                getCurrentCloudUser()
                  .then((u) => {
                    const mobile = (u?.phone || phone || '').replace(/\D/g, '').slice(-10)
                    const c = mobile
                      ? { value: mobile, method: 'phone' as const }
                      : u?.email
                        ? { value: u.email, method: 'email' as const }
                        : { value: phone, method: 'phone' as const }
                    setContact(c)
                    return sendOtp(c.value, c.method)
                  })
                  .then((r) => { if (r && !r.success && r.error) setErr(r.error) })
                  .catch(() => {})
              }}
            >
              {t('lock.forgot') || 'Forgot Passcode?'}
            </button>

            <button
              type="button"
              onClick={() => setLeaving(true)}
              className="apple-press mt-2 flex items-center gap-1.5 text-xs font-semibold text-[#6E6E73] hover:text-[#FF3B30] dark:text-[#A1A1A6]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Not you? Log out
            </button>
          </div>

          {leaving && <LogOutDialog onClose={() => setLeaving(false)} />}
        </>
      )}

      {mode === 'otp' && (
        <form
          className="w-full max-w-xs"
          onSubmit={async (e) => {
            e.preventDefault()
            const res = await verifyOtp(contact.value, otp, contact.method)
            if (res.ok) {
              setErr('')
              setMode('newPin')
            } else {
              setErr(res.error || t('onb.wrongOtp') || 'Invalid OTP code')
            }
          }}
        >
          <div className="text-center">
            <h1 className="apple-title-2 mb-1 text-neutral-900 dark:text-white">
              {t('onb.otpTitle') || 'Verify Phone'}
            </h1>
            <p className="mb-4 text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
              {contact.method === 'email' ? `Code sent to ${contact.value}` : t('onb.otpSent', { phone: '+91 ' + contact.value }) || `Code sent to +91 ${contact.value}`}
            </p>
          </div>

          <input
            className={`${inputCls} text-center text-3xl font-bold tracking-[0.4em]`}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={8}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
            aria-label={t('onb.otpTitle')}
          />


          {err && (
            <p className="mt-2 text-center text-xs font-semibold text-[#FF3B30]">{err}</p>
          )}

          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <Btn
              tone="ghost"
              onClick={() => {
                setErr('')
                setMode('pin')
              }}
            >
              {t('act.back') || 'Back'}
            </Btn>
            <Btn tone="blue" type="submit" disabled={otp.length < 6}>
              {t('act.next') || 'Next'}
            </Btn>
          </div>
        </form>
      )}

      {mode === 'newPin' && (
        <PinPad
          key="new"
          title={t('onb.pinTitle') || 'Set New Passcode'}
          subtitle="Choose a 4-digit code"
          onDone={async (p) => {
            await setPin(p)
            onUnlock()
          }}
        />
      )}
    </div>
  )
}
