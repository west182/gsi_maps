// GSI Maps — mapa: base Esri (como o Earth), talhões pintados pelo tema (feature-state), filtro, seleção por toque
// (ponto-no-polígono próprio, também usado pelo GPS), localização com rumo e camadas auxiliares das ferramentas.
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el, pref = G.pref;
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const CENTRO = [-49.25, -21.35];
const VAZIO = { type: "FeatureCollection", features: [] };
G.mapa = null; G.feicoes = []; G.porLayer = new Map(); G.temaAtual = null; G.modoClique = null;
let mapaPronto = false;

// satélite: onde a Esri não tem imagem no zoom pedido, ela devolve a placa "Map data not yet available" (sempre o mesmo
// JPEG de 2521 bytes); o Wayback (imagem por ano) devolve 404. Aí entra o pedaço ampliado do zoom de cima que tem
// imagem (até 6 níveis): a imagem "trava" no máximo disponível. Endereço: esrisat://<release Wayback ou 0>/z/y/x.
const PLACA_ESRI = 2521;
async function recortar(buf, n, qx, qy) {
  const img = await createImageBitmap(new Blob([buf])), s = 256 / n;
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
  g.drawImage(img, qx * s, qy * s, s, s, 0, 0, 256, 256); img.close?.();
  const blob = c.convertToBlob ? await c.convertToBlob({ type: "image/jpeg", quality: 0.9 }) : await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.9));
  return blob.arrayBuffer();
}
const WB = "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/";
let pngVazio = null;
async function vazio() {
  if (pngVazio) return pngVazio;
  const c = Object.assign(document.createElement("canvas"), { width: 1, height: 1 });
  return (pngVazio = await (await new Promise((ok) => c.toBlob(ok, "image/png"))).arrayBuffer());
}
maplibregl.addProtocol("esrisat", async (params, ctl) => {
  const v = params.url.replace("esrisat://", "").split("/").map(Number), [rel, z, y, x] = v.length === 4 ? v : [0, ...v];
  const baixar = async (zz, yy, xx) => {
    let r;
    try { r = await fetch(rel ? `${WB}${rel}/${zz}/${yy}/${xx}` : `${ESRI}World_Imagery/MapServer/tile/${zz}/${yy}/${xx}`, { signal: ctl?.signal }); }
    catch (e) { if (rel && e.name !== "AbortError") return null; throw e; }   // Wayback: o 404 vem sem CORS e o fetch falha
    if (r.status === 404 || r.status === 400) return null;
    if (!r.ok) throw new Error("satélite " + r.status);
    const b = await r.arrayBuffer(); return b.byteLength === PLACA_ESRI ? null : b;
  };
  const b = await baixar(z, y, x);
  if (b) return { data: b };
  for (let d = 1; d <= 6 && z - d >= 1; d++) {
    const pb = await baixar(z - d, y >> d, x >> d);
    if (pb) { const n = 1 << d; return { data: await recortar(pb, n, x % n, y % n) }; }
  }
  return { data: await vazio() };
});

