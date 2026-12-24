/* ============================================================
   CICLO · Service Worker
   ⚠️ V tem de ser IGUAL ao APP_VERSION do index.html
   ============================================================ */
const V = 'ciclo-2026.12.24_1';

/* Críticos: se algum falhar, o SW ativa na mesma (não bloqueia o arranque) */
const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'libs/dexie.min.js',
  'libs/chart.umd.js'
];

/* Opcionais: nomes/extensões podem variar — um 404 aqui NÃO pode partir o install */
const OPTIONAL = [
  'icons/icon.svg',
  'icons/icon-96.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.ico',
  'icons/favicon-32.png'
];

const OFFLINE_HTML =
  '<!doctype html><html lang="pt-PT"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
  '<title>Ciclo · offline</title><style>' +
  'html,body{margin:0;height:100%;font-family:-apple-system,BlinkMacSystemFont,system-ui,sans-serif;' +
  'background:radial-gradient(120% 90% at 80% -10%,#1d4ed8,#123061 45%,#0b1f3f);color:#fff;' +
  'display:flex;align-items:center;justify-content:center;text-align:center;padding:24px}' +
  'div{max-width:340px}h1{font-size:22px;margin:0 0 8px}p{color:#9fb3d9;font-size:14px;line-height:1.5;margin:0 0 18px}' +
  'button{background:#fbbf24;color:#422006;border:0;border-radius:12px;padding:13px 20px;font-weight:800;font-size:15px;cursor:pointer}' +
  '</style></head><body><div><h1>Sem ligação</h1>' +
  '<p>Não foi possível carregar o Ciclo e não há cópia guardada neste dispositivo. ' +
  'Os teus dados locais não foram afetados.</p>' +
  '<button onclick="location.reload()">Tentar novamente</button></div></body></html>';

/* ---------- INSTALL: tolerante a falhas individuais ---------- */
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(V);
    const add = url =>
      cache.add(new Request(url, { cache: 'reload' })).catch(() => {});
    await Promise.all(CORE.map(add));
    await Promise.all(OPTIONAL.map(add));
    await self.skipWaiting();
  })());
});

/* ---------- ACTIVATE: limpa caches antigas (NUNCA toca no IndexedDB) ---------- */
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== V).map(k => caches.delete(k)));
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    clients.forEach(c => c.postMessage({ type: 'SW_UPDATED', version: V }));
  })());
});

/* ---------- MENSAGENS ---------- */
self.addEventListener('message', e => {
  const data = e.data || {};
  if (data === 'SKIP_WAITING' || data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  /* Limpa APENAS Cache Storage (ficheiros). Os dados (IndexedDB) ficam intactos. */
  if (data.type === 'CLEAR_CACHES') {
    e.waitUntil((async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
      const cache = await caches.open(V);
      const add = url => cache.add(new Request(url, { cache: 'reload' })).catch(() => {});
      await Promise.all(CORE.map(add));
      await Promise.all(OPTIONAL.map(add));
      if (e.ports && e.ports[0]) e.ports[0].postMessage({ ok: true, version: V });
    })());
  }
});

/* ---------- FETCH ---------- */
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;

  let u;
  try { u = new URL(r.url); } catch (_) { return; }
  if (u.origin !== location.origin) return;
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return;

  const isHtml =
    r.mode === 'navigate' ||
    u.pathname.endsWith('.html') ||
    u.pathname.endsWith('/');

/* HTML → rede primeiro (atualizações chegam sempre), cache como recurso */
  if (isHtml) {
    e.respondWith((async () => {
      try {
        const res = await fetch(r, { cache: 'no-cache' });
        if (res && res.ok) {
          const cleanRes = res.redirected
            ? new Response(await res.clone().text(), {
                status: res.status,
                statusText: res.statusText,
                headers: { 'Content-Type': 'text/html; charset=utf-8' }
              })
            : res;
          const clone = cleanRes.clone();
          caches.open(V).then(c => {
            c.put('index.html', clone.clone()).catch(() => {});
            c.put('./', clone).catch(() => {});
          }).catch(() => {});
          return cleanRes;
        }
        return res;
      } catch (_) {
        const cache = await caches.open(V);
        const hit =
          (await cache.match(r)) ||
          (await cache.match('index.html')) ||
          (await cache.match('./'));
        return hit || new Response(OFFLINE_HTML, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
      }
    })());
    return;
  }

  /* Restantes → cache primeiro (rápido), rede como recurso */
  e.respondWith((async () => {
    const hit = await caches.match(r);
    if (hit) return hit;
    try {
      const res = await fetch(r);
      if (res && res.ok && res.type === 'basic') {
        const clone = res.clone();
        caches.open(V).then(c => c.put(r, clone)).catch(() => {});
      }
      return res;
    } catch (_) {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});