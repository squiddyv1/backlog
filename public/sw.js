// Opens the app from this device at once, also without a connection. Answers with someone's games are never stored here.
const SHELL = 'shell'
const PICTURES = 'pictures'
const MOST_PICTURES = 400
const home = self.registration.scope

/** Fetches the newest page and everything it names, and only then swaps it in for the next visit. */
async function update() {
  const response = await fetch(home, { cache: 'no-cache' })
  if (!response.ok) return
  const shell = await caches.open(SHELL)
  const html = await response.clone().text()
  const old = await shell.match(home)
  if (old && (await old.text()) === html) return
  const assets = [...html.matchAll(/(?:src|href)="([^"]*assets\/[^"]+)"/g)].map((match) => new URL(match[1], home).href)
  await shell.addAll(assets)
  await shell.put(home, response)
  for (const { url } of await shell.keys()) {
    if (url !== home && !assets.includes(url)) await shell.delete(url)
  }
}

async function open(event) {
  const known = await caches.match(home, { cacheName: SHELL })
  const newest = update()
  event.waitUntil(newest.catch(() => {}))
  return known ?? fetch(event.request)
}

async function keep(event, name) {
  const known = await caches.match(event.request, { cacheName: name })
  if (known) return known
  const response = await fetch(event.request)
  if (response.ok) event.waitUntil(store(name, event.request, response.clone()))
  return response
}

async function store(name, request, response) {
  const cache = await caches.open(name)
  await cache.put(request, response)
  if (name !== PICTURES) return
  const pictures = await cache.keys()
  for (const old of pictures.slice(0, Math.max(0, pictures.length - MOST_PICTURES))) await cache.delete(old)
}

self.addEventListener('install', (event) => event.waitUntil(update().then(() => self.skipWaiting())))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (event) => {
  const { method, mode, url } = event.request
  if (method !== 'GET' || !url.startsWith(home)) return
  const path = url.slice(home.length)
  if (mode === 'navigate' && /^([?#]|$)/.test(path)) event.respondWith(open(event))
  else if (path.startsWith('assets/')) event.respondWith(keep(event, SHELL))
  else if (path.startsWith('api/picture?')) event.respondWith(keep(event, PICTURES))
})