G.criarMapa = () => {
  if (G.mapa) return;
  const m = G.mapa = new maplibregl.Map({
    container: "mapa", center: CENTRO, zoom: 10, maxZoom: 19.5, maxPitch: 70, attributionControl: false,
    pitchWithRotate: false, touchPitch: false, fadeDuration: 0, clickTolerance: 9,
    style: {
      version: 8,
      sources: {
        sat: { type: "raster", tiles: tilesSat(), tileSize: 256, maxzoom: 19, attribution: "Esri, Maxar, Earthstar Geographics" },
        ref: { type: "raster", tiles: [ESRI + "Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 19 },
        transp: { type: "raster", tiles: [ESRI + "Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}"], tileSize: 256, maxzoom: 15 },   // do 16 em diante a Esri some com as estradas rurais: amplia o 15
      },
      layers: [
        { id: "fundo", type: "background", paint: { "background-color": corFundo() } },
        { id: "sat", type: "raster", source: "sat", paint: { "raster-opacity": opac("sat") / 100 }, layout: { visibility: pref.sat && !pref.eco ? "visible" : "none" } },
        { id: "transp", type: "raster", source: "transp", minzoom: 9, paint: { "raster-opacity": opac("transp") / 100 }, layout: { visibility: estVisivel() } },
        // nomes de cidades só até aparecerem os códigos das fazendas (como os rótulos do Earth, um nível por vez)
        { id: "ref", type: "raster", source: "ref", minzoom: 9, paint: { "raster-opacity": opac("ref") / 100 }, layout: { visibility: refVisivel() } },   // de muito longe não aparece (não suja)
      ],
    },
  });
  m.on("load", () => { mapaPronto = true; });
  m.on("click", (e) => { if (G.modoClique) G.modoClique(e.lngLat); else if (!G.toqueAlerta?.(e) && !G.toquePonto?.(e) && !G.toqueImportado?.(e)) selecionar(e.lngLat); });
  m.on("rotate", () => { $("#agulha").style.transform = `rotate(${-m.getBearing()}deg)`; });
  m.on("dragstart", () => G.pararSeguir());
  m.on("moveend", atualizarRotulos);
  toqueLongo(m);
};
G.mapaCarregado = () => mapaPronto ? Promise.resolve() : new Promise((r) => G.mapa.once("load", r));
function refVisivel() { return pref.ref && !pref.eco ? "visible" : "none"; }
function estVisivel() { return pref.transp && !pref.eco ? "visible" : "none"; }
G.refVisivel = refVisivel; G.estVisivel = estVisivel;
if (!("transp" in pref)) pref.transp = !!pref.ref;   // antes era uma chave só (estradas e cidades online)
// navegando: fundo cinza do tema (claro/escuro) e sem satélite, que ficaria baixando imagem o tempo todo
function corFundo() { return G.navegando ? (G.escuro() ? "#33373e" : "#c9cdd2") : pref.fundo === "escuro" ? "#1b1f24" : "#eef0ea"; }
const fundoClaro = () => (G.navegando ? !G.escuro() : pref.fundo !== "escuro");
// talhões compactos (publicar.py: geo_compacto): anéis em inteiros 1e-5° com delta -> GeoJSON
G.talhoesDe = (c) => {
  const anel = (v) => { const o = []; let x = 0, y = 0; for (let i = 0; i < v.length; i += 2) { x += v[i]; y += v[i + 1]; o.push([x / 1e5, y / 1e5]); } return o; };
  return { type: "FeatureCollection", features: c.L.map((L, i) => {
    const ps = c.g[i].map((p) => p.map(anel));
    return { type: "Feature", properties: { LAYER: L }, geometry: ps.length === 1 ? { type: "Polygon", coordinates: ps[0] } : { type: "MultiPolygon", coordinates: ps } };
  }) };
};

const opacExpr = () => ["case", ["boolean", ["feature-state", "oc"], false], 0, (1 - pref.opac / 100) * (pref.eco ? 0.8 : 1)];   // econômico: menos brilho
G.adicionarTalhoes = (geo) => {
  const m = G.mapa;
  m.addSource("talhoes", { type: "geojson", data: geo, promoteId: "LAYER", tolerance: 0.3 });
  m.addLayer({ id: "talhoes-cor", type: "fill", source: "talhoes",
    paint: { "fill-color": ["to-color", ["coalesce", ["feature-state", "c"], "rgba(0,0,0,0)"]], "fill-opacity": opacExpr() } }, "transp");
  m.addLayer({ id: "talhoes-linha", type: "line", source: "talhoes",
    paint: { "line-color": "#ffffff", "line-opacity": linhaSafra(opac("contornos") / 100),
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.3, 15, 1.2] } }, "transp");
  for (const id of ["desenhos", "rota", "bloqueio", "rascunho", "sel", "precisao"]) m.addSource(id, { type: "geojson", data: VAZIO });
  // desenhos salvos (Desenhar) e medições: cor por feição
  for (const g of ["medicoes", "desenhos"]) {
    const eh = g === "medicoes" ? ["==", ["get", "t"], "medida"] : ["!=", ["get", "t"], "medida"], vis = { visibility: pref[g] !== false ? "visible" : "none" };
    m.addLayer({ id: g + "-area", type: "fill", source: "desenhos", filter: ["all", ["==", ["geometry-type"], "Polygon"], eh], layout: vis,
      paint: { "fill-color": ["coalesce", ["get", "cor"], "#eab308"], "fill-opacity": 0.22 } });
    m.addLayer({ id: g + "-linha", type: "line", source: "desenhos", filter: ["all", ["!=", ["geometry-type"], "Point"], eh], layout: vis,
      paint: { "line-color": ["coalesce", ["get", "cor"], "#eab308"], "line-width": 2.5 } });
    m.addLayer({ id: g + "-ponto", type: "circle", source: "desenhos", filter: ["all", ["==", ["geometry-type"], "Point"], eh], layout: vis,
      paint: { "circle-color": ["coalesce", ["get", "cor"], "#eab308"], "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
  }
  // rota: alternativas por baixo, a escolhida por cima (cores do Earth: verde melhor, âmbar, vermelho)
  m.addLayer({ id: "rota-borda", type: "line", source: "rota", layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#0b3d1d", "line-width": ["case", ["get", "sel"], 10, 7], "line-opacity": ["case", ["get", "sel"], 0.9, 0.5] } });
  m.addLayer({ id: "rota", type: "line", source: "rota", layout: { "line-join": "round", "line-cap": "round", "line-sort-key": ["case", ["get", "sel"], 2, 1] },
    paint: { "line-color": ["get", "cor"], "line-width": ["case", ["get", "sel"], 6.5, 4], "line-opacity": ["case", ["get", "sel"], 1, 0.75] } });
  // bloqueios da rota: círculos vermelhos (rotas.js)
  m.addLayer({ id: "bloqueio-area", type: "fill", source: "bloqueio", paint: { "fill-color": "#ef4444", "fill-opacity": 0.16 } });
  m.addLayer({ id: "bloqueio-borda", type: "line", source: "bloqueio", paint: { "line-color": "#dc2626", "line-width": 2, "line-dasharray": [3, 2] } });
  m.addLayer({ id: "rascunho-area", type: "fill", source: "rascunho", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#eab308", "fill-opacity": 0.2 } });
  m.addLayer({ id: "rascunho-linha", type: "line", source: "rascunho", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": "#eab308", "line-width": 3, "line-dasharray": [2, 1] } });
  m.addLayer({ id: "sel-area", type: "fill", source: "sel", filter: ["has", "m"], paint: { "fill-color": "#ffeb3b", "fill-opacity": 0.35 } });
  m.addLayer({ id: "sel-halo", type: "line", source: "sel", paint: { "line-color": "#000", "line-width": 6, "line-opacity": 0.35 } });
  m.addLayer({ id: "sel", type: "line", source: "sel", paint: { "line-color": "#ffeb3b", "line-width": 3 } });
  m.addLayer({ id: "precisao", type: "fill", source: "precisao", paint: { "fill-color": "#1a73e8", "fill-opacity": 0.13 } });
  G.camadasExtras?.(m);
  if (pref.eco) G.aplicarEconomia?.();
  G.aplicarTalhoes(); G.aplicarOpacidades(); G.aplicarOrdem(); G.ajustarFundo();
  const b = limites(G.feicoes.map((f) => f.bb));
  if (b) m.fitBounds(b, { padding: 40, duration: 0 });
};
G.contagem = {};   // feições em cada fonte auxiliar (botão Limpar sabe se há rota/rascunho)
G.dados = (id, fc) => { G.contagem[id] = fc ? (fc.features ? fc.features.length : 1) : 0; G.mapa.getSource(id)?.setData(fc || VAZIO); };
const CORES_CAMADA = { reforma: "#ff9800", quadras_100: "#00e5ff" };
G.CORES_CAMADA = CORES_CAMADA;
const CONTORNOS = ["quadras_100", "reforma"], layersContorno = {}, feicoesContorno = {};   // de baixo para cima: a Reforma fica por cima de todos
let permContornos = null;                                            // filtro ativo (Set de LAYER) ou null
G.adicionarContorno = (id, geo) => {
  if (G.mapa.getSource(id)) return;
  G.mapa.addSource(id, { type: "geojson", data: geo, promoteId: "LAYER", tolerance: 0.4 });
  layersContorno[id] = geo.features.map((f) => f.properties.LAYER);
  feicoesContorno[id] = geo.features.filter((f) => f.geometry).map((f) => ({ layer: f.properties.LAYER, geom: f.geometry, bb: bbox(f.geometry), cam: id }));
  // preenchimento com a cor do tema e a mesma opacidade dos talhões, por cima da safra (como o Earth)
  G.mapa.addLayer({ id: id + "-cor", type: "fill", source: id,
    paint: { "fill-color": ["to-color", ["coalesce", ["feature-state", "c"], "rgba(0,0,0,0)"]], "fill-opacity": opacExpr() } }, "transp");
  G.mapa.addLayer({ id, type: "line", source: id, layout: { visibility: pref[id] ? "visible" : "none" },
    paint: { "line-color": CORES_CAMADA[id], "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 15, 2.5], "line-dasharray": id === "reforma" ? [2, 1.2] : [1, 0] } }, "transp");
  pintarContorno(id); filtrarContorno(id);
  G.aplicarTalhoes(); aplicarOpac("contornos"); G.aplicarOrdem();
};
function pintarContorno(id) {   // tema Google Earth: Reforma e Quadras 100 inteiras na cor delas (t.camadas)
  const t = G.temaAtual; if (!t || !G.mapa.getSource(id)) return;
  for (const L of layersContorno[id]) {
    const k = t.layers[L];
    G.mapa.setFeatureState({ source: id, id: L }, { c: t.camadas?.[id] || (k == null ? null : t.cores[k]) });
  }
}
function filtrarContorno(id) {
  const perm = permContornos;
  if (G.mapa.getSource(id)) for (const L of layersContorno[id]) G.mapa.setFeatureState({ source: id, id: L }, { oc: perm ? !perm.has(L) : false });
}
G.layersContornos = () => Object.values(layersContorno).flat();
function limites(bbs) {
  if (!bbs.length) return null;
  let a = [180, 90, -180, -90];
  for (const b of bbs) a = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  return [[a[0], a[1]], [a[2], a[3]]];
}
G.limites = limites;

// ---------------------------------------------------------------- índice espacial e ponto-no-polígono
const CEL = 0.02;
let grade = new Map();
function bbox(geom) {
  const b = [180, 90, -180, -90];
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  for (const p of polys) for (const [x, y] of p[0]) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
  return b;
}
G.indexar = (geo) => {
  G.feicoes = []; G.porLayer = new Map(); grade = new Map();
  for (const f of geo.features) {
    if (!f.geometry) continue;
    const bb = bbox(f.geometry);
    if (bb[0] > bb[2]) continue;
    const ft = { layer: f.properties.LAYER, geom: f.geometry, bb };
    const i = G.feicoes.push(ft) - 1;
    G.porLayer.set(ft.layer, ft);
    for (let cx = Math.floor(bb[0] / CEL); cx <= Math.floor(bb[2] / CEL); cx++)
      for (let cy = Math.floor(bb[1] / CEL); cy <= Math.floor(bb[3] / CEL); cy++) {
        const k = cx + ":" + cy; (grade.get(k) || grade.set(k, []).get(k)).push(i);
      }
  }
};
function dentroAnel(x, y, anel) {
  let d = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i], [xj, yj] = anel[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}
G.dentroAnel = dentroAnel;
function dentro(x, y, geom) {
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  return polys.some((p) => dentroAnel(x, y, p[0]) && !p.slice(1).some((h) => dentroAnel(x, y, h)));
}
G.talhaoEm = (lng, lat, incluirOcultos) => {
  const cand = grade.get(Math.floor(lng / CEL) + ":" + Math.floor(lat / CEL)) || [];
  for (const i of cand) {
    const f = G.feicoes[i];
    if (!incluirOcultos && G.filtroPermitidos && !G.filtroPermitidos.has(f.layer)) continue;
    if (lng >= f.bb[0] && lng <= f.bb[2] && lat >= f.bb[1] && lat <= f.bb[3] && dentro(lng, lat, f.geom)) return f;
  }
  return null;
};
G.centro = (f) => [(f.bb[0] + f.bb[2]) / 2, (f.bb[1] + f.bb[3]) / 2];

// ---------------------------------------------------------------- temas e filtro no mapa
const cacheTemas = {};
G.lerTema = async (id) => cacheTemas[id] || (cacheTemas[id] = await G.arquivoTier("tema_" + id));
G.transparente = (c) => !c || /^#?[0-9a-f]{6}00$/i.test(c);
G.aplicarTema = async (id) => {
  try {
    const t = await G.lerTema(id);
    for (const f of G.feicoes) {
      const k = t.layers[f.layer];
      G.mapa.setFeatureState({ source: "talhoes", id: f.layer }, { c: k == null ? null : t.cores[k] });
    }
    G.temaAtual = t; pref.tema = id; G.salvarPref();
    CONTORNOS.forEach(pintarContorno);
    document.dispatchEvent(new Event("gsi-tema"));
  } catch (e) { G.aviso("Não consegui abrir o tema: " + e.message); }
};
G.definirOpacidade = (v) => { pref.opac = v; G.salvarPref(); aplicarOpac("talhoes"); };
G.filtroPermitidos = null;   // Set de LAYER ou null (sem filtro)
G.aplicarFiltroMapa = (perm, permCont = perm) => {   // permCont: o mesmo filtro, incluindo os LAYERs de Reforma e Quadras 100
  permContornos = permCont; CONTORNOS.forEach(filtrarContorno);
  const antes = G.filtroPermitidos;
  G.filtroPermitidos = perm;
  for (const f of G.feicoes) {
    const oc = perm ? !perm.has(f.layer) : false, era = antes ? !antes.has(f.layer) : false;
    if (oc !== era) G.mapa.setFeatureState({ source: "talhoes", id: f.layer }, { oc });
  }
};

// ---------------------------------------------------------------- seleção
G.selecionado = null;
function selecionar(lngLat) {
  const fs = talhoesEm(lngLat.lng, lngLat.lat);
  G.fecharAba?.();
  if (!fs.length) { if (G.painelAberto === "#p-talhao") G.fecharPainel(); return; }
  if (fs.length === 1) return G.mostrarTalhao(fs[0], false);
  const resumo = (f) => [`QD${+f.layer.slice(8, 11)} TA${+f.layer.slice(11, 14)}`, G.areas?.[f.layer] != null && G.num(G.areas[f.layer], 2) + " ha", G.atr && G.valor(f.layer, "Estágio")].filter(Boolean).join(" · ");
  G.escolher("Qual talhão deseja abrir?", "", fs.map((f) => [`${G.nomeCamada(f)}\n${resumo(f)}`, f]), "dlg-talhoes").then((f) => { if (f) G.mostrarTalhao(f, false); });
}
const NOME_CAMADA = { safra: "Safra", reforma: "Reforma", quadras_100: "Quadras 100" };
G.nomeCamada = (f) => NOME_CAMADA[f.cam || "safra"];
const corLigada = (id) => pref.talhoes !== false && pref["cor_" + id] !== false;   // preenchimento de safra, reforma ou quadras_100
const camadaVisivel = (id) => pref[id] !== false || corLigada(id);
// tudo o que está sob o toque, de cima para baixo no mapa. Camada escondida (sem contorno e sem cor) não entra na escolha.
function talhoesEm(x, y) {
  const saida = [];
  for (const id of [...CONTORNOS].reverse()) {
    if (!camadaVisivel(id)) continue;
    for (const f of feicoesContorno[id] || [])
      if (x >= f.bb[0] && x <= f.bb[2] && y >= f.bb[1] && y <= f.bb[3] && (!permContornos || permContornos.has(f.layer)) && dentro(x, y, f.geom)) saida.push(f);
  }
  const s = G.talhaoEm(x, y);
  if (s && (camadaVisivel("safra") || !saida.length)) saida.push(s);
  return saida;
}
G.talhoesDaCamada = (cam) => new Map(cam ? (feicoesContorno[cam] || []).map((f) => [f.layer, f]) : G.porLayer);
G.marcarSelecao = (f) => { G.selecionado = f; G.dados("sel", f ? { type: "Feature", geometry: f.geom, properties: {} } : null); };
document.addEventListener("gsi-fechou", (e) => { if (e.detail === "#p-talhao") G.marcarSelecao(null); });

// ---------------------------------------------------------------- rótulos (como o Earth: região -> fazenda -> talhão)
const Z_REGIAO = 11.5, Z_FAZENDA = 13, Z_TALHAO = 15, MAX_FAZ = 100, Z_CIDADE = [8, 24], Z_KM = 14;
const maxTal = () => (pref.eco ? 100 : 300);
const rotulos = new Map();
G.rotulosFaz = []; G.regioes = [];
function atualizarRotulos() {
  const quero = new Map();
  if (pref.rotulos && G.mapa && G.navegando) rotulosNavegacao(quero);
  if (pref.rotulos && G.mapa && !G.navegando) {
    const z = G.mapa.getZoom(), b = G.mapa.getBounds(), W = b.getWest(), E = b.getEast(), S = b.getSouth(), N = b.getNorth();
    const dentroTela = (x, y) => x >= W && x <= E && y >= S && y <= N;
    const zFaz = G.regioes.length ? Z_FAZENDA : Z_REGIAO;          // Visitante não tem regiões: códigos já a partir de 11,5
    if (G.regioes.length && z >= Z_REGIAO && z < Z_FAZENDA) {
      for (const r of G.regioes) if (r.bb[0] <= E && r.bb[2] >= W && r.bb[1] <= N && r.bb[3] >= S) quero.set("r:" + r.t, { c: "rot-reg", t: r.t, x: r.x, y: r.y });
    } else if (z >= zFaz && z < Z_TALHAO) {
      G.rotulosFaz.filter((f) => dentroTela(f.x, f.y)).sort((p, q) => (q.a || 0) - (p.a || 0)).slice(0, MAX_FAZ)
        .forEach((f) => quero.set("f:" + f.t, { c: "rotulo-faz", t: f.t, x: f.x, y: f.y }));
    } else if (z >= Z_TALHAO && pref.talhoes !== false) {
      // códigos da safra; com a safra escondida, os da Reforma e das Quadras 100 que estiverem à vista
      const lista = camadaVisivel("safra") ? G.feicoes : CONTORNOS.filter(camadaVisivel).flatMap((id) => (feicoesContorno[id] || []).filter((f) => !permContornos || permContornos.has(f.layer)));
      for (const f of lista) {
        if (f.bb[0] > E || f.bb[2] < W || f.bb[1] > N || f.bb[3] < S) continue;
        if (!f.cam && G.filtroPermitidos && !G.filtroPermitidos.has(f.layer)) continue;
        const L = String(f.layer), [x, y] = G.centro(f);
        quero.set("t:" + L, { c: "rot-tal", t: `QD${+L.slice(8, 11)} TA${+L.slice(11, 14)}`, x, y });
        if (quero.size >= maxTal()) break;
      }
    }
  }
  if (G.mapa) {   // cidades e KM também de perto e navegando (colisão com os demais rótulos)
    const z = G.mapa.getZoom(), b = G.mapa.getBounds(), W = b.getWest(), E = b.getEast(), S = b.getSouth(), N = b.getNorth();
    const extras = [];
    if (pref.cidades !== false && z >= Z_CIDADE[0] && z < Z_CIDADE[1]) for (const c of G.cidades) if (c.x >= W && c.x <= E && c.y >= S && c.y <= N) extras.push(["c:" + c.t, { c: "rot-cid", t: c.t, x: c.x, y: c.y }]);
    if (pref.km !== false && z >= Z_KM) for (const k of G.kms) if (k.x >= W && k.x <= E && k.y >= S && k.y <= N && extras.length < 120) extras.push(["k:" + k.n + ":" + k.x, { c: "rot-km", t: "KM " + k.n, x: k.x, y: k.y }]);
    if (extras.length) {   // colisão na tela: caixas aproximadas pelo tamanho do texto
      const caixas = [], cabe = (w) => {
        const p = G.mapa.project([w.x, w.y]), lw = w.t.length * (w.c === "rot-km" ? 6 : 7.5) + 14, lh = w.c === "rot-km" ? 16 : 20;
        const r = [p.x - lw / 2, p.y - lh / 2, p.x + lw / 2, p.y + lh / 2];
        if (caixas.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) return false;
        caixas.push(r); return true;
      };
      for (const w of quero.values()) if (w.c !== "rot-tal") cabe(w);
      for (const [k, w] of extras) if (cabe(w)) quero.set(k, w);
    }
  }
  for (const [k, m] of rotulos) if (!quero.has(k)) { m.remove(); rotulos.delete(k); }
  for (const [k, w] of quero) if (!rotulos.has(k)) rotulos.set(k, new maplibregl.Marker({ element: el("div", w.c, w.t) }).setLngLat([w.x, w.y]).addTo(G.mapa));
}
G.atualizarRotulos = atualizarRotulos;
// navegando: nome das fazendas à vista. De perto o centro da fazenda costuma ficar fora da tela, então o nome vai
// no talhão visível de cada fazenda mais perto de onde se olha; até 12 nomes, sem rótulo em cima de rótulo.
function rotulosNavegacao(quero) {
  const m = G.mapa, b = m.getBounds(), W = b.getWest(), E = b.getEast(), S = b.getSouth(), N = b.getNorth();
  const cv = m.getCanvas(), w = cv.clientWidth, h = cv.clientHeight, porFaz = new Map(), caixas = [];
  for (const f of G.feicoes) {
    if (f.bb[0] > E || f.bb[2] < W || f.bb[1] > N || f.bb[3] < S) continue;
    if (G.filtroPermitidos && !G.filtroPermitidos.has(f.layer)) continue;
    const c = G.centro(f), p = m.project(c); if (p.x < 30 || p.x > w - 30 || p.y < 60 || p.y > h - 40) continue;
    const id = String(+String(f.layer).slice(2, 8)), d = (p.x - w / 2) ** 2 + (p.y - h * 0.55) ** 2, o = porFaz.get(id);
    if (!o || d < o.d) porFaz.set(id, { d, c, p });
  }
  for (const [k, mk] of rotulos) if (k.startsWith("n:")) {   // o nome fica onde já estava enquanto aparecer (não fica pulando)
    const id = k.split(":")[1], ll = mk.getLngLat(), p = m.project(ll), o = porFaz.get(id);
    if (o && p.x >= 30 && p.x <= w - 30 && p.y >= 60 && p.y <= h - 40) porFaz.set(id, { d: o.d, c: [ll.lng, ll.lat], p });
  }
  const nomes = new Map((G.fazendas || []).map((f) => [String(f.id), f.nome]));
  for (const [id, { c, p }] of [...porFaz].sort((x, y) => x[1].d - y[1].d)) {
    const t = nomes.get(id) ? `${id} · ${nomes.get(id)}` : id, lw = t.length * 7.5 + 14, r = [p.x - lw / 2, p.y - 11, p.x + lw / 2, p.y + 11];
    if (caixas.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
    caixas.push(r); quero.set("n:" + id + ":" + c, { c: "rotulo-faz rot-nav", t, x: c[0], y: c[1] });
    if (caixas.length >= 12) break;
  }
}

// ---------------------------------------------------------------- camadas: liga/desliga, opacidade e ordem
// Painel Mapa (botão de cima da lateral): fundo, satélite (atual ou por ano, Esri Wayback), online e offline, cada uma
// com liga/desliga e barra de opacidade. Estradas e rótulos: online OU offline (ligar um desliga o par).
// Ordem no mapa (Camadas > Organizar): grupos em pref.ordem, de cima para baixo; o satélite fica sempre no fundo.
const PAR = { ref: "cidades", cidades: "ref", transp: "estradasOff", estradasOff: "transp" };
const NOME_PAR = { ref: "Rótulos online", cidades: "Rótulos offline", transp: "Estradas online", estradasOff: "Estradas offline" };
const DESLIGADAS = new Set(["sat", "ref", "transp"]);   // começam desligadas (o padrão é o tema offline)
const OPAC_PADRAO = { transp: 75 };
const CAMS = [
  { id: "sat", g: "on", nome: "Satélite online", ano: true },
  { id: "ref", g: "on", nome: "Rótulos online", sub: "cidades e lugares" },
  { id: "transp", g: "on", nome: "Estradas online" },
  { id: "cidades", g: "off", nome: "Rótulos offline", sub: "nomes das cidades" },
  { id: "estradasOff", g: "off", nome: "Estradas offline", falta: "ainda não publicadas" },
  { id: "talhoes", g: "off", nome: "Preenchimento", sub: "cores do tema", chave: true, chips: [["cor_safra", "Safra", "#66cc66"], ["cor_reforma", "Reforma", "#ff9800"], ["cor_quadras_100", "Quadras 100", "#00e5ff"]] },
  { id: "contornos", g: "off", nome: "Contornos", chips: [["safra", "Safra", "#ffffff"], ["reforma", "Reforma", "#ff9800"], ["quadras_100", "Quadras 100", "#00e5ff"]] },
  { id: "rotulos", g: "off", nome: "Códigos", sub: "regiões, fazendas e talhões" },
  { id: "malhadores", g: "off", nome: "Malhadores" },
  { id: "km", g: "off", nome: "Marcos de KM" },
  { id: "radares", g: "off", nome: "Radares", sub: "OpenStreetMap" },
];
const ligada = (id) => (DESLIGADAS.has(id) ? !!pref[id] : pref[id] !== false);
G.camadaLigada = ligada;
const opac = (id) => (id === "talhoes" ? 100 - (+pref.opac || 0) : pref.opa?.[id] ?? OPAC_PADRAO[id] ?? 100);
function linhaSafra(f) {   // contorno dos talhões: some de longe, oculto pelo filtro some de vez
  const c = (v) => ["case", ["boolean", ["feature-state", "oc"], false], 0, v * f];
  return ["interpolate", ["linear"], ["zoom"], 10, c(0.25), 14, c(0.7)];
}
function aplicarOpac(id) {
  const m = G.mapa; if (!m) return;
  const f = opac(id) / 100, pp = (l, k, v) => m.getLayer(l) && m.setPaintProperty(l, k, v);
  if (id === "sat" || id === "ref" || id === "transp") pp(id, "raster-opacity", f);
  else if (id === "talhoes") ["talhoes", ...CONTORNOS].forEach((l) => pp(l + "-cor", "fill-opacity", opacExpr()));
  else if (id === "contornos") { pp("talhoes-linha", "line-opacity", linhaSafra(f)); CONTORNOS.forEach((l) => pp(l, "line-opacity", ["case", ["boolean", ["feature-state", "oc"], false], 0, f])); }
  else if (id === "estradasOff") { pp("estradas-off", "line-opacity", f); pp("estradas-off-borda", "line-opacity", 0.6 * f); }
  else if (id === "malhadores") { pp("malhadores", "circle-opacity", f); pp("malhadores", "circle-stroke-opacity", f); }
  else if (id === "radares") pp("radares", "icon-opacity", f);
  else document.documentElement.style.setProperty("--op-" + id, String(f));   // rótulos em HTML: cidades, códigos, KM
}
G.aplicarOpacidades = () => CAMS.forEach((c) => aplicarOpac(c.id));
function definirOpac(id, v) {
  if (id === "talhoes") { G.definirOpacidade(100 - v); const o = $("#opacidade"); if (o) o.value = pref.opac; return; }
  pref.opa = { ...(pref.opa || {}), [id]: v }; G.salvarPref(); aplicarOpac(id);
}
function aplicarRef() { G.mapa.setLayoutProperty("ref", "visibility", refVisivel()); G.mapa.setLayoutProperty("transp", "visibility", estVisivel()); }
function aplicarVis(id) {
  const m = G.mapa, vis = ligada(id) ? "visible" : "none", lay = (l) => m.getLayer(l) && m.setLayoutProperty(l, "visibility", vis);
  if (id === "ref" || id === "transp") { aplicarRef(); atualizarRotulos(); }
  else if (id === "sat") G.ajustarFundo();
  else if (id === "estradasOff") { lay("estradas-off"); lay("estradas-off-borda"); }
  else if (id === "rotulos" || id === "cidades" || id === "km") atualizarRotulos();
  else if (id === "talhoes" || id === "safra" || id.startsWith("cor_") || CONTORNOS.includes(id)) { G.aplicarTalhoes(); atualizarRotulos(); }
  else if (id === "desenhos" || id === "medicoes") { ["-area", "-linha", "-ponto"].forEach((s) => lay(id + s)); G.rotulosMedidas?.(); }
  else lay(id);
}
G.ligarCamada = (id, on, quieto) => {
  pref[id] = !!on;
  const par = PAR[id];
  if (on && par && ligada(par)) {
    pref[par] = false; aplicarVis(par);
    if (!quieto) G.aviso(`${NOME_PAR[par]} desligados: online e offline não ficam ligados juntos.`, 3500);
  }
  if (on && id.startsWith("cor_")) pref.talhoes = true;   // ligar uma cor com o preenchimento geral desligado religa o geral
  G.salvarPref(); aplicarVis(id); sincronizarChaves();
};
G.aplicarTalhoes = () => {   // safra/reforma/quadras_100 = contornos; cor_<id> = preenchimento (talhoes = chave geral)
  const vis = (k, l) => G.mapa.getLayer(l) && G.mapa.setLayoutProperty(l, "visibility", pref[k] === false ? "none" : "visible");
  vis("safra", "talhoes-linha"); CONTORNOS.forEach((id) => vis(id, id));
  for (const id of ["safra", ...CONTORNOS]) {
    const l = id === "safra" ? "talhoes-cor" : id + "-cor";
    if (G.mapa.getLayer(l)) G.mapa.setLayoutProperty(l, "visibility", corLigada(id) ? "visible" : "none");
  }
};

// satélite por ano: última versão de cada ano do Esri World Imagery Wayback (lista oficial, guardada por 7 dias)
const WB_CFG = "https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json", ANO_MIN = 2016;
let anosWB = G.lerJSON?.(localStorage.getItem("gsimaps.wayback")) || null;
async function carregarAnos() {
  if (anosWB?.anos && anosWB.em > Date.now() - 7 * 864e5) return anosWB;
  try {
    const d = await (await fetch(WB_CFG)).json(), anos = {};
    for (const [k, v] of Object.entries(d)) {
      const mt = /(\d{4})-\d{2}-\d{2}/.exec(v.itemTitle || ""); if (!mt) continue;
      if (!anos[mt[1]] || anos[mt[1]].d < mt[0]) anos[mt[1]] = { d: mt[0], r: +k };
    }
    anosWB = { em: Date.now(), anos }; localStorage.setItem("gsimaps.wayback", JSON.stringify(anosWB));
  } catch { /* sem internet: fica só o atual */ }
  return anosWB;
}
const anoAtual = () => new Date().getFullYear();
const releaseAno = () => (pref.satAno && +pref.satAno < anoAtual() ? anosWB?.anos?.[pref.satAno]?.r || 0 : 0);
const tilesSat = () => [`esrisat://${releaseAno()}/{z}/{y}/{x}`];
function preencherAnos() {
  const s = $("#c-sat-ano"); if (!s) return;
  const ops = [["", `${anoAtual()} (atual)`]];
  for (let a = anoAtual() - 1; a >= ANO_MIN; a--) if (anosWB?.anos?.[a]) ops.push([String(a), String(a)]);
  s.replaceChildren(...ops.map(([v, t]) => { const o = el("option", null, t); o.value = v; return o; }));
  s.value = ops.some(([v]) => v === String(pref.satAno || "")) ? String(pref.satAno || "") : "";
}
function definirAno(v) {
  pref.satAno = v; G.salvarPref();
  G.mapa.getSource("sat")?.setTiles(tilesSat());
  if (!ligada("sat")) G.ligarCamada("sat", true);
  if (v) G.aviso(`Satélite de ${v}: imagem como estava no fim desse ano (Esri Wayback).`, 3500);
}

// ---------------------------------------------------------------- painel Mapa
let montado = false;
const onChave = (e) => G.ligarCamada(e.target.dataset.camada, e.target.checked);
function montarPainelMapa() {
  if (montado) return; montado = true;
  for (const c of CAMS) {
    const it = el("div", "cam-item"); it.dataset.id = c.id;
    const topo = el(c.chips && !c.chave ? "div" : "label", "alternar cam-topo"), nm = el("span", null, c.nome);
    if (c.sub) nm.append(" ", el("small", "suave", `(${c.sub})`));
    if (c.falta) nm.append(" ", el("small", "suave cam-falta", `(${c.falta})`));
    topo.append(nm);
    if (c.ano) { const s = el("select", "campo-txt sel-ano"); s.id = "c-sat-ano"; s.setAttribute("aria-label", "Ano da imagem de satélite"); s.onchange = () => definirAno(s.value); topo.append(s); }
    let fichas = null;
    if (c.chips) {
      const ch = fichas = el("div", "chips-cam");
      for (const [id, t, cor] of c.chips) {
        const l = el("label", "chip-cam"), i = el("input"), b = el("b", null, t);
        i.type = "checkbox"; i.dataset.camada = id; i.onchange = onChave; b.style.setProperty("--c", cor); l.append(i, b); ch.append(l);
      }
      if (!c.chave) topo.append(ch);
    }
    if (!c.chips || c.chave) { const i = el("input"); i.type = "checkbox"; i.dataset.camada = c.id; i.onchange = onChave; topo.append(i, el("i")); }
    const op = el("div", "cam-opac"), r = el("input"), v = el("b");
    r.type = "range"; r.min = 0; r.max = 100; r.step = 5; r.setAttribute("aria-label", "Opacidade: " + c.nome);
    r.oninput = () => { definirOpac(c.id, +r.value); v.textContent = r.value + "%"; };
    op.append(el("span", "suave", "Opacidade"), r, v);
    it.append(topo); if (c.chave) it.append(fichas); it.append(op);
    $(c.g === "on" ? "#cam-on" : "#cam-off").append(it);
  }
  preencherAnos();
}
// temas padrões: Online = satélite + estradas e rótulos online; Offline = fundo claro + estradas e rótulos offline
const TEMAS_MAPA = {
  online: { sat: true, ref: true, transp: true, cidades: false, estradasOff: false },
  offline: { sat: false, ref: false, transp: false, cidades: true, estradasOff: true },
};
const temaMapaAtual = () => Object.keys(TEMAS_MAPA).find((t) => Object.entries(TEMAS_MAPA[t]).every(([k, on]) => ligada(k) === on)) || null;
function aplicarTemaMapa(t) {
  Object.assign(pref, TEMAS_MAPA[t]);
  if (t === "offline" && !pref.eco) pref.fundo = "claro";   // no econômico o fundo fica escuro
  G.salvarPref();
  ["ref", "transp", "cidades", "estradasOff"].forEach(aplicarVis); G.ajustarFundo(); atualizarRotulos(); sincronizarChaves();
  if (t === "online" && pref.eco) G.aviso("Modo econômico ligado: satélite e camadas online voltam quando ele for desligado.", 4000);
  else if (t === "offline" && !G.mapa.getLayer("estradas-off")) G.aviso("Estradas offline ainda não publicadas: aparecem assim que forem.", 3500);
}
G.$$("[data-tema-mapa]").forEach((b) => (b.onclick = () => aplicarTemaMapa(b.dataset.temaMapa)));
const recolherOn = G.recolhivel($("#cg-on"), $("#cam-on")), recolherOff = G.recolhivel($("#cg-off"), $("#cg-off-corpo"));
function sincronizarChaves() {
  $("#c-fundo").value = pref.fundo === "escuro" ? "escuro" : "claro";
  const tm = temaMapaAtual(); G.$$("[data-tema-mapa]").forEach((b) => b.classList.toggle("sel", b.dataset.temaMapa === tm));
  const temEst = !!G.mapa?.getLayer("estradas-off");
  G.$$("[data-camada]").forEach((c) => {
    const id = c.dataset.camada;
    c.checked = ligada(id);
    if (id === "estradasOff") c.disabled = !temEst;
    c.closest("label").hidden = ((id.replace("cor_", "") in CORES_CAMADA) && !G.mapa.getLayer(id.replace("cor_", ""))) || !!G.semCamada?.has(id);
  });
  G.$$(".cam-item").forEach((it) => {
    const ins = [...it.querySelectorAll("[data-camada]")], vis = ins.filter((i) => !i.closest("label").hidden);
    it.hidden = !vis.length;
    if (it.dataset.id === "estradasOff") { it.classList.toggle("desligado", !temEst); it.querySelector(".cam-falta").hidden = temEst; }
    const on = vis.some((i) => i.checked && !i.disabled), op = it.querySelector(".cam-opac");
    op.hidden = !on;
    const r = op.querySelector("input"), o = opac(it.dataset.id); r.value = o; op.querySelector("b").textContent = Math.round(o) + "%";
  });
}
G.sincronizarChaves = () => sincronizarChaves();
$("#b-camadas").onclick = () => {
  if (G.painelAberto === "#p-camadas") return G.fecharPainel();
  montarPainelMapa(); recolherOn(); recolherOff(); sincronizarChaves(); G.abrirPainel("#p-camadas");   // grupos abrem recolhidos
  carregarAnos().then(() => { preencherAnos(); if (pref.satAno) G.mapa.getSource("sat")?.setTiles(tilesSat()); });
};
$("#c-fundo").onchange = (e) => { pref.fundo = e.target.value; G.salvarPref(); G.ajustarFundo(); };
G.$$("[data-camada]").forEach((c) => (c.onchange = onChave));   // chaves fixas (Configurações > Aparência)

// ---------------------------------------------------------------- ordem no mapa (Camadas > Organizar)
const ORDEM_PADRAO = ["desenhos", "medicoes", "importados", "offline", "online"];
const GRUPOS = {
  desenhos: ["Desenhos", "seus desenhos"], medicoes: ["Medições", "suas medições"], importados: ["Importados", "KMZ, KML, SHP, GeoJSON"],
  offline: ["Camadas offline", "talhões, contornos, estradas offline, malhadores, radares"], online: ["Camadas online", "estradas e rótulos online"],
};
const ordemAtual = () => { const o = (pref.ordem || []).filter((g) => g in GRUPOS); return [...o, ...ORDEM_PADRAO.filter((g) => !o.includes(g))]; };
function camadasGrupo(g) {
  const m = G.mapa, L = (ids) => ids.filter((i) => m.getLayer(i));
  if (g === "desenhos" || g === "medicoes") return L(["-area", "-linha", "-ponto"].map((s) => g + s));
  if (g === "importados") return G.camadasImportados?.() || [];
  if (g === "offline") return L(["talhoes-cor", "talhoes-linha", ...CONTORNOS.flatMap((c) => [c + "-cor", c]), "estradas-off-borda", "estradas-off", "malhadores", "radares"]);
  return L(["transp", "ref"]);
}
G.aplicarOrdem = () => {   // de baixo para cima, cada camada vai logo abaixo da rota (rota, seleção e GPS ficam por cima)
  const m = G.mapa; if (!m?.getLayer("rota-borda")) return;
  for (const g of ordemAtual().reverse()) for (const id of camadasGrupo(g)) m.moveLayer(id, "rota-borda");
};
G.montarOrdem = () => {
  const lista = $("#c-ordem"); lista.replaceChildren();
  for (const g of ordemAtual()) {
    const it = el("div", "ordem-item"); it.dataset.g = g;
    const tx = el("div"); tx.append(el("b", null, GRUPOS[g][0]), el("small", "suave", GRUPOS[g][1]));
    it.append(el("i", "ordem-alca", "≡"), tx); lista.append(it);
  }
  arrastavel(lista);
};
function salvarOrdem(lista) {
  pref.ordem = [...lista.children].map((x) => x.dataset.g); G.salvarPref(); G.aplicarOrdem();
}
function arrastavel(lista) {   // segurar ~0,3 s (ou pegar pela alça) e arrastar
  let item = null, timer = 0, y0 = 0, ativo = false;
  const soltar = () => {
    clearTimeout(timer);
    if (item && ativo) { item.classList.remove("arrastando"); item.style.transform = ""; salvarOrdem(lista); navigator.vibrate?.(15); }
    item = null; ativo = false;
  };
  lista.onpointerdown = (e) => {
    const it = e.target.closest(".ordem-item"); if (!it) return;
    item = it; y0 = e.clientY; ativo = false;
    const pegar = () => { ativo = true; item.classList.add("arrastando"); navigator.vibrate?.(20); try { lista.setPointerCapture(e.pointerId); } catch {} };
    if (e.target.closest(".ordem-alca")) pegar(); else timer = setTimeout(pegar, 300);
  };
  lista.onpointermove = (e) => {
    if (!item) return;
    if (!ativo) { if (Math.abs(e.clientY - y0) > 8) { clearTimeout(timer); item = null; } return; }
    e.preventDefault();
    const irmaos = [...lista.children].filter((x) => x !== item);
    const alvo = irmaos.find((x) => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (alvo) { if (alvo !== item.nextSibling) lista.insertBefore(item, alvo); } else if (item !== lista.lastChild) lista.append(item);
  };
  lista.onpointerup = soltar; lista.onpointercancel = soltar;
}
$("#c-ordem-padrao").onclick = () => { pref.ordem = null; G.salvarPref(); G.aplicarOrdem(); G.montarOrdem(); G.aviso("Ordem padrão: desenhos, medições, importados, offline e online."); };

// ---------------------------------------------------------------- botão Camadas do rodapé: importações e organizar
let abaCtrl = "imp";
function mostrarAbaCtrl(a) {
  abaCtrl = a;
  G.$$("#ctrl-abas .segmento").forEach((b) => b.classList.toggle("sel", b.dataset.aba === a));
  $("#ctrl-imp").hidden = a !== "imp"; $("#ctrl-ordem").hidden = a !== "ordem";
  if (a === "ordem") G.montarOrdem(); else G.montarImportados?.();
}
G.$$("#ctrl-abas .segmento").forEach((b) => (b.onclick = () => mostrarAbaCtrl(b.dataset.aba)));
$("#b-ctrl").onclick = () => {
  G.fecharLista?.();
  if (G.painelAberto === "#p-ctrl") return G.fecharPainel();
  G.fecharAba?.(); mostrarAbaCtrl(abaCtrl); G.abrirPainel("#p-ctrl");
};
G.abrirCamadas = (aba) => { G.fecharLista?.(); G.fecharAba?.(); mostrarAbaCtrl(aba || abaCtrl); G.abrirPainel("#p-ctrl"); };

// ---------------------------------------------------------------- estradas offline (as mesmas da rota offline)
const COR_ESTRADA = ["#9ca3af", "#f59e0b", "#fbbf24", "#fcd34d", "#e5e7eb", "#d6a35c", "#a3e635"];   // por tipo (grafo.js), sobre o satélite
const COR_ESTRADA_FUNDO = {   // sem satélite: [borda, cores por tipo] para o fundo claro e o escuro
  claro: ["#6b7280", ["#ffffff", "#f59e0b", "#fbbf24", "#fde68a", "#ffffff", "#c9a173", "#84cc16"]],
  escuro: ["#111418", ["#8b929c", "#d97706", "#dba428", "#c9a43a", "#9aa1ab", "#a8835a", "#6f9e2e"]],
};
const corTipo = (cs) => ["match", ["get", "t"], ...cs.flatMap((c, i) => [i, c]).slice(2), cs[0]];
// Fundo do mapa, satélite e cores das estradas/rótulos conforme o que está por baixo (satélite, fundo claro ou escuro).
// Navegando: sem satélite e com estradas (as offline, se publicadas; senão as online); ao sair volta como estava.
G.ajustarFundo = () => {
  const m = G.mapa; if (!m?.getLayer("fundo")) return;
  const sat = ligada("sat") && !pref.eco && !G.navegando, offs = !!m.getLayer("estradas-off");
  m.setPaintProperty("fundo", "background-color", corFundo());
  m.setLayoutProperty("sat", "visibility", sat ? "visible" : "none");
  m.setLayoutProperty("transp", "visibility", !G.navegando ? estVisivel() : !offs && !pref.eco ? "visible" : "none");
  const fundo = sat ? null : fundoClaro() ? "claro" : "escuro";
  document.body.classList.toggle("fundo-claro", fundo === "claro");
  if (m.getLayer("talhoes-linha")) m.setPaintProperty("talhoes-linha", "line-color", pref.eco ? "#9aa1ab" : "#ffffff");
  aplicarOpac("talhoes");
  if (offs) {
    const vis = G.navegando || ligada("estradasOff") ? "visible" : "none", [borda, cores] = fundo ? COR_ESTRADA_FUNDO[fundo] : ["#1f2937", COR_ESTRADA];
    for (const l of ["estradas-off", "estradas-off-borda"]) m.setLayoutProperty(l, "visibility", vis);
    m.setPaintProperty("estradas-off-borda", "line-color", borda); m.setPaintProperty("estradas-off", "line-color", corTipo(cores));
  }
};
document.addEventListener("gsi-modo", () => G.ajustarFundo());
G.adicionarEstradasOff = (fc) => {
  const m = G.mapa; if (!m || m.getSource("estradas-off") || !m.getLayer("rota-borda")) return;
  m.addSource("estradas-off", { type: "geojson", data: fc, tolerance: 0.5 });
  const vis = ligada("estradasOff") ? "visible" : "none", larg = (k) => ["interpolate", ["linear"], ["zoom"], 9, 0.6 * k, 15, 3 * k];
  m.addLayer({ id: "estradas-off-borda", type: "line", source: "estradas-off", layout: { visibility: vis, "line-join": "round" },
    paint: { "line-color": "#1f2937", "line-width": larg(1.8) } }, "rota-borda");
  m.addLayer({ id: "estradas-off", type: "line", source: "estradas-off", layout: { visibility: vis, "line-join": "round", "line-cap": "round" },
    paint: { "line-color": corTipo(COR_ESTRADA), "line-width": larg(1) } }, "rota-borda");
  aplicarOpac("estradasOff"); G.aplicarOrdem(); G.ajustarFundo();
};
$("#b-centro").onclick = () => {   // volta a ver todas as fazendas (para de seguir o GPS)
  if (G.navegando) return G.aviso("Durante a navegação o mapa segue você.");
  const b = limites(G.feicoes.map((f) => f.bb)); if (!b) return;
  G.seguir = false; estadoGPS(); G.mapa.fitBounds(b, { padding: 40, bearing: 0, pitch: 0, duration: 700 });
};
$("#b-norte").onclick = () => { if (!G.navegando) G.mapa.easeTo({ bearing: 0, pitch: 0 }); };
$("#b-modo").onclick = G.alternarModo;

// ---------------------------------------------------------------- GPS
let vigia = null, marcadorEu = null, ultimoTalhaoGPS = null, primeiraPos = true, anterior = null;
G.seguir = false; G.pos = null; G.ouvintesPos = [];
function estadoGPS() {
  const b = $("#b-gps");
  b.classList.toggle("ativo", vigia != null && !G.seguir);
  b.classList.toggle("seguindo", vigia != null && G.seguir);
}
G.estadoGPS = estadoGPS;
// o usuário levou o mapa para outro lugar (arrastou, pesquisou…): a localização continua ligada, mas não puxa o mapa de volta
G.pararSeguir = () => { if (G.seguir && !G.navegando) { G.seguir = false; estadoGPS(); } document.dispatchEvent(new Event("gsi-arrastou")); };
G.iniciarGPS = (silencioso) => {
  if (!("geolocation" in navigator)) { if (!silencioso) G.aviso("Este aparelho não fornece localização."); return; }
  if (vigia != null) {                                  // já ligado: centraliza e passa a seguir
    G.seguir = true; estadoGPS();
    if (G.pos && !G.navegando) G.mapa.easeTo({ center: [G.pos.x, G.pos.y], zoom: Math.max(G.mapa.getZoom(), 15) });
    return;
  }
  G.seguir = true; primeiraPos = true;
  vigia = navigator.geolocation.watchPosition(posicao, (e) => {
    navigator.geolocation.clearWatch(vigia); vigia = null; G.seguir = false; estadoGPS();
    if (!silencioso || e.code !== 1) G.aviso(e.code === 1 ? "Localização bloqueada. Libere a localização para este site nas configurações do navegador." : "Não consegui obter sua localização.");
  }, { enableHighAccuracy: !pref.eco || !!G.navegando, maximumAge: pref.eco && !G.navegando ? 15000 : 2000, timeout: 30000 });
  estadoGPS();
};
G.reiniciarGPS = () => { if (vigia == null) return; const s = G.seguir; navigator.geolocation.clearWatch(vigia); vigia = null; G.iniciarGPS(true); G.seguir = s; estadoGPS(); };
G.marcadorEu = () => marcadorEu;
function posicao(p) {
  const { longitude: x, latitude: y, accuracy: acc } = p.coords;
  let { heading, speed } = p.coords;
  // rumo pelo deslocamento quando o aparelho não informa (muitos Android só dão com o GPS "rodando")
  if (anterior && G.dist([anterior.x, anterior.y], [x, y]) > 6) {
    const dt = (p.timestamp - anterior.t) / 1000;
    if (heading == null || isNaN(heading)) heading = G.rumo([anterior.x, anterior.y], [x, y]);
    if ((speed == null || isNaN(speed)) && dt > 0) speed = G.dist([anterior.x, anterior.y], [x, y]) / dt;
    anterior = { x, y, t: p.timestamp };
  } else if (!anterior) anterior = { x, y, t: p.timestamp };
  G.pos = { x, y, acc, heading: heading != null && !isNaN(heading) ? heading : G.pos?.heading ?? null, speed: speed != null && !isNaN(speed) ? speed : 0, t: p.timestamp };
  if (!marcadorEu) {
    const d = el("div", "eu" + (G.navegando ? " navegando" : "")); d.append(el("div", "rumo"));
    marcadorEu = new maplibregl.Marker({ element: d, rotationAlignment: "map", pitchAlignment: "map" }).setLngLat([x, y]).addTo(G.mapa);
  }
  marcadorEu.setLngLat([x, y]);
  const temRumo = G.pos.heading != null && G.pos.speed > 0.8;
  marcadorEu.getElement().classList.toggle("com-rumo", temRumo);
  if (temRumo && !G.navegando) marcadorEu.setRotation(G.pos.heading || 0);   // navegando: a navegação gira a seta
  G.dados("precisao", { type: "Feature", geometry: { type: "Polygon", coordinates: [G.circulo(x, y, Math.min(acc || 0, 500), 48)] }, properties: {} });
  for (const fn of G.ouvintesPos) fn(G.pos);
  if (G.navegando) return;                              // a navegação cuida da câmera
  if (G.seguir) {
    if (primeiraPos) G.mapa.flyTo({ center: [x, y], zoom: Math.max(G.mapa.getZoom(), 15.5), duration: 1200 });
    else G.mapa.easeTo({ center: [x, y], duration: 600 });
  }
  primeiraPos = false;
  // onde estou: abre/atualiza o cartão ao entrar num talhão novo (sem atrapalhar outro painel ou ferramenta)
  const f = G.talhaoEm(x, y);
  if (f && f.layer !== ultimoTalhaoGPS && !G.modoClique && (!G.painelAberto || (G.painelAberto === "#p-talhao" && G.seguir))) G.mostrarTalhao(f, true);
  else if (f && G.selecionado && G.selecionado.layer === f.layer) $("#t-aqui").hidden = false;
  ultimoTalhaoGPS = f ? f.layer : null;
}
$("#b-gps").onclick = () => G.iniciarGPS(false);

// ---------------------------------------------------------------- toque longo: copiar coordenada / criar ponto
let pinoToque = null;
function toqueLongo(m) {
  const c = m.getCanvasContainer();
  let t = null, x0 = 0, y0 = 0;
  const cancelar = () => { clearTimeout(t); t = null; };
  c.addEventListener("touchstart", (e) => {
    cancelar();
    if (e.touches.length !== 1 || G.modoClique || G.navegando) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    t = setTimeout(() => { t = null; const r = c.getBoundingClientRect(); navigator.vibrate?.(30); menuPonto(m.unproject([x0 - r.left, y0 - r.top])); }, 550);
  }, { passive: true });
  c.addEventListener("touchmove", (e) => { if (t && Math.hypot(e.touches[0].clientX - x0, e.touches[0].clientY - y0) > 10) cancelar(); }, { passive: true });
  c.addEventListener("touchend", cancelar); c.addEventListener("touchcancel", cancelar);
  m.on("contextmenu", (e) => { if (!G.modoClique && !G.navegando) menuPonto(e.lngLat); });
}
G.menuPonto = (ll) => menuPonto(ll);
function menuPonto(ll) {
  const { lng, lat } = ll, ct = G.coordTextos(lng, lat);
  pinoToque?.remove();
  pinoToque = new maplibregl.Marker({ element: el("div", "pino-toque") }).setLngLat([lng, lat]).addTo(G.mapa);
  const caixa = $("#ponto-conteudo"); caixa.replaceChildren(el("h4", "titulo", "Ponto no mapa"));
  const linha = (rot, valor, sub) => {
    const d = el("div", "coord-linha"), tx = el("div");
    tx.append(el("small", null, rot), el("b", null, valor)); if (sub) tx.append(el("small", "suave", sub));
    const b = el("button", "botao mini", "Copiar"); b.onclick = () => G.copiar(valor);
    d.append(tx, b); caixa.append(d);
  };
  linha("GRAUS DECIMAIS (LAT, LON)", ct.graus, ct.crsGeo);
  linha("GRAUS, MINUTOS E SEGUNDOS", ct.gms, ct.crsGeo);
  linha("UTM · FUSO " + ct.fuso, ct.utm, ct.crsUtm);
  const tudo = el("button", "botao mini largo", "Copiar tudo");
  tudo.onclick = () => G.copiar(`${ct.graus}\n${ct.gms}\nUTM ${ct.fuso}: ${ct.utm}\n${ct.crsUtm}`);
  const acoes = el("div", "acoes-ponto");
  const criar = el("button", "botao primario", "📍 Criar ponto aqui"); criar.onclick = () => { G.fecharPainel(); G.criarPonto([lng, lat]); };
  const ir = el("button", "botao", "Como chegar"); ir.onclick = () => { G.fecharPainel(); G.comoChegar([lng, lat], `Ponto ${ct.graus}`); };
  acoes.append(criar, ir); caixa.append(tudo, acoes);
  G.abrirPainel("#p-ponto");
}
document.addEventListener("gsi-fechou", (e) => { if (e.detail === "#p-ponto") { pinoToque?.remove(); pinoToque = null; } });
})();
