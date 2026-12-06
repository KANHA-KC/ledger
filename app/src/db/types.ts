// All money is stored in paise (integer). All ids are device-generated UUIDs.

export type Lang = 'hi' | 'en'
export type Direction = 'in' | 'out'
export type BusinessType = 'kirana' | 'kapda' | 'hardware' | 'dairy' | 'khana' | 'seva' | 'kheti' | 'other'

export interface Business {
  id: string
  orgId?: string
  name: string
  type: BusinessType
  ownerPhone: string
  language: Lang
  plan: 'free' | 'basic' | 'pro'
  trialEndsAt: string // ISO date
  fyStartMonth: number // 1-12, India = 4
  createdAt: string
  updatedAt?: string
  deletedAt?: string | null
  serverVersion?: number
}

export type MemberRole = 'owner' | 'admin' | 'editor' | 'viewer'

export interface OrgMember {
  id: string
  name: string
  phone?: string
  email?: string
  avatarUrl?: string
  role: MemberRole
  addedAt: string
  isCurrentUser?: boolean
}

export type AccountKind =
  | 'cash' | 'bank' | 'upi' // wallets (khata) the user sees
  | 'receivable' | 'payable' // udhaar, one system account each; party is a dimension on the ledger line
  | 'asset' | 'stock' | 'loan' // manual-valued, for net worth
  | 'income' | 'expense' | 'equity' // system accounts, never shown to the user

export interface Account {
  id: string
  businessId: string
  orgId?: string
  kind: AccountKind
  name_en: string
  name_hi: string
  icon: string
  opening: number // paise; for asset/stock/loan this is the current manual value
  hidden?: boolean
  system?: boolean
  updatedAt?: string
  deletedAt?: string | null
  serverVersion?: number
}

/** Special categories move money to/from a party's udhaar instead of income/expense. */
export type CategorySpecial = 'udhaar_diya' | 'udhaar_mila' | 'udhaar_liya' | 'udhaar_chukaya'

/** Extra input a category's entry form asks for (set up in Categories → edit). */
export type FieldType = 'text' | 'number' | 'date' | 'money' | 'select' | 'photo' | 'file'

/** Optional standard columns: saved on the entry itself (partyId / note / photoId), not in `extra`. */
export type BuiltinField = 'party' | 'note' | 'photo'

export interface CustomField {
  id: string
  label: string
  /** Hindi name shown in Hindi mode, when `label` was typed in English letters. Filled in on save. */
  label_hi?: string
  type: FieldType
  builtin?: BuiltinField
  options?: string[] // select only
  required?: boolean
  placeholder?: string
}

export interface Category {
  id: string
  businessId: string
  orgId?: string
  parentId: string | null
  direction: Direction
  key?: string // stable key for default categories (used by voice parsing)
  name_en: string
  name_hi: string
  icon: string
  color: string
  isDefault: boolean
  hidden?: boolean
  special?: CategorySpecial
  fields?: CustomField[]
  sort: number
  updatedAt?: string
  deletedAt?: string | null
  serverVersion?: number
}

export interface Party {
  id: string
  businessId: string
  orgId?: string
  name: string // as typed
  nameAlt: string // transliterated copy (other script), for search
  phone: string
  type: 'customer' | 'supplier' | 'worker' | 'lender' | 'other'
  createdAt: string
  updatedAt?: string
  deletedAt?: string | null
  serverVersion?: number
}

export interface TxnSnapshot {
  at: string
  date: string
  amount: number
  direction: Direction
  categoryId: string
  accountId: string | null
  partyId: string | null
  note: string
}

export interface Txn {
  id: string
  businessId: string
  orgId?: string
  date: string // YYYY-MM-DD (local)
  amount: number // paise
  direction: Direction
  categoryId: string | null
  accountId: string | null // default cash account for double-entry ledger lines
  partyId: string | null
  note: string
  photoId?: string | null
  /** Values of the category's custom fields, by field id. Photo / file fields hold a photo id. */
  extra?: Record<string, string>
  createdBy: string
  updatedBy?: string
  createdAt: string
  updatedAt: string
  createdOfflineAt?: string | null
  deletedAt?: string | null
  syncStatus: 'pending' | 'synced'
  serverVersion?: number
  history: TxnSnapshot[]
}

export interface LedgerLine {
  id: string
  businessId: string
  orgId?: string
  txnId: string
  date: string
  accountId: string
  partyId: string | null
  debit: number
  credit: number
}

export interface Photo {
  id: string
  orgId?: string
  businessId?: string
  blob: Blob
  name?: string // original file name (PDFs and other documents)
  serverPath?: string
  createdAt: string
}

export interface DictWord {
  roman: string
  hi: string
  count: number
}

export interface Setting {
  key: string
  value: unknown
}

export type OutboxTable = 'accounts' | 'categories' | 'parties' | 'txns' | 'businesses'
export type OutboxAction = 'upsert' | 'delete'

export type OutboxPayload = { id: string; deleted_at?: string | null } & Record<string, unknown>

export interface OutboxItem {
  id: string
  table: OutboxTable
  action: OutboxAction
  businessId: string
  payload: OutboxPayload
  createdAt: string
  /** The server refused this row (bad data). It is skipped until the row is changed again. */
  error?: string
}
