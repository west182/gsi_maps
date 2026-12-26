// Service worker do GSI Maps: o app abre do cache (rápido e sem rede); cada publicação tem um cache novo (versão),
// dados por versão (?v=) e imagens de satélite guardadas para o campo. Clima, radar e rotas online precisam de rede.
const V = "e849bc2a22b8";
const APP = "gsimaps-app-" + V, DADOS = "gsimaps-dados", MAPA = "gsimaps-mapa";
const ARQS = ["./", "index.html", "fechado.html", "app.css", "js/nucleo.js", "js/mapa.js", "js/paineis.js", "js/grafo.js", "js/rotas.js", "js/navegacao.js", "js/extras.js", "js/faixa.js", "js/tour.js", "js/rede.js",
  "js/medidas.js", "js/ferramentas.js", "js/importar.js", "js/inicio.js", "manifest.webmanifest", "lib/maplibre-gl.js", "lib/maplibre-gl.css",
  "icones/logo.png", "icones/icone-192.png", "icones/favicon.png", "icones/apple-touch-icon.png"];
const MAX_TILES = 6000;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(ARQS.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("gsimaps-app-") && k !== APP).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function primeiroCache(nomeCache, req, chave) {
  const c = await caches.open(nomeCache);
  const achado = await c.match(chave || req, { ignoreSearch: !chave && nomeCache === APP });
  if (achado) return achado;
  const r = await fetch(req);
  if (r.ok) c.put(chave || req, r.clone());
  return r;
}
async function primeiroRede(nomeCache, req, chave) {
  const c = await caches.open(nomeCache);
  try {
    const r = await fetch(req);
    if (r.ok) c.put(chave || req, r.clone());
    return r;
  } catch (err) {
    const achado = await c.match(chave || req);
    if (achado) return achado;
    throw err;
  }
}
let contaTiles = 0;
async function aparar() {
  const c = await caches.open(MAPA);
  const ks = await c.keys();
  if (ks.length > MAX_TILES) await Promise.all(ks.slice(0, ks.length - MAX_TILES * 0.8).map((k) => c.delete(k)));
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.includes("/dados/")) {
      if (url.searchParams.has("v")) return e.respondWith(primeiroCache(DADOS, req));
      // versao.json / contas.json: sempre da rede; sem rede, a última cópia (chave sem o ?t=)
      return e.respondWith(primeiroRede(DADOS, req, url.origin + url.pathname));
    }
    if (url.pathname.endsWith("/sw.js")) return;
    // app: do cache desta versão; navegação sem cache cai no index.html guardado
    return e.respondWith(primeiroCache(APP, req).catch(() => caches.match("index.html", { ignoreSearch: true })));
  }
  if (url.hostname.endsWith("arcgisonline.com")) {
    e.respondWith(primeiroCache(MAPA, req));
    if (++contaTiles % 200 === 0) e.waitUntil(aparar());
  }
});
