/**
 * Offline shell for HeavyOps.
 *
 * Pages always come from the network first, so a new deployment is picked up on the next load and nobody is stuck
 * on an old build. The cached copy is used only when the network fails. Files under assets/ have a content hash in
 * their name and never change, so those are safe to serve from cache.
 */
const CACHE = 'heavyops-shell-v1'
const SCOPE = new URL(self.registration.scope)

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => fetch(SCOPE.href, { cache: 'no-cache' }).then((page) => keepPage(cache, page)))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('heavyops-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

/** Store the page, fetch the assets it names, and drop assets that only older builds used. */
async function keepPage(cache, response) {
  if (!response.ok) return
  const html = await response.clone().text()
  await cache.put(SCOPE.href, response.clone())
  const wanted = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((match) => new URL(match[1], SCOPE).href)
  if (!wanted.length) return
  await Promise.all(
    wanted.map(async (url) => {
      if (await cache.match(url)) return
      const asset = await fetch(url)
      if (asset.ok) await cache.put(url, asset)
    }),
  )
  for (const request of await cache.keys()) {
    if (request.url.startsWith(new URL('./assets/', SCOPE).href) && !wanted.includes(request.url)) await cache.delete(request)
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE)
        try {
          const response = await fetch(request, { cache: 'no-cache' })
          event.waitUntil(keepPage(cache, response.clone()).catch(() => undefined))
          return response
        } catch {
          return (await cache.match(SCOPE.href)) ?? Response.error()
        }
      })(),
    )
    return
  }

  if (url.pathname.startsWith(new URL('./assets/', SCOPE).pathname)) {
    event.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(request)) ?? fetch(request)))
  }
})
