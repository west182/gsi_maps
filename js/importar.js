// GSI Maps — importar KMZ/KML/Shapefile/GeoJSON/TopoJSON como no GSI Earth. Padrão: cores, larguras, ícones e pastas
// do arquivo original. Avançada: pastas por coluna, cores por categoria/faixas e rótulo escolhido. Fica guardado no aparelho (IndexedDB) e abre sem internet. Toque numa feição mostra nome,
// descrição e dados. Shapefile/GeoJSON em UTM (SIRGAS/WGS) são convertidos para graus.
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el;
const PADRAO = { lc: "#ffeb3b", lw: 2, fc: "#ffeb3b", fo: 0.25, ic: "#ff5ab4" };

// ================================================================ armazenamento (IndexedDB)
const db = () => new Promise((ok, no) => { const r = indexedDB.open("gsimaps", 1); r.onupgradeneeded = () => r.result.createObjectStore("importados", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function tx(modo, fn) { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("importados", modo), s = t.objectStore("importados"); const r = fn(s); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); }); }
const listarDB = () => tx("readonly", (s) => s.getAll());
const gravarDB = (it) => tx("readwrite", (s) => s.put(it));
const apagarDB = (id) => tx("readwrite", (s) => s.delete(id));
let itens = [];

// ================================================================ ZIP (KMZ e shapefile zipado)
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), saida = {};
  let fim = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error("arquivo zip inválido");
  let p = dv.getUint32(fim + 16, true); const n = dv.getUint16(fim + 10, true);
  for (let k = 0; k < n; k++) {
    const metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true), ln = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + ln));
    const ini = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), bruto = u8.subarray(ini, ini + tam);
    saida[nome] = metodo === 0 ? bruto.slice() : metodo === 8 ? new Uint8Array(await new Response(new Blob([bruto]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()) : null;
    p += 46 + ln + le + lc;
  }
  return saida;
}

