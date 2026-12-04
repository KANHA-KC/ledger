/* RegisterBook service worker: lets the app open and move between screens with weak or no internet.
 *
 * All ledger data already lives on the phone (IndexedDB) and syncs on its own, so this worker only
 * has to keep the app's own files (pages, scripts, styles, icons) on the device:
 *  - /_next/static/* (hashed, never change)  → cache first
 *  - pages and in-app navigation data (RSC)   → network first, but give up after a few seconds on a
 *                                                slow connection and show the saved copy instead
 *  - anything on another host (Supabase, fonts…) is not touched
 */

const VERSION = 'v2'
const STATIC_CACHE = `rb-static-${VERSION}`
const PAGE_CACHE = `rb-pages-${VERSION}`
const NETWORK_TIMEOUT_MS = 3500

// Screens to keep ready even if the user has not opened them yet.
const PRECACHE_PAGES = [
  '/', '/entries', '/add/in', '/add/out', '/categories', '/reports',
  '/udhaar', '/wallets', '/bin', '/more',
]
const PRECACHE_FILES = [
  '/manifest.json',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
]

const STATIC_RE = /\/_next\/static\/[^"'\s\\)]+/g

async function cacheStaticFrom(html) {
  const urls = Array.from(new Set(html.match(STATIC_RE) || []))
  const cache = await caches.open(STATIC_CACHE)
  await Promise.all(
    urls.map(async (u) => {
      if (await cache.match(u)) return
      try {
        const res = await fetch(u)
        if (res.ok) await cache.put(u, res)
      } catch { /* try again next time */ }
    }),
  )
}

async function precache() {
  const statics = await caches.open(STATIC_CACHE)
  await Promise.all(PRECACHE_FILES.map((u) => statics.add(u).catch(() => {})))
  const pages = await caches.open(PAGE_CACHE)
  for (const path of PRECACHE_PAGES) {
    try {
      const res = await fetch(path, { credentials: 'same-origin' })
      if (!res.ok) continue
      await pages.put(path, res.clone())
      await cacheStaticFrom(await res.text())
    } catch { /* offline during install: pages get cached as they are visited */ }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('rb-') && key !== STATIC_CACHE && key !== PAGE_CACHE) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})

// The page sends the scripts/styles it already loaded, so the first visit is cached too.
self.addEventListener('message', (event) => {
  const data = event.data || {}
  if (data.type === 'CACHE_URLS' && Array.isArray(data.urls)) {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(STATIC_CACHE)
        for (const u of data.urls) {
          try {
            const url = new URL(u, self.location.origin)
            if (url.origin !== self.location.origin || !url.pathname.startsWith('/_next/static/')) continue
            if (await cache.match(url.href)) continue
            const res = await fetch(url.href)
            if (res.ok) await cache.put(url.href, res)
          } catch { /* ignore */ }
        }
      })(),
    )
  }
})

/** Cache key for a page or its RSC payload (Next adds a random ?_rsc= value to each request). */
function pageKey(request) {
  const url = new URL(request.url)
  url.searchParams.delete('_rsc')
  const isRsc = request.headers.get('RSC') === '1'
  if (!isRsc) return url.pathname + url.search
  const prefetch = request.headers.get('Next-Router-Prefetch') === '1'
  url.searchParams.set('__rb', prefetch ? 'prefetch' : 'rsc')
  return url.pathname + url.search
}

function timeout(ms) {
  return new Promise((resolve) => setTimeout(() => resolve(null), ms))
}

async function networkFirst(event) {
  const { request } = event
  const cache = await caches.open(PAGE_CACHE)
  const key = pageKey(request)

  const network = fetch(request)
    .then(async (res) => {
      if (res.ok && res.type === 'basic') {
        await cache.put(key, res.clone())
        if (request.mode === 'navigate') cacheStaticFrom(await res.clone().text()).catch(() => {})
      }
      return res
    })
    .catch(() => null)
  // Keep the download going in the background so the saved copy is fresh next time.
  event.waitUntil(network)

  const cached = await cache.match(key, { ignoreVary: true })
  const fast = await Promise.race([network, cached ? timeout(NETWORK_TIMEOUT_MS) : new Promise(() => {})])
  if (fast) return fast
  if (cached) return cached

  // Nothing saved for this exact screen
  const res = await network
  if (res) return res
  if (request.headers.get('RSC') === '1') {
    const full = await cache.match(key.replace('__rb=prefetch', '__rb=rsc'), { ignoreVary: true })
    const pre = await cache.match(key.replace('__rb=rsc', '__rb=prefetch'), { ignoreVary: true })
    if (full || pre) return full || pre
    return Response.error() // Next then falls back to a full page load, handled below
  }
  const home = await cache.match('/', { ignoreVary: true })
  return home || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE)
  const hit = await cache.match(request, { ignoreVary: true })
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) cache.put(request, res.clone()).catch(() => {})
  return res
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return // Supabase etc. — handled by the app's own sync
  if (url.pathname.startsWith('/api/')) return

  if (url.pathname.startsWith('/_next/static/') || PRECACHE_FILES.includes(url.pathname)) {
    event.respondWith(cacheFirst(request))
    return
  }
  if (url.pathname.startsWith('/_next/')) return // dev/HMR and image endpoints

  if (request.mode === 'navigate' || request.headers.get('RSC') === '1') {
    event.respondWith(networkFirst(event))
  }
})
