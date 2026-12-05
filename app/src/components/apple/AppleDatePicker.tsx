'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { addDaysISO, fromISO, todayISO, toISO } from '../../lib/format'
import { backdropClose, cx } from '../ui'

interface AppleDatePickerProps {
  value: string
  onChange: (iso: string) => void
  max?: string
  min?: string
  lang?: 'hi' | 'en'
  compact?: boolean
  className?: string
  ariaLabel?: string
  time?: string
  onTimeChange?: (hhmm: string) => void
}

function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':')
  const h = Number(hStr)
  const m = Number(mStr)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm
  const period = h >= 12 ? 'pm' : 'am'
  const h12 = h % 12 || 12
  return `${h12}:${String(m).padStart(2, '0')} ${period}`
}

export function AppleDatePicker({
  value,
  onChange,
  max,
  min,
  lang = 'en',
  compact = false,
  className,
  ariaLabel = 'Date',
  time,
  onTimeChange,
}: AppleDatePickerProps) {
  const [open, setOpen] = useState(false)
  const today = todayISO()
  const yesterday = addDaysISO(today, -1)
  const activeISO = value || today
  const [viewMonth, setViewMonth] = useState(() => {
    const d = fromISO(activeISO)
    return { year: d.getFullYear(), month: d.getMonth() }
  })
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const d = fromISO(value || today)
    setViewMonth({ year: d.getFullYear(), month: d.getMonth() })
  }, [open, value, today])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])

  const hi = lang === 'hi'
  const locale = hi ? 'hi-IN' : 'en-IN'

  const displayLabel = useMemo(() => {
    if (!value) return hi ? 'तारीख चुनें' : 'Select date'
    const d = fromISO(value)
    return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  }, [value, locale, hi])

  const monthTitle = useMemo(() => {
    const d = new Date(viewMonth.year, viewMonth.month, 1)
    return d.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
  }, [viewMonth, locale])

  const weekdays = useMemo(() => {
    // 2026-11-29 is a Sunday
    const base = new Date(2026, 10, 29)
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i)
      return d.toLocaleDateString(locale, { weekday: 'short' }).slice(0, 2)
    })
  }, [locale])

  const cells = useMemo(() => {
    const first = new Date(viewMonth.year, viewMonth.month, 1)
    const startOffset = first.getDay()
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate()
    const list: { iso: string; day: number; inMonth: boolean }[] = []

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(viewMonth.year, viewMonth.month, -i)
      list.push({ iso: toISO(d), day: d.getDate(), inMonth: false })
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(viewMonth.year, viewMonth.month, day)
      list.push({ iso: toISO(d), day, inMonth: true })
    }
    const rem = list.length % 7
    if (rem > 0) {
      const need = 7 - rem
      for (let i = 1; i <= need; i++) {
        const d = new Date(viewMonth.year, viewMonth.month + 1, i)
        list.push({ iso: toISO(d), day: d.getDate(), inMonth: false })
      }
    }
    return list
  }, [viewMonth])

  const shiftMonth = (delta: number) => {
    const d = new Date(viewMonth.year, viewMonth.month + delta, 1)
    setViewMonth({ year: d.getFullYear(), month: d.getMonth() })
  }

  const nextMonthStart = toISO(new Date(viewMonth.year, viewMonth.month + 1, 1))
  const prevMonthEnd = toISO(new Date(viewMonth.year, viewMonth.month, 0))
  const canNext = !max || nextMonthStart <= max
  const canPrev = !min || prevMonthEnd >= min

  const pick = (iso: string) => {
    if (max && iso > max) return
    if (min && iso < min) return
    onChange(iso)
    setOpen(false)
  }

  const badge =
    value === today
      ? hi
        ? 'आज'
        : 'Today'
      : value === yesterday
      ? hi
        ? 'कल'
        : 'Yesterday'
      : null

  const calendarBody = (
    <div className="space-y-3">
      {/* Month Header */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => canPrev && shiftMonth(-1)}
          disabled={!canPrev}
          aria-label="Previous month"
          className="apple-press flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 hover:bg-neutral-200 disabled:opacity-30 dark:bg-[#2C2C2E] dark:text-neutral-200 dark:hover:bg-[#3A3A3C]"
        >
          <ChevronLeft className="h-4 w-4 stroke-[2.2]" />
        </button>
        <span className="text-sm font-bold tracking-tight text-neutral-900 dark:text-white">
          {monthTitle}
        </span>
        <button
          type="button"
          onClick={() => canNext && shiftMonth(1)}
          disabled={!canNext}
          aria-label="Next month"
          className="apple-press flex h-8 w-8 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 hover:bg-neutral-200 disabled:opacity-30 dark:bg-[#2C2C2E] dark:text-neutral-200 dark:hover:bg-[#3A3A3C]"
        >
          <ChevronRight className="h-4 w-4 stroke-[2.2]" />
        </button>
      </div>

      {/* Quick Shortcuts */}
      <div className="flex items-center gap-1.5">
        {(!max || today <= max) && (!min || today >= min) && (
          <button
            type="button"
            onClick={() => pick(today)}
            className={cx(
              'apple-press rounded-full px-3 py-1 text-xs font-semibold transition-colors',
              value === today
                ? 'bg-[#007AFF] text-white shadow-sm dark:bg-[#0A84FF]'
                : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-[#2C2C2E] dark:text-neutral-300'
            )}
          >
            {hi ? 'आज' : 'Today'}
          </button>
        )}
        {(!max || yesterday <= max) && (!min || yesterday >= min) && (
          <button
            type="button"
            onClick={() => pick(yesterday)}
            className={cx(
              'apple-press rounded-full px-3 py-1 text-xs font-semibold transition-colors',
              value === yesterday
                ? 'bg-[#007AFF] text-white shadow-sm dark:bg-[#0A84FF]'
                : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-[#2C2C2E] dark:text-neutral-300'
            )}
          >
            {hi ? 'कल' : 'Yesterday'}
          </button>
        )}
      </div>

      {/* Weekday Headers */}
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93] dark:text-[#A1A1A6]">
        {weekdays.map((w, idx) => (
          <div key={idx} className="py-1">
            {w}
          </div>
        ))}
      </div>

      {/* Day Grid */}
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {cells.map((cell) => {
          const disabled = (!!max && cell.iso > max) || (!!min && cell.iso < min)
          const selected = cell.iso === value
          const isToday = cell.iso === today
          return (
            <button
              key={cell.iso}
              type="button"
              disabled={disabled}
              onClick={() => pick(cell.iso)}
              className={cx(
                'apple-press mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm font-medium tabular-numbers transition-all',
                selected
                  ? 'bg-[#007AFF] font-bold text-white shadow-sm dark:bg-[#0A84FF]'
                  : isToday
                  ? 'bg-[#007AFF]/12 font-bold text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]'
                  : cell.inMonth
                  ? 'text-neutral-900 hover:bg-neutral-100 dark:text-white dark:hover:bg-[#2C2C2E]'
                  : 'text-neutral-400/70 hover:bg-neutral-100/60 dark:text-neutral-600 dark:hover:bg-[#2C2C2E]/60',
                disabled && 'pointer-events-none opacity-25'
              )}
            >
              {cell.day}
            </button>
          )
        })}
      </div>

      {onTimeChange && (
        <div className="flex items-center justify-between gap-3 border-t border-black/[0.06] pt-3 dark:border-white/[0.08]">
          <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            {hi ? 'समय' : 'Time'}
          </span>
          <input
            type="time"
            value={time ?? ''}
            onChange={(e) => onTimeChange(e.target.value)}
            aria-label={hi ? 'समय' : 'Time'}
            className="h-9 rounded-lg border border-black/[0.08] bg-neutral-50 px-2.5 text-sm font-semibold tabular-numbers text-neutral-900 outline-none focus:border-[#007AFF] focus:ring-1 focus:ring-[#007AFF] dark:border-white/[0.1] dark:bg-[#1C1C1E] dark:text-white"
          />
        </div>
      )}
    </div>
  )

  return (
    <div ref={wrapRef} className={cx('relative', className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cx(
          'apple-press flex w-full items-center justify-between gap-2 text-left transition-colors outline-none',
          compact
            ? 'h-8 rounded-lg border border-black/[0.08] bg-white px-2.5 text-xs font-semibold text-neutral-800 shadow-sm hover:bg-neutral-50 dark:border-white/10 dark:bg-[#2C2C2E] dark:text-neutral-200'
            : 'h-11 rounded-xl border border-black/[0.08] bg-neutral-50/70 px-3 text-sm font-medium text-neutral-900 hover:bg-neutral-100/70 dark:border-white/[0.1] dark:bg-[#2C2C2E] dark:text-white dark:hover:bg-[#3A3A3C]',
          open && 'border-[#007AFF] ring-1 ring-[#007AFF] dark:border-[#0A84FF] dark:ring-[#0A84FF]'
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate tabular-numbers">{displayLabel}</span>
          {badge && !compact && (
            <span className="shrink-0 rounded-full bg-[#007AFF]/10 px-2 py-0.5 text-[11px] font-semibold text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]">
              {badge}
            </span>
          )}
          {time && !compact && (
            <span className="shrink-0 tabular-numbers text-xs font-medium text-neutral-500 dark:text-neutral-400">
              · {formatTime12h(time)}
            </span>
          )}
        </span>
        <Calendar className={cx('shrink-0 text-[#007AFF] dark:text-[#0A84FF]', compact ? 'h-3.5 w-3.5' : 'h-4 w-4')} />
      </button>

      {open && (
        <>
          {/* Mobile bottom sheet */}
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-sm md:hidden"
            {...backdropClose(() => setOpen(false))}
          >
            <div
              className="w-full max-w-md rounded-t-[28px] border-t border-black/[0.08] bg-white p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-white/[0.1] dark:bg-[#1C1C1E]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto mb-4 h-1 w-9 rounded-full bg-neutral-300 dark:bg-neutral-600" />
              {calendarBody}
            </div>
          </div>

          {/* Desktop popover */}
          <div className="hidden md:block absolute left-0 top-full z-50 mt-2 w-[304px] rounded-2xl border border-black/[0.08] bg-white/95 p-3.5 shadow-2xl backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#1C1C1E]/95">
            {calendarBody}
          </div>
        </>
      )}
    </div>
  )
}
