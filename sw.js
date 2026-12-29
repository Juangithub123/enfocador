const V = 'enfocador-1';
const BASE = ['./', 'index.html', 'estilo.css', 'js/app.js', 'js/motor.js', 'js/alinear.js', 'js/png16.js', 'manifest.webmanifest', 'iconos/icono.svg', 'iconos/icono-192.png',
  'fonts/barlow-semi-condensed-latin-500-normal.woff2', 'fonts/barlow-semi-condensed-latin-600-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(BASE))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('enfocador-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/compartir')) {
    e.respondWith((async () => {
      const fs = (await e.request.formData()).getAll('fotos'); await caches.delete('compartidas'); const c = await caches.open('compartidas');
      for (let i = 0; i < fs.length; i++) await c.put('foto-' + i, new Response(fs[i], { headers: { 'content-type': fs[i].type, 'x-nombre': encodeURIComponent(fs[i].name) } }));
      return Response.redirect('./?compartidas=1', 303);
    })()); return;
  }
  if (e.request.method !== 'GET') return;
  // primero la red (para que siempre llegue la última versión), si no hay conexión usa lo guardado
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
