// Finanças — service worker: guarda a app para funcionar sem internet.
// Ao publicar uma versão nova, muda VERSION. A app mostra "Nova versão disponível"
// e só troca quando tocares em "Atualizar".
const VERSION = 'gf-v3.3.0';
// Ficheiros da leitura de fotos (~5 MB): guardados à parte, só depois da 1.ª utilização,
// e mantidos entre versões para não voltar a descarregar.
const OCR = 'gf-ocr-5.1.1';
const FILES = [
  './', 'index.html', 'css/app.css', 'js/store.js', 'js/ocr.js', 'js/app.js', 'manifest.webmanifest',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== OCR).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Tudo vem da cache desta versão (abre instantâneo e sem internet).
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (new URL(req.url).pathname.includes('/ocr/')) {
    e.respondWith(caches.open(OCR).then(c => c.match(req).then(hit => hit || fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; }))));
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('index.html').then(r => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req)));
});
