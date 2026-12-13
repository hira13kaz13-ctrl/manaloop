/* ManaLoop Service Worker
   ・アプリ本体を事前にキャッシュ → 2回目以降はオフラインでも起動
   ・同一オリジンは「ネットワーク優先（3秒で諦めてキャッシュ）」→ 更新はすぐ反映、電波が弱くても遅くならない
   ・外部（AIのAPIなど）には一切介入しない */
const VERSION = 'v11';
const CACHE = `manaloop-${VERSION}`;
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'js/util.js', 'js/quality.js', 'js/figure.js', 'js/ai.js', 'js/gen.js', 'js/demo.js', 'js/pwa.js', 'js/app.js',
  'js/vendor/mammoth.browser.min.js',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('manaloop-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    try {
      const net = fetch(req);
      net.catch(() => {});
      const res = await (cached ? Promise.race([net, timeout(3000)]) : net);
      if (res && res.status === 200) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      if (cached) return cached;
      if (req.mode === 'navigate') return (await cache.match('index.html')) || (await cache.match('./')) || Response.error();
      return Response.error();
    }
  })());
});
