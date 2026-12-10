/*
 * Service worker of the installed mini-app (scope /m/). Deliberately small, so a new version on the server is
 * seen at once:
 * - pages always come from the network; with no connection, a "no connection" page is shown instead;
 * - only /assets/ files are cached (their names change with every build, so a cached copy is never stale);
 * - the API, Keycloak sign-in and anything on another site are never touched.
 * Change VERSION to drop every cached file.
 */
const VERSION = 'how-m-v1';
const ASSET_CACHE = `${VERSION}-assets`;
const MAX_ASSETS = 150;

const OFFLINE_PAGE = `<!doctype html><html lang="ms"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>House of Wealth</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#022c22;color:#fff;font-family:system-ui,sans-serif;padding:24px;box-sizing:border-box}
div{max-width:320px;text-align:center}h1{font-size:18px;margin:0 0 8px}p{font-size:13px;opacity:.75;margin:0 0 4px}button{margin-top:16px;width:100%;padding:12px;border:0;border-radius:12px;background:#10b981;color:#022c22;font-weight:800;font-size:14px}</style></head>
<body><div><h1>Tiada sambungan internet</h1><p>House of Wealth memerlukan internet untuk memaparkan data terkini.</p><p>No internet connection.</p>
<button onclick="location.reload()">Cuba lagi / Try again</button></div></body></html>`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('how-m-') && name !== ASSET_CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

async function cachedAsset(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const keys = await cache.keys();
    for (const key of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(key);
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => new Response(OFFLINE_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    return;
  }
  if (url.pathname.startsWith('/assets/')) event.respondWith(cachedAsset(request));
});