// ================================================================ KML
const kmlCor = (s, padrao) => { s = (s || "").trim(); if (!/^[0-9a-f]{8}$/i.test(s)) return [padrao, 1]; return ["#" + s.slice(6, 8) + s.slice(4, 6) + s.slice(2, 4), parseInt(s.slice(0, 2), 16) / 255]; };
const filho = (n, tag) => { for (const c of n.children) if (c.localName === tag) return c; return null; };
const filhos = (n, tag) => [...n.children].filter((c) => c.localName === tag);
const txt = (n, tag) => filho(n, tag)?.textContent.trim() || "";
const coords = (s) => s.trim().split(/\s+/).map((t) => t.split(",").map(Number)).filter((c) => c.length >= 2 && isFinite(c[0]) && isFinite(c[1])).map((c) => [c[0], c[1]]);
function lerEstilo(st) {
  const e = {};
  if (!st) return e;
  const ls = st.getElementsByTagNameNS("*", "LineStyle")[0], ps = st.getElementsByTagNameNS("*", "PolyStyle")[0], is = st.getElementsByTagNameNS("*", "IconStyle")[0];
  if (ls) { const [c, a] = kmlCor(txt(ls, "color"), PADRAO.lc); e.lc = c; e.la = a; const w = parseFloat(txt(ls, "width")); if (w >= 0) e.lw = w; }
  if (ps) { const [c, a] = kmlCor(txt(ps, "color"), PADRAO.fc); e.fc = c; e.fo = a; if (txt(ps, "fill") === "0") e.fo = 0; if (txt(ps, "outline") === "0") e.semContorno = true; }
  if (is) { const [c] = kmlCor(txt(is, "color"), "#ffffff"); e.icCor = c; const sc = parseFloat(txt(is, "scale")); if (sc > 0) e.is = sc; const ic = is.getElementsByTagNameNS("*", "href")[0]; if (ic) e.href = ic.textContent.trim(); }
  return e;
}
async function lerKml(texto, arquivos = {}) {
  const doc = new DOMParser().parseFromString(texto, "text/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("KML inválido");
  const estilos = {}, mapas = {};
  for (const st of doc.getElementsByTagNameNS("*", "Style")) if (st.getAttribute("id")) estilos["#" + st.getAttribute("id")] = lerEstilo(st);
  for (const sm of doc.getElementsByTagNameNS("*", "StyleMap")) {
    const par = filhos(sm, "Pair").find((p) => txt(p, "key") === "normal") || filhos(sm, "Pair")[0];
    if (par) mapas["#" + sm.getAttribute("id")] = filho(par, "Style") ? lerEstilo(filho(par, "Style")) : txt(par, "styleUrl").replace(/^[^#]*/, "");
  }
  const estiloDe = (url) => { url = (url || "").replace(/^[^#]*/, ""); let e = mapas[url] ?? estilos[url]; if (typeof e === "string") e = estilos[e]; return e || {}; };
  const pastas = [], feats = [], icones = {};
  async function icone(href) {
    if (!href) return null;
    if (icones[href] !== undefined) return icones[href] ? href : null;
    const dentro = arquivos[href] || arquivos[decodeURIComponent(href)] || Object.entries(arquivos).find(([k]) => k.endsWith("/" + href))?.[1];
    if (dentro) { const ext = href.split(".").pop().toLowerCase(); icones[href] = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(new Blob([dentro], { type: ext === "svg" ? "image/svg+xml" : "image/" + (ext === "jpg" ? "jpeg" : ext) })); }); }
    else icones[href] = /^https?:/.test(href) ? href : null;
    return icones[href] ? href : null;
  }
  async function placemark(pm, pasta) {
    const inline = filho(pm, "Style"), e = { ...estiloDe(txt(pm, "styleUrl")), ...(inline ? lerEstilo(inline) : {}) };
    const x = {};
    for (const d of pm.getElementsByTagNameNS("*", "Data")) x[d.getAttribute("name")] = txt(d, "value");
    for (const d of pm.getElementsByTagNameNS("*", "SimpleData")) x[d.getAttribute("name")] = d.textContent.trim();
    const props = { n: txt(pm, "name"), d: txt(pm, "description"), x, p: pasta,
      lc: e.lc || PADRAO.lc, la: e.la ?? 1, lw: e.semContorno ? 0 : (e.lw ?? PADRAO.lw), fc: e.fc || PADRAO.fc, fo: e.fo ?? PADRAO.fo, ic: e.icCor || PADRAO.ic, is: e.is || 1 };
    const ii = await icone(e.href); if (ii) props.ii = ii;
    const geoms = [];
    const anda = (g) => {
      if (g.localName === "Point") { const c = coords(txt(g, "coordinates")); if (c[0]) geoms.push({ type: "Point", coordinates: c[0] }); }
      else if (g.localName === "LineString" || g.localName === "LinearRing") { const c = coords(txt(g, "coordinates")); if (c.length > 1) geoms.push({ type: "LineString", coordinates: c }); }
      else if (g.localName === "Polygon") {
        const aneis = [...filhos(g, "outerBoundaryIs"), ...filhos(g, "innerBoundaryIs")].map((b) => coords(b.getElementsByTagNameNS("*", "coordinates")[0]?.textContent || "")).filter((a) => a.length > 2);
        if (aneis.length) geoms.push({ type: "Polygon", coordinates: aneis });
      } else if (g.localName === "MultiGeometry") for (const c of g.children) anda(c);
    };
    for (const c of pm.children) anda(c);
    for (const g of geoms) feats.push({ type: "Feature", geometry: g, properties: props });
  }
  async function container(no, pai) {
    for (const c of no.children) {
      if (c.localName === "Folder" || c.localName === "Document") {
        let idx = pai;
        if (c.localName === "Folder" || no !== doc.documentElement) { idx = pastas.push({ nome: txt(c, "name") || "Pasta", pai }) - 1; }
        await container(c, idx);
      } else if (c.localName === "Placemark") await placemark(c, pai);
    }
  }
  await container(doc.documentElement, -1);
  return { fc: { type: "FeatureCollection", features: feats }, pastas, icones: Object.fromEntries(Object.entries(icones).filter(([, v]) => v)) };
}

// ================================================================ Shapefile
function prjParaGraus(prj) {   // devolve função [x,y] -> [lon,lat] ou null se já é geográfico
  if (!prj || !/PROJCS/i.test(prj)) return null;
  if (!/Transverse_Mercator|UTM/i.test(prj)) throw new Error("projeção do shapefile não suportada (use UTM ou graus)");
  let zona = null, sul = /south|\d{1,2}S\b|_\d{1,2}S"/i.test(prj);
  const m = prj.match(/UTM[ _]zone[ _](\d{1,2})([NS])?/i) || prj.match(/_(\d{1,2})([NS])"/);
  if (m) { zona = +m[1]; if (m[2]) sul = m[2].toUpperCase() === "S"; }
  const cm = prj.match(/central_meridian"?,\s*(-?[\d.]+)/i), fn = prj.match(/false_northing"?,\s*([\d.]+)/i);
  if (cm) zona = Math.round((+cm[1] + 183) / 6);
  if (fn) sul = +fn[1] >= 1e6;
  if (!zona) throw new Error("não reconheci o fuso UTM do .prj");
  return (p) => G.UTM.inv(p, zona, sul);
}
function lerShp(buf, dbf, prj, cpg) {
  const dv = new DataView(buf), conv = prjParaGraus(prj), cv = conv || ((p) => p), feats = [];
  const atrs = dbf ? lerDbf(dbf, cpg) : [];
  let p = 100, k = 0;
  const area = (a) => { let s = 0; for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += (a[j][0] - a[i][0]) * (a[j][1] + a[i][1]); return s; };
  while (p + 8 <= buf.byteLength) {
    const tamanho = dv.getInt32(p + 4) * 2, ini = p + 8, tipo = dv.getInt32(ini, true) % 10 === 0 ? 0 : dv.getInt32(ini, true);
    const t = tipo > 20 ? tipo - 20 : tipo > 10 ? tipo - 10 : tipo;
    let g = null;
    if (t === 1) g = { type: "Point", coordinates: cv([dv.getFloat64(ini + 4, true), dv.getFloat64(ini + 12, true)]) };
    else if (t === 8) { const n = dv.getInt32(ini + 36, true), cs = []; for (let i = 0; i < n; i++) cs.push(cv([dv.getFloat64(ini + 40 + i * 16, true), dv.getFloat64(ini + 48 + i * 16, true)])); g = { type: "MultiPoint", coordinates: cs }; }
    else if (t === 3 || t === 5) {
      const np = dv.getInt32(ini + 36, true), npt = dv.getInt32(ini + 40, true), partes = [];
      for (let i = 0; i < np; i++) partes.push(dv.getInt32(ini + 44 + i * 4, true));
      const base = ini + 44 + np * 4, aneis = partes.map((ini2, i) => { const f = i + 1 < np ? partes[i + 1] : npt, a = []; for (let j = ini2; j < f; j++) a.push([dv.getFloat64(base + j * 16, true), dv.getFloat64(base + j * 16 + 8, true)]); return a; });
      if (t === 3) g = aneis.length === 1 ? { type: "LineString", coordinates: aneis[0].map(cv) } : { type: "MultiLineString", coordinates: aneis.map((a) => a.map(cv)) };
      else {   // shp: anel horário = externo, anti-horário = furo do externo anterior
        const polys = [];
        for (const a of aneis) { if (area(a) <= 0 || !polys.length) polys.push([a.map(cv)]); else polys[polys.length - 1].push(a.map(cv)); }
        g = polys.length === 1 ? { type: "Polygon", coordinates: polys[0] } : { type: "MultiPolygon", coordinates: polys };
      }
    }
    if (g) feats.push({ type: "Feature", geometry: g, properties: { x: atrs[k] || {}, p: -1 } });
    p = ini + tamanho; k++;
  }
  return feats;
}
function lerDbf(buf, cpg) {
  const dv = new DataView(buf), n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true);
  const dec = new TextDecoder(/utf-?8/i.test(cpg || "") || !cpg ? "utf-8" : "windows-1252"), campos = [];
  for (let p = 32; p < hl - 1 && new Uint8Array(buf, p, 1)[0] !== 0x0d; p += 32) {
    campos.push({ nome: new TextDecoder("latin1").decode(new Uint8Array(buf, p, 11)).replace(/\0.*$/, "").trim(), tam: new Uint8Array(buf, p + 16, 1)[0] });
  }
  const linhas = [];
  for (let i = 0; i < n; i++) {
    let p = hl + i * rl + 1; const o = {};
    for (const c of campos) { o[c.nome] = dec.decode(new Uint8Array(buf, p, c.tam)).trim(); p += c.tam; }
    linhas.push(o);
  }
  return linhas;
}

// ================================================================ GeoJSON / TopoJSON (estilo simplestyle, se houver)
function topoParaGeo(t) {   // TopoJSON -> feições GeoJSON; cada objeto vira uma pasta (como as do KMZ)
  const tf = t.transform, xy = (p) => (tf ? [p[0] * tf.scale[0] + tf.translate[0], p[1] * tf.scale[1] + tf.translate[1]] : [p[0], p[1]]);
  const arcos = (t.arcs || []).map((a) => { let x = 0, y = 0; return a.map((p) => { if (!tf) return [p[0], p[1]]; x += p[0]; y += p[1]; return xy([x, y]); }); });
  const arco = (i) => (i < 0 ? arcos[~i].slice().reverse() : arcos[i]);
  const linha = (ids) => { const c = []; ids.forEach((i, k) => c.push(...(k ? arco(i).slice(1) : arco(i)))); return c; };
  const geom = (g) => {
    switch (g.type) {
      case "Point": return { type: "Point", coordinates: xy(g.coordinates) };
      case "MultiPoint": return { type: "MultiPoint", coordinates: g.coordinates.map(xy) };
      case "LineString": return { type: "LineString", coordinates: linha(g.arcs) };
      case "MultiLineString": return { type: "MultiLineString", coordinates: g.arcs.map(linha) };
      case "Polygon": return { type: "Polygon", coordinates: g.arcs.map(linha) };
      case "MultiPolygon": return { type: "MultiPolygon", coordinates: g.arcs.map((p) => p.map(linha)) };
      default: return null;
    }
  };
  const pastas = [], feats = [], nomes = Object.keys(t.objects || {});
  for (const nome of nomes) {
    const p = nomes.length > 1 ? pastas.push({ nome, pai: -1 }) - 1 : -1;
    const anda = (o) => { if (o.type === "GeometryCollection") return o.geometries.forEach(anda); const g = geom(o); if (g) feats.push({ type: "Feature", geometry: g, properties: { ...(o.properties || {}), __p: p } }); };
    anda(t.objects[nome]);
  }
  return { feats, pastas };
}
function lerGeojson(texto) {
  const g = JSON.parse(texto);
  let pastas = [], brutas;
  if (g.type === "Topology") ({ feats: brutas, pastas } = topoParaGeo(g));
  else brutas = g.type === "FeatureCollection" ? g.features : g.type === "Feature" ? [g] : [{ type: "Feature", geometry: g, properties: {} }];
  const crs = JSON.stringify(g.crs || ""), m = crs.match(/(31\d{3}|32[67]\d{2})/);
  let cv = null;
  if (m) { const e = +m[1], z = e >= 32700 ? e - 32700 : e >= 32600 ? e - 32600 : e - 31960; const sul = !(e >= 32600 && e < 32700); cv = (p) => G.UTM.inv(p, z, sul); }
  const anda = (c) => typeof c[0] === "number" ? cv(c) : c.map(anda);
  const feats = brutas.filter((f) => f.geometry).map((f) => {
    const { __p, ...pr } = f.properties || {};
    return { type: "Feature", geometry: cv ? { type: f.geometry.type, coordinates: anda(f.geometry.coordinates) } : f.geometry,
      properties: { n: pr.name || pr.nome || pr.Name || "", x: pr, p: __p ?? -1, lc: pr.stroke || PADRAO.lc, lw: pr["stroke-width"] ?? PADRAO.lw, la: pr["stroke-opacity"] ?? 1,
        fc: pr.fill || PADRAO.fc, fo: pr["fill-opacity"] ?? PADRAO.fo, ic: pr["marker-color"] || PADRAO.ic, is: 1 } };
  });
  return { fc: { type: "FeatureCollection", features: feats }, pastas, icones: {} };
}

// ================================================================ importar arquivos escolhidos
const entrada = el("input"); entrada.type = "file"; entrada.multiple = true; entrada.hidden = true;
entrada.accept = ".kmz,.kml,.zip,.shp,.dbf,.prj,.cpg,.shx,.geojson,.json,.topojson";
document.body.append(entrada);
G.importarArquivo = () => { entrada.value = ""; entrada.click(); };
entrada.onchange = async () => {
  const fs = [...entrada.files]; if (!fs.length) return;
  G.carregando("Lendo arquivo…");
  const lidos = [];
  try {
    const porBase = {};
    for (const f of fs) {
      const ext = f.name.split(".").pop().toLowerCase(), base = f.name.replace(/\.[^.]+$/, "");
      if (ext === "kmz" || ext === "zip") {
        const z = await unzip(await f.arrayBuffer()), kml = Object.keys(z).find((k) => /\.kml$/i.test(k));
        if (kml) lidos.push([base, await lerKml(new TextDecoder().decode(z[kml]), z)]);
        else for (const k of Object.keys(z)) { const m = k.match(/(.*)\.(shp|dbf|prj|cpg)$/i); if (m) ((porBase[m[1].split("/").pop()] ||= {})[m[2].toLowerCase()] = z[k].buffer.slice(z[k].byteOffset, z[k].byteOffset + z[k].byteLength)); }
      } else if (ext === "kml") lidos.push([base, await lerKml(await f.text())]);
      else if (ext === "geojson" || ext === "json" || ext === "topojson") lidos.push([base, lerGeojson(await f.text())]);
      else if (["shp", "dbf", "prj", "cpg"].includes(ext)) (porBase[base] ||= {})[ext] = await f.arrayBuffer();
    }
    for (const [base, p] of Object.entries(porBase)) {
      if (!p.shp) continue;
      const dec = (b) => b && new TextDecoder().decode(b);
      const feats = lerShp(p.shp, p.dbf, dec(p.prj), dec(p.cpg));
      feats.forEach((f) => Object.assign(f.properties, { n: "", lc: PADRAO.lc, lw: PADRAO.lw, la: 1, fc: PADRAO.fc, fo: PADRAO.fo, ic: PADRAO.ic, is: 1 }));
      lidos.push([base, { fc: { type: "FeatureCollection", features: feats }, pastas: [], icones: {} }]);
    }
    if (Object.values(porBase).some((p) => !p.shp)) G.aviso("Shapefile precisa do .shp (junto com .dbf e .prj).");
  } catch (e) { console.error(e); G.aviso("Não consegui importar: " + e.message, 7000); }
  G.carregando("");
  for (const [nome, r] of lidos) {
    if (!r.fc.features.length) { G.aviso(`“${nome}” não tem feições que eu consiga mostrar.`); continue; }
    const modo = await escolherModo(nome, r);
    if (!modo) continue;
    if (modo === "avancada") { const op = await opcoesAvancadas(nome, r); if (!op) continue; personalizar(r, op); }
    await adicionar(nome, r);
  }
};
function escolherModo(nome, r) {   // depois de escolher o arquivo: importação padrão (igual ao original) ou avançada
  return new Promise((ok) => {
    const fundo = el("div", "dlg-fundo"), caixa = el("div", "dlg");
    const nf = r.fc.features.length, np = r.pastas.length;
    caixa.append(el("b", "dlg-tit", `Importar “${nome}”`),
      el("p", "dlg-txt", `${G.num(nf)} feiç${nf > 1 ? "ões" : "ão"}${np ? ` em ${np} pasta${np > 1 ? "s" : ""}` : ""}.`));
    const op = (t, d, v, cls) => { const b = el("button", "imp-modo " + (cls || "")); b.append(el("b", null, t), el("small", null, d)); b.onclick = () => fim(v); return b; };
    const fim = (v) => { fundo.remove(); ok(v); };
    caixa.append(op("Importação padrão", "Igual ao original: nomes, cores e pastas do arquivo.", "padrao", "primario"),
      op("Importação avançada", "Criar pastas por coluna, colorir por classificação e escolher o rótulo.", "avancada"));
    const c = el("button", "botao", "Cancelar"); c.onclick = () => fim(null);
    const bts = el("div", "dlg-bts"); bts.append(c); caixa.append(bts);
    fundo.append(caixa); document.body.append(fundo);
    fundo.onclick = (e) => { if (e.target === fundo) fim(null); };
  });
}

// ================================================================ importação avançada (o mesmo esquema do GSI Earth)
// Nome de cada feição (original, uma coluna ou duas juntas), pastas (originais, agrupar por colunas em até 3 níveis
// ou nenhuma) e cores (originais, por categoria, por faixas, coluna que já tem a cor ou padrão).
const PALETA = ["#3a86ff", "#ff7b00", "#2ec4b6", "#e63946", "#7b2cbf", "#ffc300", "#00b4d8", "#ff5d8f", "#5e60ce", "#f48c06", "#06d6a0", "#d00000", "#4895ef", "#ffd166"];
const RAMPAS = {
  categorias: null, vermelho_amarelo_verde: ["#d62828", "#f77f00", "#ffd23f", "#8fc93a", "#16a34a"], verde_amarelo_vermelho: ["#16a34a", "#8fc93a", "#ffd23f", "#f77f00", "#d62828"],
  azul: ["#e3f0ff", "#9cc8f5", "#4a90e2", "#1f5fb4", "#0b2f6b"], verde: ["#e6f6e0", "#a6dc96", "#4cb050", "#1f7a3a", "#0a3d1c"], laranja: ["#fff0e0", "#ffcf99", "#ff9f40", "#e66a00", "#8f3d00"],
  vermelho: ["#ffe5e5", "#ffa3a3", "#ef4444", "#b91c1c", "#6b0f0f"], roxo: ["#f3e8ff", "#c9a2f2", "#9b59d6", "#6a1fa8", "#3b0764"], amarelo: ["#fffbe0", "#fff09a", "#ffe03d", "#e6b800", "#9a7400"],
  vinho: ["#f9e6ee", "#e3a1bd", "#b8467a", "#7d1d4a", "#3f0a25"], azul_branco_vermelho: ["#2166ac", "#92c5de", "#f7f7f7", "#f4a582", "#b2182b"],
  arco_iris: ["#6a1fa8", "#2166ac", "#2ec4b6", "#8fc93a", "#ffd23f", "#f77f00", "#d62828"],
};
const NOME_RAMPA = { categorias: "Cores bem diferentes", vermelho_amarelo_verde: "Vermelho → amarelo → verde", verde_amarelo_vermelho: "Verde → amarelo → vermelho", azul_branco_vermelho: "Azul → branco → vermelho", arco_iris: "Arco-íris" };
const COR_SEM = "#9aa3a8", COR_OUTROS = "#6b7780", MAX_CLASSES = 100;
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const paraHex = (v) => "#" + v.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
function naRampa(base, t) { const p = t * (base.length - 1), i = Math.min(base.length - 2, Math.floor(p)), f = p - i, a = hex(base[i]), b = hex(base[i + 1]); return paraHex(a.map((x, k) => x + (b[k] - x) * f)); }
function distintas(n) {
  const s = PALETA.slice(0, n);
  for (let i = 0; s.length < n; i++) {   // passou da paleta: ângulo áureo no matiz
    const h = (i * 0.618033988749895) % 1, l = 0.5 + 0.08 * (Math.floor(i / 7) % 2), sat = 0.62, q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat, pp = 2 * l - q;
    const c = (t) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? pp + (q - pp) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? pp + (q - pp) * (2 / 3 - t) * 6 : pp); };
    s.push(paraHex([c(h + 1 / 3), c(h), c(h - 1 / 3)]));
  }
  return s;
}
const coresRampa = (nome, n) => (!RAMPAS[nome] ? distintas(n) : Array.from({ length: n }, (_, i) => naRampa(RAMPAS[nome], n > 1 ? i / (n - 1) : 0.5)));
const txtV = (v) => (v == null ? "" : String(v).trim());
function numero(v) {
  let s = txtV(v).replace(/\s/g, ""); if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  const n = Number(s); return isFinite(n) ? n : null;
}
function corDe(v) {
  const s = txtV(v); let m;
  if ((m = /^#?([0-9a-f]{6})$/i.exec(s))) return "#" + m[1].toLowerCase();
  if ((m = /^(\d{1,3})\s*[,;]\s*(\d{1,3})\s*[,;]\s*(\d{1,3})$/.exec(s))) return paraHex([+m[1], +m[2], +m[3]]);
  return null;
}
const ordemTxt = (a, b) => a.localeCompare(b, "pt-BR", { numeric: true });
function colunasDe(r) {   // colunas dos atributos, com quantos valores diferentes e se são números
  const cols = new Map();
  for (const f of r.fc.features.slice(0, 5000)) for (const [k, v] of Object.entries(f.properties.x || {})) {
    if (typeof v === "object" && v !== null) continue;
    let c = cols.get(k); if (!c) cols.set(k, (c = { nome: k, vals: new Set(), nums: 0, cheios: 0 }));
    const t = txtV(v); if (!t) continue; c.cheios++; if (c.vals.size < 5001) c.vals.add(t); if (numero(t) != null) c.nums++;
  }
  return [...cols.values()].filter((c) => c.cheios).map((c) => ({ nome: c.nome, n: c.vals.size, num: c.nums === c.cheios, cor: [...c.vals].slice(0, 20).every((v) => corDe(v)) }));
}
function classesCategoria(r, col, rampa) {
  const cont = new Map(); let vazios = 0;
  for (const f of r.fc.features) { const t = txtV(f.properties.x?.[col]); if (!t) vazios++; else cont.set(t, (cont.get(t) || 0) + 1); }
  let nomes = [...cont.keys()].sort(ordemTxt), resto = 0;
  if (nomes.length > MAX_CLASSES) { const topo = new Set([...cont.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_CLASSES).map((x) => x[0])); resto = nomes.filter((n) => !topo.has(n)).reduce((s, n) => s + cont.get(n), 0); nomes = nomes.filter((n) => topo.has(n)); }
  const cs = coresRampa(rampa, nomes.length), cl = nomes.map((n, i) => ({ t: n, v: n, c: cs[i], n: cont.get(n) }));
  if (resto) cl.push({ t: "Outros", v: "__outros__", c: COR_OUTROS, n: resto });
  if (vazios) cl.push({ t: "(sem valor)", v: null, c: COR_SEM, n: vazios });
  return cl;
}
function classesFaixas(r, col, n, modo, rampa) {
  const nums = r.fc.features.map((f) => numero(f.properties.x?.[col])).filter((v) => v != null).sort((a, b) => a - b);
  if (!nums.length) return [];
  const lo = nums[0], hi = nums[nums.length - 1]; let lim = [];
  if (modo === "quantis") { for (let i = 0; i <= n; i++) lim.push(nums[Math.min(nums.length - 1, Math.round((i * (nums.length - 1)) / n))]); }
  else for (let i = 0; i <= n; i++) lim.push(lo + ((hi - lo) * i) / n);
  lim = lim.filter((v, i) => !i || v > lim[i - 1]); if (lim.length < 2) lim = [lo, hi === lo ? lo + 1 : hi];
  const casas = hi - lo >= 100 ? 0 : hi - lo >= 1 ? 1 : 2, cs = coresRampa(rampa === "categorias" ? "vermelho_amarelo_verde" : rampa, lim.length - 1);
  const cl = cs.map((c, i) => ({ t: `${G.num(lim[i], casas)} – ${G.num(lim[i + 1], casas)}`, a: lim[i], b: lim[i + 1], c, n: 0 }));
  let vazios = 0;
  for (const f of r.fc.features) { const v = numero(f.properties.x?.[col]); if (v == null) { vazios++; continue; } (cl.find((k, i) => v <= k.b || i === cl.length - 1)).n++; }
  if (vazios) cl.push({ t: "(sem valor)", v: null, c: COR_SEM, n: vazios });
  return cl;
}
function legendaDe(r, op) {
  if (op.cor === "categoria") return classesCategoria(r, op.colCor, op.rampa);
  if (op.cor === "faixas") return classesFaixas(r, op.colCor, op.n, op.modo, op.rampa);
  return null;
}
function corDaFeicao(f, op, leg) {
  const v = f.properties.x?.[op.colCor];
  if (op.cor === "coluna") return corDe(v) || PADRAO.fc;
  if (op.cor === "padrao") return PADRAO.fc;
  if (op.cor === "categoria") { const t = txtV(v); return (leg.find((k) => (t ? k.v === t : k.v === null)) || leg.find((k) => k.v === "__outros__") || { c: COR_SEM }).c; }
  const x = numero(v); if (x == null) return COR_SEM;
  const fx = leg.filter((k) => k.b != null); return (fx.find((k, i) => x <= k.b || i === fx.length - 1) || { c: COR_SEM }).c;
}
function personalizar(r, op) {   // aplica as opções avançadas na própria leitura (antes de guardar)
  const fs = r.fc.features;
  if (op.rotulo.length) for (const f of fs) { const t = op.rotulo.map((c) => txtV(f.properties.x?.[c])).filter(Boolean).join(" "); if (t) f.properties.n = t; }
  if (op.pastas === "nenhuma") { r.pastas = []; fs.forEach((f) => (f.properties.p = -1)); }
  else if (op.pastas === "colunas" && op.niveis.length) {
    const pastas = [], idx = new Map();
    for (const f of fs) {
      let pai = -1;
      for (const c of op.niveis) {
        const nome = txtV(f.properties.x?.[c]) || "(sem valor)", k = pai + "\u0001" + nome;
        let i = idx.get(k); if (i == null) { i = pastas.push({ nome, pai }) - 1; idx.set(k, i); }
        pai = i;
      }
      f.properties.p = pai;
    }
    const ord = pastas.map((p, i) => i).sort((a, b) => ordemTxt(pastas[a].nome, pastas[b].nome)), novo = new Map(ord.map((v, i) => [v, i]));   // pastas em ordem alfabética
    r.pastas = ord.map((i) => ({ nome: pastas[i].nome, pai: pastas[i].pai < 0 ? -1 : novo.get(pastas[i].pai) }));
    fs.forEach((f) => (f.properties.p = novo.get(f.properties.p)));
  }
  if (op.cor !== "original") {
    const leg = legendaDe(r, op);
    for (const f of fs) {
      const c = corDaFeicao(f, op, leg), pr = f.properties;
      Object.assign(pr, { lc: c, la: 1, lw: Math.max(2, pr.lw || 0), fc: c, fo: 0.45, ic: c }); delete pr.ii;
    }
    if (leg) r.legenda = leg.map(({ t, c, n }) => ({ t, c, n }));
  }
}
function opcoesAvancadas(nome, r) {
  return new Promise((ok) => {
    const cols = colunasDe(r), fundo = el("div", "dlg-fundo"), caixa = el("div", "dlg dlg-grande imp-av");
    const sel = (ops, val) => { const s = el("select", "campo-txt"); for (const [v, t] of ops) { const o = el("option", null, t); o.value = v; s.append(o); } if (val != null) s.value = val; s.onchange = mudou; return s; };
    const linha = (rot, ...ws) => { const d = el("label", "imp-linha"); d.append(el("span", null, rot), ...ws); return d; };
    const opCols = (vazio, filtro = () => true) => [["", vazio], ...cols.filter(filtro).map((c) => [c.nome, `${c.nome} · ${c.n > 5000 ? "5.000+" : G.num(c.n)} valor${c.n > 1 ? "es" : ""}`])];
    const ex = r.fc.features.find((f) => f.properties.n)?.properties.n;
    caixa.append(el("b", "dlg-tit", `Importação avançada · ${nome}`));
    if (!cols.length) caixa.append(el("p", "dica", "Este arquivo não tem colunas de atributos: só dá para mudar as pastas e usar a cor padrão."));
    // nome
    caixa.append(el("p", "rotulo-campo", "NOME (RÓTULO) DE CADA FEIÇÃO"));
    const rot1 = sel(opCols(ex ? `Igual ao original (ex.: ${String(ex).slice(0, 24)})` : "Igual ao original")), rot2 = sel(opCols("(nenhuma)"));
    caixa.append(linha("Coluna", rot1)); const l2 = linha("+ coluna", rot2); caixa.append(l2);
    // pastas
    caixa.append(el("p", "rotulo-campo", "PASTAS"));
    const pastas = sel([["original", `Igual ao original (${r.pastas.length} pasta${r.pastas.length === 1 ? "" : "s"})`], ["colunas", "Criar pastas por coluna"], ["nenhuma", "Sem pastas"]], "original");
    caixa.append(linha("Modo", pastas));
    const niveis = [1, 2, 3].map(() => sel(opCols("(nenhum)"))), lNiveis = niveis.map((s, i) => linha(`${i + 1}º nível`, s));
    caixa.append(...lNiveis);
    // cores
    caixa.append(el("p", "rotulo-campo", "CORES"));
    const temCor = cols.some((c) => c.cor);
    const cor = sel([["original", "Igual ao original"], ["categoria", "Por categoria (uma cor por valor)"], ["faixas", "Por faixas (números)"], ...(temCor ? [["coluna", "Coluna que já tem a cor"]] : []), ["padrao", "Cor padrão"]], "original");
    caixa.append(linha("Modo", cor));
    const colCor = sel([]), lColCor = linha("Coluna", colCor);
    const rampa = sel(Object.keys(RAMPAS).map((k) => [k, NOME_RAMPA[k] || k[0].toUpperCase() + k.slice(1)]), "categorias"), lRampa = linha("Cores", rampa);
    const nCl = sel([3, 4, 5, 6, 7, 8, 9].map((n) => [n, `${n} classes`]), 5), modo = sel([["intervalos", "Intervalos iguais"], ["quantis", "Quantis (mesma quantidade)"]], "intervalos");
    const lN = linha("Classes", nCl), lModo = linha("Divisão", modo);
    caixa.append(lColCor, lRampa, lN, lModo);
    const prev = el("div", "imp-prev"), resumo = el("p", "dica");
    caixa.append(el("p", "rotulo-campo", "COMO VAI FICAR"), resumo, prev);
    const bts = el("div", "dlg-bts"), canc = el("button", "botao", "Cancelar"), imp = el("button", "botao primario", "Importar");
    bts.append(canc, imp); caixa.append(bts);
    const fim = (v) => { fundo.remove(); ok(v); };
    canc.onclick = () => fim(null);
    const opcoes = () => ({ rotulo: [rot1.value, rot2.value].filter(Boolean), pastas: pastas.value, niveis: niveis.map((s) => s.value).filter(Boolean),
      cor: cor.value, colCor: colCor.value, rampa: rampa.value, n: +nCl.value, modo: modo.value });
    imp.onclick = () => { const o = opcoes(); if ((o.cor === "categoria" || o.cor === "faixas" || o.cor === "coluna") && !o.colCor) return G.aviso("Escolha a coluna das cores."); fim(o); };
    let corAnt = null;
    function mudou() {
      l2.hidden = !rot1.value;
      lNiveis.forEach((l, i) => (l.hidden = pastas.value !== "colunas" || (i > 0 && !niveis[i - 1].value)));
      const c = cor.value;
      if (c !== corAnt) {   // troca a lista de colunas conforme o modo de cor
        corAnt = c;
        colCor.replaceChildren(...opCols("(escolha)", c === "faixas" ? (x) => x.num : c === "coluna" ? (x) => x.cor : () => true).map(([v, t]) => { const o = el("option", null, t); o.value = v; return o; }));
        rampa.value = c === "faixas" ? "vermelho_amarelo_verde" : "categorias";
      }
      lColCor.hidden = !["categoria", "faixas", "coluna"].includes(c); lRampa.hidden = !["categoria", "faixas"].includes(c);
      lN.hidden = lModo.hidden = c !== "faixas";
      const o = opcoes(), partes = [];
      if (o.rotulo.length) partes.push("nome: " + o.rotulo.join(" + "));
      if (o.pastas === "colunas" && o.niveis.length) partes.push("pastas: " + o.niveis.join(" › "));
      else if (o.pastas === "nenhuma" && r.pastas.length) partes.push("sem as pastas do arquivo");
      if (o.cor !== "original") partes.push({ categoria: "cores por categoria", faixas: "cores por faixas", coluna: "cor da coluna", padrao: "cor padrão" }[o.cor] + (o.colCor ? ` (${o.colCor})` : ""));
      resumo.textContent = partes.length ? "Personalizado: " + partes.join("; ") + ". O resto fica igual ao original." : "Vai ficar igual ao original: nomes, cores e pastas do arquivo.";
      prev.replaceChildren();
      const leg = o.colCor ? legendaDe(r, o) : null;
      if (leg) { for (const k of leg.slice(0, 14)) { const d = el("div", "imp-cl"), q = el("i"); q.style.background = k.c; d.append(q, el("span", null, k.t), el("small", "suave", G.num(k.n))); prev.append(d); } if (leg.length > 14) prev.append(el("p", "dica", `… e mais ${leg.length - 14} classes.`)); }
      if (o.pastas === "colunas" && o.niveis.length) {
        const vals = new Set(r.fc.features.map((f) => txtV(f.properties.x?.[o.niveis[0]]) || "(sem valor)"));
        prev.append(el("p", "dica", `📁 ${vals.size} pasta${vals.size > 1 ? "s" : ""} no 1º nível: ${[...vals].sort(ordemTxt).slice(0, 6).join(", ")}${vals.size > 6 ? "…" : ""}`));
      }
    }
    mudou();
    fundo.append(caixa); document.body.append(fundo);
  });
}
async function adicionar(nome, r) {
  if (!r.fc.features.length) return G.aviso(`“${nome}” não tem feições que eu consiga mostrar.`);
  const it = { id: "i" + Date.now() + Math.floor(Math.random() * 1000), nome, ...r, ocultas: [], visivel: true, em: Date.now() };
  await gravarDB(it); itens.push(it);
  await mostrar(it); enquadrar(it);
  G.aviso(`“${nome}” importado: ${r.fc.features.length} feições.`);
  if (G.painelAberto === "#p-ctrl") G.montarImportados();
}

// ================================================================ mapa
const camadasDe = (it) => ["-area", "-linha", "-ponto", "-icone"].map((s) => it.id + s);
async function mostrar(it) {
  const m = G.mapa; if (!m || m.getSource(it.id)) return;
  for (const [href, url] of Object.entries(it.icones || {})) {
    const id = "ic:" + href; if (m.hasImage(id)) continue;
    try { const img = await m.loadImage(url); if (!m.hasImage(id)) m.addImage(id, img.data); } catch { it.fc.features.forEach((f) => { if (f.properties.ii === href || f.properties.ii === id) delete f.properties.ii; }); }
  }
  it.fc.features.forEach((f) => { if (f.properties.ii && !f.properties.ii.startsWith("ic:")) f.properties.ii = "ic:" + f.properties.ii; });
  m.addSource(it.id, { type: "geojson", data: it.fc });
  const antes = m.getLayer("rota-borda") ? "rota-borda" : undefined, poli = ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false];
  m.addLayer({ id: it.id + "-area", type: "fill", source: it.id, filter: poli, paint: { "fill-color": ["get", "fc"], "fill-opacity": ["get", "fo"] } }, antes);
  m.addLayer({ id: it.id + "-linha", type: "line", source: it.id, filter: ["!=", ["geometry-type"], "Point"], layout: { "line-join": "round" },
    paint: { "line-color": ["get", "lc"], "line-width": ["get", "lw"], "line-opacity": ["get", "la"] } }, antes);
  m.addLayer({ id: it.id + "-ponto", type: "circle", source: it.id, filter: ["all", ["==", ["geometry-type"], "Point"], ["!", ["has", "ii"]]],
    paint: { "circle-color": ["get", "ic"], "circle-radius": ["*", 6, ["get", "is"]], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } }, antes);
  m.addLayer({ id: it.id + "-icone", type: "symbol", source: it.id, filter: ["all", ["==", ["geometry-type"], "Point"], ["has", "ii"]],
    layout: { "icon-image": ["get", "ii"], "icon-size": ["*", 0.5, ["get", "is"]], "icon-allow-overlap": true } }, antes);
  aplicarVisibilidade(it); G.aplicarOrdem?.();
}
G.camadasImportados = () => itens.flatMap(camadasDe).filter((id) => G.mapa?.getLayer(id));
function aplicarVisibilidade(it) {
  const filtroPasta = it.ocultas.length ? ["!", ["in", ["get", "p"], ["literal", ocultasComFilhas(it)]]] : null;
  for (const id of camadasDe(it)) {
    if (!G.mapa.getLayer(id)) continue;
    G.mapa.setLayoutProperty(id, "visibility", it.visivel ? "visible" : "none");
    const base = { "-area": ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false], "-linha": ["!=", ["geometry-type"], "Point"],
      "-ponto": ["all", ["==", ["geometry-type"], "Point"], ["!", ["has", "ii"]]], "-icone": ["all", ["==", ["geometry-type"], "Point"], ["has", "ii"]] }[id.slice(it.id.length)];
    G.mapa.setFilter(id, filtroPasta ? ["all", base, filtroPasta] : base);
  }
  rotulos();
}
function ocultasComFilhas(it) {   // pasta oculta esconde as de dentro também
  const s = new Set(it.ocultas); let mudou = true;
  while (mudou) { mudou = false; it.pastas.forEach((p, i) => { if (!s.has(i) && s.has(p.pai)) { s.add(i); mudou = true; } }); }
  return [...s];
}
function enquadrar(it) {
  let a = [180, 90, -180, -90];
  const anda = (c) => { if (typeof c[0] === "number") { a = [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])]; } else c.forEach(anda); };
  it.fc.features.forEach((f) => anda(f.geometry.coordinates));
  if (a[0] <= a[2]) G.pararSeguir(), G.mapa.fitBounds([[a[0], a[1]], [a[2], a[3]]], { padding: 60, maxZoom: 17, duration: 600 });
}
// nomes dos pontos (como o Earth mostra os rótulos do KMZ), só de perto
const RT = new Map();
function rotulos() {
  const quero = new Map();
  if (G.mapa && G.mapa.getZoom() >= 14 && !G.navegando) {
    const b = G.mapa.getBounds();
    for (const it of itens) {
      if (!it.visivel) continue;
      const oc = new Set(ocultasComFilhas(it));
      for (const f of it.fc.features) {
        if (f.geometry.type !== "Point" || !f.properties.n || oc.has(f.properties.p)) continue;
        const [x, y] = f.geometry.coordinates;
        if (b.contains([x, y])) quero.set(it.id + ":" + x + "," + y, [x, y, f.properties.n]);
        if (quero.size > 150) break;
      }
    }
  }
  for (const [k, m] of RT) if (!quero.has(k)) { m.remove(); RT.delete(k); }
  for (const [k, [x, y, t]] of quero) if (!RT.has(k)) RT.set(k, new maplibregl.Marker({ element: el("div", "mlb pin", t), offset: [0, -18] }).setLngLat([x, y]).addTo(G.mapa));
}
G.carregarImportados = async () => {
  try { itens = await listarDB(); } catch { itens = []; }
  for (const it of itens) await mostrar(it);
  G.mapa.on("moveend", rotulos); rotulos();
};
// toque numa feição importada: nome, descrição e dados (mapa.js chama antes de selecionar o talhão)
G.toqueImportado = (e) => {
  const ids = itens.filter((it) => it.visivel).flatMap(camadasDe).filter((id) => G.mapa.getLayer(id));
  if (!ids.length) return false;
  const p = e.point, fs = G.mapa.queryRenderedFeatures([[p.x - 8, p.y - 8], [p.x + 8, p.y + 8]], { layers: ids });
  const f = fs.find((x) => x.geometry.type === "Point") || fs.find((x) => x.geometry.type !== "Polygon" && x.geometry.type !== "MultiPolygon") || fs[0];
  if (!f) return false;
  const pr = f.properties, x = typeof pr.x === "string" ? G.lerJSON(pr.x) || {} : pr.x || {};
  const caixa = $("#lista-conteudo"); caixa.replaceChildren(el("h4", "titulo", pr.n || "Feição importada"));
  const it = itens.find((i) => f.layer.id.startsWith(i.id));
  if (it) caixa.append(el("p", "suave", it.nome));
  if (pr.d) { const d = new DOMParser().parseFromString(pr.d, "text/html").body.textContent.trim(); if (d) caixa.append(el("p", "desc-imp", d)); }
  for (const [k, v] of Object.entries(x)) { if (v == null || v === "") continue; const li = el("div", "linha-kmz"); li.append(el("span", "r", k + ":"), el("span", "p"), el("span", "v", String(v))); caixa.append(li); }
  G.abrirPainel("#p-lista");
  return true;
};

