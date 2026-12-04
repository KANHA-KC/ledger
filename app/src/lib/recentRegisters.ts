const KEY_PREFIX = 'rb_recent_regs_'

export function readRecentRegisters(businessId: string): Record<string, number> {
  if (typeof window === 'undefined' || !businessId) return {}
  try {
    const raw = localStorage.getItem(KEY_PREFIX + businessId)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function touchRecentRegister(businessId: string, categoryId: string): void {
  if (typeof window === 'undefined' || !businessId || !categoryId) return
  try {
    const map = readRecentRegisters(businessId)
    map[categoryId] = Date.now()
    // Keep only the 30 most recent entries to avoid unbounded storage growth.
    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 30)
    localStorage.setItem(KEY_PREFIX + businessId, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    /* ignore storage errors */
  }
}
