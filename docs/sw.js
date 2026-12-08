// Service worker do app instalado. Sempre busca a versão nova na rede primeiro
// (o jogo precisa de internet de qualquer jeito); o cache só serve para abrir
// a tela quando a rede falha.
const CACHE = 'jv-v1';
// fica na raiz do site, então vale para o menu e para todos os jogos
const BASE = ['./', 'index.html', 'menu.css', 'menu.js', 'config.js', 'manifest.webmanifest', 'icones/icone-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // PeerJS, fontes etc. vão direto
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(req, copia)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});

// avisos no celular (Lua ao Vivo e outros jogos que quiserem)
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const base = self.registration.scope;
  e.waitUntil(self.registration.showNotification(d.title || 'Jogos ao Vivo', {
    body: d.body || '', tag: d.tag, renotify: !!d.tag, icon: base + 'lua/icones/icone-192.png', badge: base + 'icones/icone-96.png',
    data: { url: new URL(d.url || './', base).href },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data && e.notification.data.url || self.registration.scope;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    for (const c of cs) if (c.url.split('?')[0] === url.split('?')[0] && 'focus' in c) return c.focus();
    return self.clients.openWindow(url);
  }));
});