// ================================================================ lista no painel Mapa (camadas)
G.montarImportados = () => {
  const caixa = $("#c-importados"); if (!caixa) return;
  caixa.replaceChildren();
  const bt = el("button", "botao primario largo", "＋ Importar arquivo"); bt.onclick = G.importarArquivo;
  caixa.append(bt, el("p", "dica", "KMZ, KML, Shapefile (.shp + .dbf + .prj ou .zip), GeoJSON, TopoJSON e JSON. Depois de escolher: importação padrão (igual ao original) ou avançada."));
  if (!itens.length) caixa.append(el("p", "suave", "Nenhum arquivo importado."));
  for (const it of itens) {
    const cab = el("div", "imp-item"), chk = el("button", "b-olho" + (it.visivel ? "" : " off"), it.visivel ? "👁" : "🚫");
    chk.title = "Mostrar / esconder";
    chk.onclick = () => { it.visivel = !it.visivel; aplicarVisibilidade(it); gravarDB(it); G.montarImportados(); };
    const nome = el("b", null, it.nome), n = el("small", "suave", `${it.fc.features.length} feições`);
    const tx = el("div"); tx.append(nome, n);
    const ver = el("button", "botao mini", "Ver"); ver.onclick = () => { G.fecharPainel(); enquadrar(it); };
    const ap = el("button", "botao mini", "🗑");
    ap.onclick = async () => {
      if (!(await G.confirmar(`Remover “${it.nome}”?`, "Sai só deste aparelho.", "Remover"))) return;
      for (const id of camadasDe(it)) if (G.mapa.getLayer(id)) G.mapa.removeLayer(id);
      if (G.mapa.getSource(it.id)) G.mapa.removeSource(it.id);
      itens = itens.filter((x) => x !== it); await apagarDB(it.id); rotulos(); G.montarImportados();
    };
    cab.append(chk, tx, ver, ap); caixa.append(cab);
    if (it.legenda?.length) {   // importação avançada: legenda das cores
      const lg = el("div", "imp-prev imp-leg");
      for (const k of it.legenda.slice(0, 12)) { const d = el("div", "imp-cl"), q = el("i"); q.style.background = k.c; d.append(q, el("span", null, k.t)); lg.append(d); }
      if (it.legenda.length > 12) lg.append(el("small", "suave", `+${it.legenda.length - 12} classes`));
      caixa.append(lg);
    }
    if (it.pastas.length) {      // árvore de pastas do KMZ, com liga/desliga
      const arv = el("div", "imp-pastas");
      const ramo = (pai, nivel) => it.pastas.forEach((p, i) => {
        if (p.pai !== pai) return;
        const l = el("label", "imp-pasta"); l.style.paddingLeft = (nivel * 16 + 4) + "px";
        const c = el("input"); c.type = "checkbox"; c.checked = !it.ocultas.includes(i);
        c.onchange = () => { it.ocultas = c.checked ? it.ocultas.filter((x) => x !== i) : [...it.ocultas, i]; aplicarVisibilidade(it); gravarDB(it); };
        l.append(c, el("span", null, "📁 " + p.nome)); arv.append(l); ramo(i, nivel + 1);
      });
      ramo(-1, 0); caixa.append(arv);
    }
  }
};
})();
