import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { MemberRole } from '../db/types'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''

export const isCloudEnabled = (): boolean => {
  return Boolean(
    supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl.startsWith('https://') &&
    supabaseAnonKey.length > 20 &&
    !supabaseUrl.includes('placeholder')
  )
}

// On a weak 2G/3G signal a request can hang for minutes. Give up after a while so the
// app stays responsive; the data is safe on the phone and the next sync retries it.
const CLOUD_TIMEOUT_MS = 45_000
const fetchWithTimeout: typeof fetch = (input, init) => {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new Error('Network too slow — will retry')), CLOUD_TIMEOUT_MS)
  init?.signal?.addEventListener('abort', () => ctrl.abort(init.signal?.reason))
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer))
}

export const supabase: SupabaseClient | null = isCloudEnabled()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: { fetch: fetchWithTimeout },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null

export interface CloudOrgResult {
  org_id: string
  business_id: string
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface CloudSyncPullResult {
  business: any | null
  accounts: any[]
  categories: any[]
  parties: any[]
  txns: any[]
  server_version: number
  /** Paged answers: more rows are waiting after server_version. */
  has_more?: boolean
}

export interface CloudBusinessRow {
  org_id: string
  org_name: string
  business_id: string
  name: string
  type: string
  language: string
  owner_phone: string
  fy_start_month: number
  created_at: string
  role: MemberRole
}

/** Register a shop on the server using the device's own business id (safe to retry). */
export async function createOrgCloud(opts: {
  orgName: string
  bizName: string
  bizType?: string
  language?: string
  businessId: string
  ownerPhone?: string
}): Promise<CloudOrgResult | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('create_org', {
    p_org_name: opts.orgName,
    p_biz_name: opts.bizName,
    p_biz_type: opts.bizType ?? 'other',
    p_language: opts.language ?? 'hi',
    p_business_id: opts.businessId,
    p_owner_phone: opts.ownerPhone ?? '',
  })
  if (error) throw error
  return data as CloudOrgResult
}

/** Shops the signed-in user belongs to (owner, admin, editor or viewer). */
export async function myBusinessesCloud(): Promise<CloudBusinessRow[]> {
  if (!supabase) return []
  const { data, error } = await supabase.rpc('my_businesses')
  if (error) throw error
  return (data as CloudBusinessRow[]) ?? []
}

/** Permanently delete a business (and its org if empty). Admin/owner only. */
export async function deleteBusinessCloud(businessId: string): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.rpc('delete_business', { p_business_id: businessId })
  if (error) throw error
}

/** Join any shops this phone/email was invited to. */
export async function claimInvitesCloud(): Promise<number> {
  if (!supabase) return 0
  const { data, error } = await supabase.rpc('claim_my_invites')
  if (error) {
    console.warn('[Supabase] claim_my_invites:', error.message)
    return 0
  }
  return Number(data) || 0
}

/** Which sign-in methods are switched on in the Supabase project (Auth → Providers). */
export async function getAuthProviders(): Promise<{ phone: boolean; email: boolean }> {
  if (!isCloudEnabled()) return { phone: false, email: false }
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey } })
    const json = await res.json()
    return { phone: !!json?.external?.phone, email: !!json?.external?.email }
  } catch {
    return { phone: true, email: true }
  }
}

export async function acceptInviteCloud(inviteId: string): Promise<{ success: boolean; org_id: string } | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('accept_invite', {
    p_invite_id: inviteId,
  })
  if (error) {
    console.error('[Supabase] accept_invite error:', error)
    throw error
  }
  return data as { success: boolean; org_id: string }
}

export async function syncPushCloud(businessId: string, changes: Record<string, unknown>): Promise<number | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('sync_push', {
    p_business_id: businessId,
    p_changes: changes,
  })
  if (error) {
    console.error('[Supabase] sync_push error:', error)
    throw error
  }
  return Number(data)
}

let pullPagesSupported = true

/**
 * Changes since `since`. With `limit` the server answers in pages (has_more = ask again from
 * the returned server_version). Servers without paging just send everything.
 */
