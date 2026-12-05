const DEVA_DIGITS = '०१२३४५६७८९'

export type AmountEval = {
  /** Evaluated value in rupees (0 when empty or invalid). */
  rupees: number
  /** Integer paise rounded to nearest 0.01 rupee. */
  paise: number
  /** Formatted canonical string for replacing an expression inside an input (e.g. "930" or "930.5"). */
  formatted: string
  /** True if at least one operator (+, -, *, /) appears in the sanitized expression. */
  hasOperator: boolean
  /** Error state if evaluation fails (e.g. division by zero or overflow). */
  error?: 'div0' | 'overflow'
}

/** Normalize Devanagari numerals, visual math signs, and strip whitespace/commas. */
function normalizeRaw(raw: string): string {
  return raw
    .replace(/[०-९]/g, (d) => String(DEVA_DIGITS.indexOf(d)))
    .replace(/[×xX]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/[\s,]+/g, '')
}

/** Format numeric operands in an amount string with Indian-style commas (e.g. 40002 -> 40,002). */
export function formatAmountCommas(expr: string): string {
  if (!expr) return ''
  return expr.replace(/\d+(?:\.\d*)?/g, (num) => {
    const dot = num.indexOf('.')
    const intPart = dot === -1 ? num : num.slice(0, dot)
    const decPart = dot === -1 ? '' : num.slice(dot)
    if (intPart.length <= 3) return intPart + decPart
    const last3 = intPart.slice(-3)
    const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
    return `${rest},${last3}${decPart}`
  })
}

/**
 * Sanitize an arithmetic amount expression while typing:
 * - Allows positive operands with decimals and operators (+, -, *, /).
 * - Replaces consecutive operators (e.g. "500+-" -> "500-").
 * - Prevents multiple decimal points or >4 fractional digits per operand.
 */
export function sanitizeAmountExpr(raw: string): string {
  const s = normalizeRaw(raw).replace(/[^0-9.+\-*/]/g, '')
  let out = ''
  let intDigits = 0
  let fracDigits = 0
  let hasDot = false

  for (const ch of s) {
    if (out.length >= 64) break

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      if (!out) continue
      const last = out[out.length - 1]
      if (last === '+' || last === '-' || last === '*' || last === '/') {
        out = out.slice(0, -1) + ch
      } else {
        if (last === '.') out = out.slice(0, -1)
        out += ch
      }
      intDigits = 0
      fracDigits = 0
      hasDot = false
      continue
    }

    if (ch === '.') {
      if (hasDot) continue
      const last = out[out.length - 1]
      if (!out || last === '+' || last === '-' || last === '*' || last === '/') {
        out += '0.'
        intDigits = 1
      } else {
        out += '.'
      }
      hasDot = true
      fracDigits = 0
      continue
    }

    // Digit '0'-'9'
    if (hasDot) {
      if (fracDigits >= 4) continue
      out += ch
      fracDigits += 1
    } else {
      const prev = out[out.length - 1]
      const beforePrev = out.length >= 2 ? out[out.length - 2] : undefined
      const isLeadingZero =
        prev === '0' &&
        (!beforePrev || beforePrev === '+' || beforePrev === '-' || beforePrev === '*' || beforePrev === '/')
      if (isLeadingZero) {
        out = out.slice(0, -1) + ch
        continue
      }
      if (intDigits >= 10) continue
      out += ch
      intDigits += 1
    }
  }

  return out
}

/** Format a paise value as a clean decimal input string (e.g. 93000 -> "930", 93050 -> "930.5"). */
export function formatPaiseForInput(paise: number): string {
  const rupees = Math.round(paise) / 100
  return Number(rupees.toFixed(2)).toString()
}

/**
 * Safely evaluate a sanitized arithmetic expression using standard operator precedence
 * (* and / before + and -) without eval/Function. Any trailing operator is ignored for live preview.
 */
export function evaluateAmountExpr(raw: string): AmountEval {
  const clean = sanitizeAmountExpr(raw)
  const hasOperator = /[+\-*/]/.test(clean)
  const trimmed = clean.replace(/[+\-*/.]+$/, '')

  if (!trimmed) {
    return { rupees: 0, paise: 0, formatted: '', hasOperator }
  }

  const nums: number[] = []
  const ops: string[] = []
  const tokens = trimmed.match(/\d+(?:\.\d+)?|[+\-*/]/g) ?? []

  for (const tk of tokens) {
    if (tk === '+' || tk === '-' || tk === '*' || tk === '/') {
      ops.push(tk)
    } else {
      const n = Number(tk)
      if (!Number.isFinite(n)) {
        return { rupees: 0, paise: 0, formatted: '', hasOperator, error: 'overflow' }
      }
      nums.push(n)
    }
  }

  if (nums.length === 0) {
    return { rupees: 0, paise: 0, formatted: '', hasOperator }
  }

  // Pass 1: multiplication and division left-to-right
  const addNums: number[] = [nums[0]]
  const addOps: string[] = []

  for (let i = 0; i < ops.length && i + 1 < nums.length; i++) {
    const op = ops[i]
    const next = nums[i + 1]
    if (op === '*') {
      addNums[addNums.length - 1] *= next
    } else if (op === '/') {
      if (next === 0) {
        return { rupees: 0, paise: 0, formatted: '', hasOperator, error: 'div0' }
      }
      addNums[addNums.length - 1] /= next
    } else {
      addOps.push(op)
      addNums.push(next)
    }
  }

  // Pass 2: addition and subtraction left-to-right
  let res = addNums[0]
  for (let i = 0; i < addOps.length; i++) {
    res = addOps[i] === '+' ? res + addNums[i + 1] : res - addNums[i + 1]
  }

  if (!Number.isFinite(res) || Math.abs(res) > 1e12) {
    return { rupees: 0, paise: 0, formatted: '', hasOperator, error: 'overflow' }
  }

  const paise = Math.round(res * 100)
  const rupees = paise / 100
  return {
    rupees,
    paise,
    formatted: formatPaiseForInput(paise),
    hasOperator,
  }
}
