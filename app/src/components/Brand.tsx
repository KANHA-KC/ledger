// RegisterBook brand: the logo mark, the wordmark and the full-screen loader.
// The mark is a ruled register page with a green bookmark ribbon on a blue tile.

import { useId } from 'react'
import { cx } from './ui'

export const APP_NAME = 'RegisterBook'

/** Square logo mark. `animated` draws the ruled lines in a loop (used by the loader). */
export function Logo({ size = 40, animated = false, className }: { size?: number; animated?: boolean; className?: string }) {
  // Each copy needs its own gradient id: a shared id would point at a copy that may be hidden.
  const tileId = `rb-tile-${useId().replace(/:/g, '')}`
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={APP_NAME}
      className={cx('shrink-0', animated && 'rb-logo-anim', className)}
    >
      <defs>
        <linearGradient id={tileId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2F8BFF" />
          <stop offset="1" stopColor="#0047C8" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${tileId})`} />
      {/* page shadow */}
      <rect x="17" y="13" width="32" height="40" rx="4" fill="#001F66" opacity="0.25" />
      {/* the register page */}
      <rect className="rb-page" x="15" y="11" width="32" height="40" rx="4" fill="#fff" />
      {/* binding strip */}
      <rect x="15" y="11" width="7" height="40" rx="3" fill="#D6E6FF" />
      <rect x="20" y="11" width="2" height="40" fill="#D6E6FF" />
      {/* ruled lines */}
      <g stroke="#0A6CFF" strokeWidth="2.6" strokeLinecap="round">
        <line className="rb-line rb-l1" x1="26" y1="22" x2="42" y2="22" pathLength="1" />
        <line className="rb-line rb-l2" x1="26" y1="29.5" x2="42" y2="29.5" pathLength="1" />
        <line className="rb-line rb-l3" x1="26" y1="37" x2="36" y2="37" pathLength="1" />
      </g>
      {/* bookmark ribbon */}
      <path className="rb-ribbon" d="M38 8h7v17l-3.5-3-3.5 3z" fill="#34C759" />
    </svg>
  )
}

/** Logo + name, used in headers and the sidebar. */
export function BrandMark({ size = 36, sub, className }: { size?: number; sub?: string; className?: string }) {
  return (
    <div className={cx('flex min-w-0 items-center gap-2.5', className)}>
      <Logo size={size} />
      <div className="min-w-0 leading-tight">
        <div className="apple-headline truncate text-neutral-900 dark:text-white">
          Register<span className="text-[#007AFF]">Book</span>
        </div>
        {sub && <div className="truncate text-xs font-medium text-neutral-500 dark:text-[#A1A1A6]">{sub}</div>}
      </div>
    </div>
  )
}

/** Full-screen loader: animated logo, wordmark and a soft progress bar. */
export function BrandLoader({ label }: { label?: string }) {
  return (
    <div className="flex h-screen items-center justify-center bg-[#F2F2F7] dark:bg-black" role="status" aria-live="polite">
      <div className="rb-loader-in flex flex-col items-center gap-4">
        <div className="rb-float drop-shadow-[0_10px_24px_rgba(0,102,255,0.35)]">
          <Logo size={72} animated />
        </div>
        <div className="text-xl font-bold tracking-tight text-neutral-900 dark:text-white">
          Register<span className="text-[#007AFF]">Book</span>
        </div>
        <div className="h-1 w-28 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/10">
          <div className="rb-bar h-full w-1/3 rounded-full bg-[#007AFF]" />
        </div>
        <span className="sr-only">{label || 'Loading RegisterBook…'}</span>
        {label && <span className="text-sm font-medium text-neutral-500">{label}</span>}
      </div>
    </div>
  )
}

/** Small inline version for cards and buttons. */
export function InlineLoader({ label, size = 36 }: { label?: string; size?: number }) {
  return (
    <div className="flex flex-col items-center gap-3 py-8 text-sm text-neutral-600 dark:text-neutral-300" role="status">
      <Logo size={size} animated />
      {label}
    </div>
  )
}