export async function syncPullCloud(businessId: string, since: number, limit?: number): Promise<CloudSyncPullResult | null> {
  if (!supabase) return null
  const paged = !!limit && pullPagesSupported
  const { data, error } = await supabase.rpc('sync_pull', {
    p_business_id: businessId,
    p_since: since,
    ...(paged ? { p_limit: limit } : {}),
  })
  if (error && paged && (error.code === 'PGRST202' || /p_limit/.test(error.message ?? ''))) {
    pullPagesSupported = false // server not updated yet
    return syncPullCloud(businessId, since)
  }
  if (error) {
    console.error('[Supabase] sync_pull error:', error)
    throw error
  }
  return data as CloudSyncPullResult
}

export interface MemberRow {
  userId: string
  name: string
  phone: string
  avatarUrl: string
  role: MemberRole
  isCurrentUser: boolean
}

export interface InviteRow {
  id: string
  phone: string
  role: MemberRole
  expiresAt: string
}

export interface CurrentProfile {
  id: string
  name: string
  phone: string
  email: string
  avatarUrl: string
}

const DEFAULT_PROFILE_NAME = 'Dilip Chandravanshi'

/** Fetch the signed-in user's profile from `public.profiles`, backfilling a blank name if needed. */
export async function fetchCurrentProfile(): Promise<CurrentProfile | null> {
  if (!supabase) return null
  const { data: authData } = await supabase.auth.getUser()
  const user = authData.user
  if (!user) return null

  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, phone, email, avatar_url')
    .eq('id', user.id)
    .maybeSingle()

  if (error) {
    console.warn('[Supabase] fetchCurrentProfile:', error.message)
    return {
      id: user.id,
      name: DEFAULT_PROFILE_NAME,
      phone: user.phone ?? '',
      email: user.email ?? '',
      avatarUrl: '',
    }
  }

  let name = (data?.name ?? '').trim()
  if (!name) {
    name = DEFAULT_PROFILE_NAME
    if (data) {
      await supabase.from('profiles').update({ name }).eq('id', user.id)
    }
  }

  return {
    id: user.id,
    name,
    phone: data?.phone ?? user.phone ?? '',
    email: data?.email ?? user.email ?? '',
    avatarUrl: data?.avatar_url ?? '',
  }
}

/** Update the signed-in user's display name and/or profile picture in `public.profiles`. */
export async function updateMyProfile(opts: { name?: string; avatarUrl?: string }): Promise<void> {
  if (!supabase) return
  const patch: Record<string, string> = {}
  if (opts.name !== undefined) {
    const clean = opts.name.trim()
    if (clean) patch.name = clean
  }
  if (opts.avatarUrl !== undefined) {
    patch.avatar_url = opts.avatarUrl
  }
  if (Object.keys(patch).length === 0) return

  const { data: authData } = await supabase.auth.getUser()
  const user = authData.user
  if (!user) return
  const { error } = await supabase.from('profiles').update(patch).eq('id', user.id)
  if (error) throw error
}

/** Update the business & organization display name in Supabase when an Admin renames it. */
export async function updateOrgNameCloud(orgId: string | undefined, businessId: string, name: string): Promise<void> {
  if (!supabase) return
  const clean = name.trim()
  if (!clean) return
  const { error: bizErr } = await supabase.from('businesses').update({ name: clean }).eq('id', businessId)
  if (bizErr) console.warn('[Supabase] update business name:', bizErr.message)
  if (orgId) {
    const { error: orgErr } = await supabase.from('organizations').update({ name: clean }).eq('id', orgId)
    if (orgErr) console.warn('[Supabase] update organization name:', orgErr.message)
  }
}

export async function fetchOrgMembers(orgId: string): Promise<{ members: MemberRow[]; invites: InviteRow[] } | null> {
  if (!supabase) return null

  const currentUser = (await supabase.auth.getUser()).data.user

  // Fetch memberships joined with profiles
  const { data: memData, error: memError } = await supabase
    .from('memberships')
    .select('role, user_id, profiles(id, name, phone, email, avatar_url)')
    .eq('org_id', orgId)

  if (memError) {
    console.error('[Supabase] fetch memberships error:', memError)
    return null
  }

  const members: MemberRow[] = (memData || []).map((m: any) => {
    const isMe = currentUser ? currentUser.id === m.user_id : false
    const rawName = (m.profiles?.name ?? '').trim()
    return {
      userId: m.user_id,
      name: rawName || (isMe ? DEFAULT_PROFILE_NAME : m.profiles?.email || m.profiles?.phone || 'User'),
      phone: m.profiles?.phone || m.profiles?.email || '',
      avatarUrl: m.profiles?.avatar_url ?? '',
      role: m.role as MemberRole,
      isCurrentUser: isMe,
    }
  })

  // Fetch invitations
  const { data: invData, error: invError } = await supabase
    .from('invitations')
    .select('id, phone, email, role, expires_at')
    .eq('org_id', orgId)
    .is('accepted_at', null)

  if (invError) {
    console.error('[Supabase] fetch invitations error:', invError)
  }

  const invites: InviteRow[] = (invData || []).map((i: any) => ({
    id: i.id,
    phone: i.phone || i.email || '',
    role: i.role as MemberRole,
    expiresAt: i.expires_at,
  }))

  return { members, invites }
}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('Cloud is not configured')
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message.replace(/^.*?:\s*(?=Only|Not|Invalid|Password|New person|That is|A shop|Shop not|User not|You cannot|Admins|The owner|View-only)/, ''))
  return data as T
}

