// Hindi names for register columns typed in English letters ("Rate /Qtl", "Wajan", "Baaki/Nagdi").
//
// Two kinds of words show up in column names:
//  - English words ("Rate", "Remaining Amount", "Village"): these need translating (दर, बाकी अमाउंट, गाँव).
//  - Hindi written in English letters ("Wajan", "Nagdi"): these need transliterating (वजन, नगदी).
//    Translating them goes wrong (Wajan → वाजन, Nagdi → नगड़ी).
// A word counts as Hindi-in-English-letters when Google Translate only sounds it out: its
// "translation" is one of the Google keyboard's spellings for it. If every word in the name is like
// that, the name is transliterated word by word; otherwise the whole name is translated as a phrase.
// Offline, nothing is returned and callers keep showing the name as typed.

import { fetchGoogle, hasDevanagari } from './translit'

const cache = new Map<string, string>()
const pending = new Map<string, Promise<string | null>>()
let queue: Promise<string | null> = Promise.resolve(null)
const STORE_KEY = 'rb_hindi_labels'

// Short forms Google gets wrong (Qtl → क़त्ल "murder").
const FIXUPS: [RegExp, string][] = [
  [/क्यूटीएल|(\u0958|\u0915\u093C?)\u0924\u094D\u0932/g, 'क्विंटल'], // क्यूटीएल, क़त्ल, कत्ल
  [/केजी/g, 'किलो'],
]

function loadStore() {
  if (cache.size || typeof localStorage === 'undefined') return
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, string>
    for (const [k, v] of Object.entries(saved)) cache.set(k, v)
  } catch {
    /* ignore */
  }
}

function saveStore() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries([...cache].slice(-300))))
  } catch {
    /* storage full: the in-memory cache still works */
  }
}

const translated = new Map<string, string>()

async function translate(text: string): Promise<string | null> {
  const known = translated.get(text.toLowerCase())
  if (known) return known
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=hi&dt=t&q=' + encodeURIComponent(text)
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 5000)
    const r = await fetch(url, { signal: ctrl.signal })
    clearTimeout(timer)
    if (!r.ok) return null
    const j = await r.json()
    const out = Array.isArray(j?.[0]) ? j[0].map((x: unknown[]) => x?.[0] ?? '').join('') : ''
    if (!out || !hasDevanagari(out)) return null
    translated.set(text.toLowerCase(), out)
    return out
  } catch {
    return null
  }
}

async function compute(label: string): Promise<string | null> {
  const words = [...new Set(label.match(/[A-Za-z]+/g) ?? [])]
  if (!words.length) return null
  const perWord: { w: string; t: string | null; spellings: string[] }[] = []
  for (const w of words) {
    const [t, spellings] = await Promise.all([translate(w), fetchGoogle(w)])
    // A failed lookup (offline, throttled) would make the guess unreliable: give up for now and
    // let the caller try again later, rather than saving a wrong name.
    if (!t || !spellings.length) return null
    perWord.push({ w, t, spellings })
  }

  // Compare in one Unicode form: the two services write letters like ड़ / क़ differently.
  const norm = (x: string) => x.normalize('NFC')
  const allSoundedOut = perWord.every((p) => p.spellings.some((s) => norm(s) === norm(p.t!)))
  let out: string | null
  if (allSoundedOut) {
    const byWord = new Map(perWord.map((p) => [p.w, p.spellings[0]]))
    out = label.replace(/[A-Za-z]+/g, (w) => byWord.get(w) ?? w)
  } else {
    out = await translate(label)
  }
  if (!out) return null
  out = out.normalize('NFC')
  for (const [re, to] of FIXUPS) out = out.replace(re, to)
  return out.trim()
}

/** Hindi name for a column name, or null when it can't be worked out right now (offline). */
export function toHindiLabel(label: string): Promise<string | null> {
  const key = label.trim()
  if (!key) return Promise.resolve(null)
  if (hasDevanagari(key)) return Promise.resolve(key)
  loadStore()
  const hit = cache.get(key)
  if (hit) return Promise.resolve(hit)
  const inFlight = pending.get(key)
  if (inFlight) return inFlight
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null)
  // One name at a time, so a register with many columns doesn't fire dozens of requests at once.
  const p = (queue = queue.then(() => compute(key)).catch(() => null))
    .then((v) => {
      if (v) {
        cache.set(key, v)
        saveStore()
      }
      return v
    })
    .finally(() => pending.delete(key))
  pending.set(key, p)
  return p
}

/** Already-known Hindi name, without waiting. */
export function cachedHindiLabel(label: string): string | undefined {
  loadStore()
  return cache.get(label.trim())
}
