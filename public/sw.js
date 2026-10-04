const CACHE_PREFIX = 'menu-diario-shell-'
const CACHE_NAME = `${CACHE_PREFIX}v3-__BUILD_VERSION__`
const APP_SCOPE = self.registration.scope
const INDEX_URL = new URL('./index.html', APP_SCOPE).toString()
// Vite fills this list with the JS and CSS from the same build as index.html.
const BUILD_ASSETS = /* __BUILD_ASSETS__ */ []
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/menu-diario-32.png',
  './icons/menu-diario-96.png',
  './icons/menu-diario-144.png',
  './icons/menu-diario-180.png',
  './icons/menu-diario-192.png',
  './icons/menu-diario-512.png',
  ...BUILD_ASSETS,
].map((path) => new URL(path, APP_SCOPE).toString())

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME)
      await cache.addAll(APP_SHELL)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  // API requests and writes are handled by the app, never replayed by this worker.
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME)
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 8000)
        try {
          const response = await fetch(request, { signal: controller.signal })
          if (!response.ok || !response.headers.get('Content-Type')?.includes('text/html'))
            throw new Error('App unavailable')
          await cache.put(INDEX_URL, response.clone())
          return response
        } catch {
          return (await cache.match(INDEX_URL)) || Response.error()
        } finally {
          clearTimeout(timeout)
        }
      })(),
    )
    return
  }

  if (['script', 'style', 'image', 'font'].includes(request.destination)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME)
        const cached = await cache.match(request)
        if (cached) return cached
        const response = await fetch(request)
        if (response.ok) await cache.put(request, response.clone())
        return response
      })(),
    )
  }
})