/** Add a team member by mobile number (or email). Sign-ups are closed, so a new person gets a login with this starting password. */
export async function inviteMemberCloud(orgId: string, contact: string, role: MemberRole, password?: string, name?: string): Promise<{ created: boolean; user_id?: string }> {
  if (role === 'owner') throw new Error('A shop has only one owner')
  return rpc('team_add_member', { p_org: orgId, p_contact: contact.trim(), p_role: role, p_password: password || null, p_name: name || '' })
}

// ---- Platform admin (people listed in public.platform_admins) ----
export type AdminShop = { id: string; orgId: string; name: string }
export type AdminUser = {
  id: string; email: string | null; phone: string | null; name: string; createdAt: string; lastSignInAt: string | null
  disabled: boolean; isAdmin: boolean; shops: (AdminShop & { role: string })[]
}
export const isPlatformAdminCloud = () => rpc<boolean>('is_platform_admin')
export const adminListUsers = () => rpc<{ users: AdminUser[]; shops: AdminShop[] }>('admin_list_users')
/** contact: a mobile number (default) or an email address. */
export const adminCreateUser = (o: { contact: string; password: string; name?: string; orgId?: string; role?: MemberRole }) =>
  rpc<{ user_id: string; created: boolean }>('admin_create_user', {
    p_contact: o.contact.trim(), p_password: o.password, p_name: o.name ?? '', p_org: o.orgId || null, p_role: o.role ?? 'editor',
  })
export const adminSetPassword = (userId: string, password: string) => rpc<void>('admin_set_password', { p_user: userId, p_password: password })
export const adminSetDisabled = (userId: string, disabled: boolean) => rpc<void>('admin_set_disabled', { p_user: userId, p_disabled: disabled })

export async function removeMemberCloud(orgId: string, userId: string): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase
    .from('memberships')
    .delete()
    .eq('org_id', orgId)
    .eq('user_id', userId)

  if (error) {
    console.error('[Supabase] removeMember error:', error)
    throw error
  }
  return true
}

export async function revokeInviteCloud(inviteId: string): Promise<boolean> {
  if (!supabase) return false
  const { error } = await supabase
    .from('invitations')
    .delete()
    .eq('id', inviteId)

  if (error) {
    console.error('[Supabase] revokeInvite error:', error)
    throw error
  }
  return true
}

// ---- Per-register access (Admin / Member, Member gets Editor or Viewer per register) ----
export type RegisterAccessRow = { user_id: string; category_id: string; access: 'editor' | 'viewer' }

/** Admins get every member's grants in the shop; members get only their own (row-level security). */
export async function fetchRegisterAccessCloud(businessId: string): Promise<RegisterAccessRow[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('register_access')
    .select('user_id, category_id, access')
    .eq('business_id', businessId)
  if (error) throw error
  return (data ?? []) as RegisterAccessRow[]
}

/** Replace everything one member can open in this shop. grants: { registerId: 'editor' | 'viewer' } */
export const replaceRegisterAccessCloud = (businessId: string, userId: string, grants: Record<string, 'editor' | 'viewer'>) =>
  rpc<number>('register_access_replace', { p_business: businessId, p_user: userId, p_grants: grants })

export const setMemberRoleCloud = (orgId: string, userId: string, role: MemberRole) =>
  rpc<void>('team_set_role', { p_org: orgId, p_user: userId, p_role: role })

export const renameMemberCloud = (orgId: string, userId: string, name: string) =>
  rpc<void>('team_rename_member', { p_org: orgId, p_user: userId, p_name: name.trim() })
