// App instalável (PWA): guarda uma cópia do site para abrir rápido e funcionar sem internet.
//
// Regras (pensadas para NUNCA prender ninguém numa versão velha):
// - Páginas e arquivos do site: sempre da internet primeiro. A cópia guardada só é usada
//   sem internet, ou se a internet estiver lenta demais (mais de 6 s) e já houver cópia.
// - Supabase (produtos, pedidos, login), ViaCEP e WhatsApp: nunca passam por aqui.
// - A cada nova versão do site (o "v=" abaixo muda junto com o da página da loja), as cópias
//   antigas são apagadas.
const V = 'v=20261201-1507';
const CACHE = `pocket-${V}`;
// baixado ao instalar: só a loja (o painel é guardado quando você o abre)
const SHELL = ['./', `css/style.css?${V}`, `js/config.js?${V}`, `js/common.js?${V}`,
  `js/theme.js?${V}`, `js/app.js?${V}`, 'img/logo.webp', 'img/logo.png', 'manifest.webmanifest'];
const SLOW_MS = 6000;
const BASE = new URL('./', self.location).pathname;   // /Loljinha/

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pocket-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  if (req.mode === 'navigate') {
    // só as duas páginas do site são guardadas (a loja e o painel)
    const rest = url.pathname.slice(BASE.length);
    // a loja e o painel (com ou sem ".html" no endereço: o Cloudflare tira o ".html")
    const key = ['', 'index', 'index.html'].includes(rest) ? './' : ['admin', 'admin.html'].includes(rest) ? 'admin' : null;
    if (key) e.respondWith(fromNetwork(e, req, key));
    return;
  }
  if (/\.(css|js|png|svg|webp|jpg|webmanifest)$/.test(url.pathname)) e.respondWith(fromNetwork(e, req, req));
});

/** Internet primeiro; cópia guardada se cair a conexão (ou se demorar demais e já houver cópia). */
async function fromNetwork(event, req, key) {
  const cache = await caches.open(CACHE);
  let saving = null;
  const network = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') saving = cache.put(key, res.clone()).catch(() => {});
    return res;
  });
  // mantém o service worker vivo até a cópia nova ser gravada (mesmo se a resposta já saiu da cópia antiga)
  event.waitUntil(network.then(() => saving, () => {}));
  const saved = cache.match(key);
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS)).then(() => saved);
  try {
    const res = await Promise.race([network, slow]);
    if (res) { network.catch(() => {}); return res; }
    return await network;                       // demorou mas não havia cópia: espera a internet
  } catch (err) {
    const copy = await saved;
    if (copy) return copy;                      // sem internet: usa a cópia
    throw err;
  }
}
