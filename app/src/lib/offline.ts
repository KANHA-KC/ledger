// Installs the service worker (public/sw.js) so the app opens and works with weak or no internet.
// Data is already kept on the phone in IndexedDB; this keeps the app's own files there too.

export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

  // In `next dev` files are not hashed and change on every save — caching them would serve stale code.
  if (process.env.NODE_ENV !== 'production') {
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {})
    return
  }

  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      // Hand over the scripts/styles this first visit already downloaded, so they are not fetched twice.
      const urls = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((u) => u.includes('/_next/static/'))
      ;(reg.active ?? navigator.serviceWorker.controller)?.postMessage({ type: 'CACHE_URLS', urls })
    } catch (err) {
      console.warn('[Offline] service worker registration failed:', err)
    }
  }

  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}
