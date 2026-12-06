'use client'

// Real sign-in against Supabase. RegisterBook is invite-only: an admin (or shop owner) creates the
// login with a starting password, so MOBILE NUMBER + password is the default. Email is a secondary
// tab; one-time codes (SMS / email) are offered as a link (SMS needs an SMS provider in Supabase).

import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Mail, Smartphone } from 'lucide-react'
import { isMobile, sendOtp, signInWithPassword, verifyOtp, type LoginMethod } from '../lib/auth'
import { getAuthProviders, supabase } from '../lib/supabase'
import { Btn, cx, inputCls } from './ui'

const last10 = (s: string) => s.replace(/\D/g, '').slice(-10)

export function CloudLogin({ onSignedIn, initialPhone = '' }: { onSignedIn: (contact: { phone: string; email: string }) => void; initialPhone?: string }) {
  const [providers, setProviders] = useState<{ phone: boolean; email: boolean } | null>(null)
  const [kind, setKind] = useState<LoginMethod>('phone')
  const [useCode, setUseCode] = useState(false)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [phone, setPhone] = useState(last10(initialPhone))
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const doneRef = useRef(false)
  const finish = (c: { phone: string; email: string }) => {
    if (doneRef.current) return // verifyOtp and the auth listener can both report the sign-in
    doneRef.current = true
    onSignedIn(c)
  }

  useEffect(() => {
    getAuthProviders().then((p) => {
      setProviders(p)
      if (!p.phone && p.email) setKind('email')
    })
  }, [])

  // An email may contain a magic link instead of / as well as a code: opening it signs in too.
  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session)
        finish({ phone: last10(session.user.phone ?? '') || last10(phone), email: session.user.email ?? '' })
    })
    return () => data.subscription.unsubscribe()
  }, [phone]) // eslint-disable-line react-hooks/exhaustive-deps

  const contact = kind === 'phone' ? last10(phone) : email.trim()
  const validContact = kind === 'phone' ? isMobile(contact) : /^\S+@\S+\.\S+$/.test(contact)
  const asContact = () => ({ phone: kind === 'phone' ? contact : '', email: kind === 'email' ? contact.toLowerCase() : '' })

  const send = async () => {
    if (!validContact) return setErr(kind === 'phone' ? 'Enter a 10-digit mobile number' : 'Enter a valid email address')
    setBusy(true)
    setErr('')
    const r = await sendOtp(contact, kind)
    setBusy(false)
    if (r.success) setSent(true)
    else setErr(r.error || 'Could not send the code')
  }

  const passwordSignIn = async () => {
    if (!validContact) return setErr(kind === 'phone' ? 'Enter a 10-digit mobile number' : 'Enter a valid email address')
    if (!password) return setErr('Enter your password')
    setBusy(true)
    setErr('')
    const r = await signInWithPassword(contact, password)
    setBusy(false)
    if (r.ok) finish(asContact())
    else setErr(r.error || 'Sign-in failed')
  }

  const verify = async () => {
    setBusy(true)
    setErr('')
    const r = await verifyOtp(contact, code, kind)
    setBusy(false)
    if (r.ok) finish(asContact())
    else setErr(r.error || 'Wrong code')
  }

  if (!providers) return <div className="py-8 text-center text-sm text-neutral-500">Loading…</div>

  if (!providers.phone && !providers.email) {
    return (
      <p className="rounded-xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
        No sign-in method is enabled in Supabase. Turn on Phone (and optionally Email) under Authentication → Providers.
      </p>
    )
  }

  const tabs = ([
    ['phone', 'Mobile', Smartphone, providers.phone],
    ['email', 'Email', Mail, providers.email],
  ] as const).filter((x) => x[3])

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!useCode) passwordSignIn()
        else if (sent) verify()
        else send()
      }}
    >
      {!sent && tabs.length > 1 && (
        <div className="mb-4 flex gap-1 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
          {tabs.map(([m, label, Icon]) => (
            <button
              key={m}
              type="button"
              onClick={() => { setKind(m); setErr('') }}
              className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-bold',
                kind === m ? 'bg-white text-neutral-900 shadow-sm dark:bg-[#2C2C2E] dark:text-white' : 'text-neutral-500')}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>
      )}

      {!sent ? (
        <>
          {kind === 'phone' ? (
            <div className="flex gap-2">
              <div className="flex h-[46px] items-center rounded-xl border border-black/10 bg-neutral-100 px-3.5 text-base font-bold text-neutral-700 dark:border-white/10 dark:bg-neutral-800 dark:text-neutral-300">+91</div>
              <input className={`${inputCls} text-xl font-bold tracking-wider`} type="tel" inputMode="numeric" autoFocus autoComplete="tel-national" maxLength={10}
                value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98xxxxxxxx" aria-label="Mobile number" />
            </div>
          ) : (
            <input className={`${inputCls} text-lg`} type="email" inputMode="email" autoFocus autoComplete="email"
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email" />
          )}
          {!useCode && (
            <div className="relative mt-2">
              <input
                className={`${inputCls} pr-11 text-lg`}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                aria-label="Password"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="apple-press absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          )}
          <p className="mt-2 text-xs text-neutral-500">
            Use the same {kind === 'phone' ? 'mobile number' : 'email'} on every device to see the same data.
            {!useCode && ' No account? RegisterBook is invite-only: ask your admin or shop owner.'}
          </p>
          <button type="button" className="mt-1.5 text-xs font-semibold text-[#007AFF]" onClick={() => { setUseCode(!useCode); setErr('') }}>
            {useCode ? 'Use password instead' : kind === 'phone' ? 'Get a code by SMS instead' : 'Get a code by email instead'}
          </button>
        </>
      ) : (
        <>
          <p className="mb-2 text-center text-sm text-neutral-600 dark:text-neutral-300">
            Code sent to <b>{kind === 'phone' ? '+91 ' + contact : contact}</b>
            {kind === 'email' && <span className="block text-xs text-neutral-500">Enter the code, or just tap the link in the email.</span>}
          </p>
          <input className={`${inputCls} text-center text-3xl font-bold tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code"
            autoFocus maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Code" />
          <button type="button" className="mt-2 text-xs font-semibold text-[#007AFF]" onClick={() => { setSent(false); setCode(''); setErr('') }}>
            Change {kind === 'phone' ? 'number' : 'email'} / resend
          </button>
        </>
      )}

      {err && <p className="mt-3 text-sm font-semibold text-[#FF3B30]" role="alert">{err}</p>}

      <Btn tone="blue" type="submit" className="mt-4 w-full"
        disabled={busy || (!useCode ? !validContact || !password : sent ? code.length < 6 : !validContact)}>
        {busy ? 'Please wait…' : !useCode ? 'Sign in' : sent ? 'Verify & continue' : 'Send code'}
      </Btn>
    </form>
  )
}
