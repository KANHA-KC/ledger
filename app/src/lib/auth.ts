// Sign-in (mobile number + password by default; email and OTP codes optional) + device PIN.
// When Supabase is configured, a login only succeeds with a REAL session — otherwise the device
// would look logged in but every sync call would be rejected. Demo codes work only in offline mode.
import { getSetting, setSetting } from '../db/db'
import { isCloudEnabled, supabase } from './supabase'

export const DEMO_OTP = '123456'

export type LoginMethod = 'phone' | 'email'

/** True for a 10-digit Indian mobile number (with or without +91 / 0). */
export function isMobile(raw: string): boolean {
  const d = raw.replace(/\D/g, '')
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d
  return /^[6-9]\d{9}$/.test(ten)
}

/** Any Indian mobile format → '+91XXXXXXXXXX' (Supabase stores it as '91XXXXXXXXXX'). */
export function normalizePhone(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '')
  if (digits.length === 10) return `+91${digits}`
  if (digits.length === 11 && digits.startsWith('0')) return `+91${digits.slice(1)}`
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`
  if (rawPhone.startsWith('+')) return rawPhone
  return `+91${digits}`
}

async function sha(s: string) {
  // The 'hisaab:' salt is from the old app name; keep it so existing PINs still work.
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('hisaab:' + s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function setPin(pin: string) {
  await setSetting('pinHash', await sha(pin))
}

/** The PIN lock is optional: signing in to the account is enough. It is on once a PIN is set here. */
export async function hasPin(): Promise<boolean> {
  return !!(await getSetting<string>('pinHash', ''))
}

export async function checkPin(pin: string) {
  const stored = await getSetting<string>('pinHash', '')
  if (!stored) return false
  return stored === (await sha(pin))
}

/** Human-readable reason for the most common Supabase auth errors. */
function explain(msg: string, method: LoginMethod): string {
  const m = msg.toLowerCase()
  if (m.includes('unsupported phone provider') || m.includes('phone') && m.includes('disabled'))
    return 'Mobile login is not switched on for this app yet. Ask the admin to enable the Phone provider in Supabase (Authentication → Providers).'
  if (m.includes('signups not allowed') || m.includes('signup') && m.includes('disabled') || m.includes('user not found'))
    return method === 'email'
      ? 'This email does not have access yet. RegisterBook is invite-only: ask your admin or shop owner to add you.'
      : 'This number does not have access yet. RegisterBook is invite-only: ask your admin or shop owner to add you.'
  if (m.includes('rate limit') || m.includes('security purposes'))
    return 'Too many codes requested. Please wait a minute and try again.'
  if (m.includes('sms') && (m.includes('provider') || m.includes('send')))
    return 'SMS codes are not set up for this app yet. Sign in with your mobile number and password instead.'
  if (m.includes('expired') || m.includes('invalid')) return method === 'email' ? 'Wrong or expired code. Check the latest email.' : 'Wrong or expired OTP.'
  return msg
}

/**
 * Mobile number (default) or email + password sign-in. Accounts are created by an admin or a
 * shop owner. `contact` is treated as an email only when it contains '@'.
 */
export async function signInWithPassword(contact: string, password: string): Promise<{ ok: boolean; error?: string }> {
  if (!isCloudEnabled() || !supabase) return { ok: false, error: 'Cloud is not configured' }
  const byEmail = contact.includes('@')
  const { data, error } = byEmail
    ? await supabase.auth.signInWithPassword({ email: contact.trim().toLowerCase(), password })
    : await supabase.auth.signInWithPassword({ phone: normalizePhone(contact), password })
  if (error || !data.session) {
    const m = (error?.message || '').toLowerCase()
    const what = byEmail ? 'email' : 'mobile number'
    if (m.includes('invalid login')) return { ok: false, error: `Wrong ${what} or password. RegisterBook is invite-only: ask your admin if you do not have an account.` }
    if (m.includes('banned')) return { ok: false, error: 'This account has been disabled. Contact your admin.' }
    return { ok: false, error: error ? explain(error.message, byEmail ? 'email' : 'phone') : 'Sign-in failed' }
  }
  return { ok: true }
}

export async function changePassword(password: string): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Cloud is not configured' }
  if (password.length < 6) return { ok: false, error: 'Use at least 6 characters' }
  const { error } = await supabase.auth.updateUser({ password })
  return error ? { ok: false, error: error.message } : { ok: true }
}

/** Send a one-time code by SMS (phone) or email. */
export async function sendOtp(contact: string, method: LoginMethod = 'phone'): Promise<{ success: boolean; error?: string }> {
  if (!isCloudEnabled() || !supabase) return { success: true } // offline demo mode
  try {
    const { error } =
      method === 'email'
        ? await supabase.auth.signInWithOtp({
            email: contact.trim().toLowerCase(),
            options: { shouldCreateUser: false, /* invite-only: accounts are created by an admin */ emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined },
          })
        : await supabase.auth.signInWithOtp({ phone: normalizePhone(contact), options: { shouldCreateUser: false } })
    if (error) return { success: false, error: explain(error.message, method) }
    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to send code' }
  }
}

/** Verify the code. Cloud mode: true only if Supabase returned a session. */
export async function verifyOtp(contact: string, otp: string, method: LoginMethod = 'phone'): Promise<{ ok: boolean; error?: string }> {
  if (!isCloudEnabled() || !supabase) return otp.trim() === DEMO_OTP ? { ok: true } : { ok: false }
  try {
    const { data, error } =
      method === 'email'
        ? await supabase.auth.verifyOtp({ email: contact.trim().toLowerCase(), token: otp.trim(), type: 'email' })
        : await supabase.auth.verifyOtp({ phone: normalizePhone(contact), token: otp.trim(), type: 'sms' })
    if (error || !data.session) return { ok: false, error: error ? explain(error.message, method) : 'No session returned' }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Verification failed' }
  }
}

export async function hasCloudSession(): Promise<boolean> {
  if (!isCloudEnabled() || !supabase) return false
  const { data } = await supabase.auth.getSession()
  return !!data.session
}

/** Get currently authenticated cloud user */
export async function getCurrentCloudUser() {
  if (!isCloudEnabled() || !supabase) return null
  const { data } = await supabase.auth.getUser()
  return data.user
}

/** Sign out */
export async function signOut() {
  if (isCloudEnabled() && supabase) {
    await supabase.auth.signOut()
  }
}
