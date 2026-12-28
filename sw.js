const SCOPE = self.registration.scope;
const CACHE_PREFIX = `fabric-calc:${SCOPE}:`;
const CACHE_NAME = CACHE_PREFIX + 'v14';
const HOME = new URL('index.html', SCOPE).href;
const SCRIPT = new URL('app.js', SCOPE).href;
const EXTRAS = ['manifest.json', 'icon-192.png', 'icon-512.png']
  .map(file => new URL(file, SCOPE).href);

async function cacheCalculator() {
  const cache = await caches.open(CACHE_NAME);
  // addAll commits the page and script together, or leaves the old pair intact.
  await cache.addAll([HOME, SCRIPT].map(url => new Request(url, { cache: 'reload' })));
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheCalculator().then(() => self.skipWaiting()));
});

self.addEventListener('message', (event) => {
  if (event.data !== 'refresh-calculator' || !event.ports[0]) return;
  const reply = event.ports[0];
  event.waitUntil(cacheCalculator().then(
    () => reply.postMessage(true),
    () => reply.postMessage(false)
  ));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(EXTRAS.map(url => cache.add(new Request(url, { cache: 'reload' }))));
  })());
});

async function serveAsset(request, key) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(key);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok) await cache.put(key, response.clone()).catch(() => {});
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  // The home-screen shortcut and direct index links share one offline page.
  const key = url.href === SCOPE ? HOME : url.href;
  if (key === HOME || key === SCRIPT || EXTRAS.includes(key)) {
    event.respondWith(serveAsset(request, key));
  }
  // status.json and all other resources stay network-only.
});
