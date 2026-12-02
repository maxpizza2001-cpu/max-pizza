// Max Pizza · service worker: recibe los avisos aunque la app esté cerrada o el celular bloqueado.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { titulo: e.data ? e.data.text() : 'Max Pizza' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'Max Pizza', {
    body: d.cuerpo || '',
    icon: '/icono-192.png',
    badge: '/icono-192.png',
    tag: d.id || undefined,
    renotify: true,
    requireInteraction: true,                 // se queda en pantalla hasta que lo toquen
    vibrate: [400, 150, 400, 150, 400, 150, 800],
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil((async () => {
    // Abre directo lo que dice el aviso (el pedido, la tarea, el stock)
    const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = abiertas.find((c) => new URL(c.url).pathname !== '/pedir');
    if (app) { app.postMessage({ abrir: new URL(url, self.location.origin).searchParams.get('abrir') }); return app.focus(); }
    return self.clients.openWindow(url);
  })());
});

// ───────── Abrir la app sin internet ─────────
// Las páginas se piden primero a internet (siempre la versión nueva) y, si no hay señal, se usa la última guardada.
// Los archivos de /assets/ tienen nombre único por versión: se guardan y se sirven del celular.
const CACHE = 'maxpizza-app-v1';
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // la base de datos y otros sitios no se tocan
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => {
      const copia = r.clone(); caches.open(CACHE).then((c) => c.put(url.pathname === '/pedir' ? '/pedir' : '/', copia));
      return r;
    }).catch(() => caches.match(url.pathname === '/pedir' ? '/pedir' : '/').then((r) => r || caches.match('/'))));
    return;
  }
  if (url.pathname.startsWith('/assets/') || /\.(png|svg|ico|webp|woff2?)$/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
      return res;
    })));
  }
});
