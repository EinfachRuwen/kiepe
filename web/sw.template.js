/* Kiepe Service Worker: App-Shell offline, Listen-Antworten network-first, Push-Nachrichten. */
const VERSION = '__VERSION__';
const SHELL = __ASSETS__;
const CACHE = `kiepe-${VERSION}`;
const API_CACHE = 'kiepe-api';

self.addEventListener('install', (e) => {
  // Jedes Asset einzeln: Ein einziger Ladefehler (z. B. kurz offline) darf das ganze Update
  // nicht scheitern lassen, sonst bleibt die App auf dem alten Stand hängen.
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((p) => fetch(p, { cache: 'no-cache' }).then((res) => {
    const html = (res.headers.get('content-type') || '').includes('text/html');
    if (res.ok && (!html || p.endsWith('.html'))) return c.put(p, res);
  })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('kiepe-') && k !== CACHE && k !== API_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // Teilen-Ziel (Android): Datei (Bon-PDF/-Foto) → Bon-Ablage, Text/Link → wie bisher
  if (req.method === 'POST' && url.origin === location.origin && url.pathname === '/share') {
    e.respondWith((async () => {
      const form = await req.formData();
      const file = form.get('file');
      if (file && typeof file !== 'string' && file.size) {
        const c = await caches.open('share-bon');
        await c.put('/__shared-bon', new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-name': encodeURIComponent(file.name || 'bon') } }));
        return Response.redirect('/bons?shared=1', 303);
      }
      const q = new URLSearchParams();
      for (const k of ['title', 'text', 'url']) { const v = form.get(k); if (typeof v === 'string' && v) q.set(k, v); }
      return Response.redirect(`/share?${q}`, 303);
    })());
    return;
  }
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname === '/mcp' || url.pathname.endsWith('/live')) return;
  if (url.pathname.startsWith('/api/')) {
    // Nur lesende Listen-/Katalogdaten für offline zwischenspeichern
    if (!/^\/api\/(lists|me|instance|catalog|learned|recipe|cards|stores|mealplan(?!\/calendar))/.test(url.pathname) || url.pathname === '/api/recipes/image-proxy') return;
    e.respondWith(
      fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(API_CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => caches.match(req).then((r) => r || new Response(JSON.stringify({ error: 'offline', message: 'Offline' }), { status: 503, headers: { 'content-type': 'application/json' } }))),
    );
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/index.html')));
    return;
  }
  // Dateien: aus dem Zwischenspeicher, sonst vom Netz. Fehlt eine Datei auf dem Server (z. B. altes Skript nach einem
  // Update), liefert Cloudflare die Startseite (HTML) aus – die darf nie als Skript gespeichert werden, sonst bleibt die
  // App weiß, egal wie oft man neu lädt. Dann ehrlich 404, damit die App neu laden kann.
  const isHtml = (r) => (r.headers.get('content-type') || '').includes('text/html');
  const isFile = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/i/');
  e.respondWith(caches.match(req).then((r) => {
    if (r && !(isFile && isHtml(r))) return r;
    return fetch(req).then((res) => {
      if (isFile && isHtml(res)) return new Response('', { status: 404, statusText: 'Not Found' });
      if (res.ok && isFile) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    });
  }));
});

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(data.title || 'Kiepe', {
    body: data.body || '', icon: '/app-icons/icon-192.png', badge: '/app-icons/icon-96.png', tag: data.tag, renotify: !!data.tag, data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate(target); return c.focus(); } }
    return self.clients.openWindow(target);
  }));
});
