// GSI Maps — Rota (aba do cabeçalho para os pontos, painel recolhível com o resultado): estradas offline ou OSRM
// público com até 3 alternativas, prioridades, bloqueios, pedágios e o desvio de cidades do GSI Earth
// (funcoes/rotas/osrm.py e evitar.py, mesma lógica): manchas urbanas do IBGE da região vêm em dados/pub/urbanas.gz.
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el, pref = G.pref;
const OSRM = "https://router.project-osrm.org/route/v1/driving";
const CORES = { 1: ["#16c060"], 2: ["#16c060", "#ef4444"], 3: ["#16c060", "#ffab1a", "#ef4444"] };   // melhor, intermediária, pior
const COR_PONTO = { A: "#16a34a", B: "#dc2626", C: "#2563eb" };
const R = 6371008.8;

// ================================================================ OSRM (osrm.py) e prioridades
// Prioridades (chave menor = melhor): fast = tempo, penalizando trecho fora de rodovia (rua, terra); curv = curvas
// (trecho sinuoso conta o giro inteiro, conversão em ângulo reto conta pouco); eco = km; hwy = máximo em rodovia.
const REF = /^(?:BR|SP|MG|PR|MS|GO|RJ|SC|RS|BA|SPA|SPM|SPI|SPD|PRC|MGC|BRS?)[- ]?\d/i;
function fracRodovia(r) {
  if (r.fracRodovia != null) return r.fracRodovia;
  let rod = 0, tot = 0;
  for (const l of r.legs || []) for (const s of l.steps || []) { tot += s.distance || 0; if ((s.ref || "").trim() || REF.test(s.name || "")) rod += s.distance || 0; }
  return (r.fracRodovia = tot ? rod / tot : 0);
}
function curvas(r) {
  if (r._curv != null) return r._curv;
  const g = r.coords, P = 40, pts = [g[0]]; let falta = P;
  for (let i = 1; i < g.length; i++) {   // reamostra a cada 40 m
    let a = g[i - 1], d = G.dist(a, g[i]);
    while (d >= falta) { const t = falta / d; a = [a[0] + (g[i][0] - a[0]) * t, a[1] + (g[i][1] - a[1]) * t]; pts.push(a); d -= falta; falta = P; }
    falta -= d;
  }
  pts.push(g[g.length - 1]);
  let custo = 0, giro = 0, comp = 0;
  const fecha = () => { const a = Math.abs(giro); if (a >= 10) custo += comp <= 120 && a >= 55 && a <= 125 ? 20 : a; giro = 0; comp = 0; };
  for (let i = 2; i < pts.length; i++) {
    const d = ((G.rumo(pts[i - 1], pts[i]) - G.rumo(pts[i - 2], pts[i - 1]) + 540) % 360) - 180;
    if (Math.abs(d) < 4) { fecha(); continue; }
    if (giro && Math.sign(d) !== Math.sign(giro)) fecha();
    giro += d; comp += P;
  }
  fecha();
  return (r._curv = custo);
}
const CHAVES = {
  fast: (r) => r.duracao * (1 + 0.3 * (1 - fracRodovia(r))),
  curv: (r) => curvas(r) + r.duracao / 60 * 4,
  eco: (r) => r.distancia,
  hwy: (r) => r.duracao * (1 + 1.2 * (1 - fracRodovia(r))),
};
const chave = (perfil) => CHAVES[perfil] || CHAVES.fast;
function ordenar(rotas, perfil) { const k = chave(perfil); return rotas.slice().sort((a, b) => k(a) - k(b)); }
async function consultar(pontos, perfil, sinal) {   // sempre com passos (instruções da navegação, nomes e siglas das rodovias)
  const cam = pontos.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(";");
  const alt = pontos.length === 2 ? 3 : "false";
  const r = await fetch(`${OSRM}/${cam}?overview=full&geometries=geojson&steps=true&alternatives=${alt}`, { signal: sinal });
  const d = await r.json();
  if (d.code !== "Ok" || !d.routes?.length) throw new Error(d.code || "sem rota");
  const rotas = d.routes.map((x) => ({ distancia: x.distance, duracao: x.duration, coords: x.geometry.coordinates, pontos, legs: x.legs }));
  return ordenar(rotas, perfil).slice(0, 3);
}
G.consultarOSRM = consultar;

// ================================================================ evitar cidades (evitar.py)
const MANTER_MIN_M = 150, TOLERANCIA = 0.85, DENTRO_M = -150, CANDIDATOS_POR_CIDADE = 12, CANDIDATOS_TESTADOS = 16;
const DESVIO_MAX = 1.8, DESVIO_MIN_S = 25 * 60, ORCAMENTO_S = 25;
let URBANAS = null;
async function urbanas() {
  if (!URBANAS) {
    const d = await G.publico("urbanas");
    URBANAS = d.map(([nome, cont]) => ({ nome, cont, cx: [Math.min(...cont.map((p) => p[0])), Math.min(...cont.map((p) => p[1])), Math.max(...cont.map((p) => p[0])), Math.max(...cont.map((p) => p[1]))] }));
  }
  return URBANAS;
}
const xy = (lon, lat, lat0) => [lon * Math.PI / 180 * R * Math.cos(lat0 * Math.PI / 180), lat * Math.PI / 180 * R];
function cidade(nome, cont) {
  const lon = cont.reduce((s, p) => s + p[0], 0) / cont.length, lat = cont.reduce((s, p) => s + p[1], 0) / cont.length;
  const [cx, cy] = xy(lon, lat, lat);
  const pol = cont.map((p) => { const [x, y] = xy(p[0], p[1], lat); return [x - cx, y - cy]; });
  return { nome, lon, lat, cont, pol, rmax: Math.max(...pol.map(([x, y]) => Math.hypot(x, y))),
    caixa: [Math.min(...cont.map((p) => p[0])), Math.min(...cont.map((p) => p[1])), Math.max(...cont.map((p) => p[0])), Math.max(...cont.map((p) => p[1]))] };
}
async function cidadesLocais(pontos, folga = 0.25) {
  const urb = await urbanas();
  const lons = pontos.map((p) => p[0]), lats = pontos.map((p) => p[1]);
  const w = Math.min(...lons) - folga, s = Math.min(...lats) - folga, e = Math.max(...lons) + folga, n = Math.max(...lats) + folga;
  return urb.filter((u) => !(u.cx[2] < w || u.cx[0] > e || u.cx[3] < s || u.cx[1] > n)).map((u) => cidade(u.nome, u.cont));
}
function longe(coords, c, ate) {
  const [w, s, e, n] = c.caixa, dla = ate / R * 180 / Math.PI, dlo = dla / Math.max(0.1, Math.cos(c.lat * Math.PI / 180));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of coords) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  return x1 < w - dlo || x0 > e + dlo || y1 < s - dla || y0 > n + dla;
}
function distPS(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function cruza(a, b, c, d) { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return (o(a, b, c) > 0) !== (o(a, b, d) > 0) && (o(c, d, a) > 0) !== (o(c, d, b) > 0); }
function dentroPol(px, py, pol) { let d = false; for (let i = 0, j = pol.length - 1; i < pol.length; j = i++) { const [xi, yi] = pol[i], [xj, yj] = pol[j]; if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) d = !d; } return d; }
function locais(coords, c) { const [cx, cy] = xy(c.lon, c.lat, c.lat); return coords.map((p) => { const [x, y] = xy(p[0], p[1], c.lat); return [x - cx, y - cy]; }); }
function distanciaCidade(coords, c, ate = 50000) {
  if (!coords.length || longe(coords, c, ate)) return Infinity;
  let pts = locais(coords, c); if (pts.length === 1) pts = [pts[0], pts[0]];
  let melhor = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (distPS(0, 0, a[0], a[1], b[0], b[1]) > c.rmax + Math.min(ate, melhor)) continue;
    if (dentroPol(a[0], a[1], c.pol) || dentroPol(b[0], b[1], c.pol)) return 0;
    for (let k = 0; k < c.pol.length; k++) {
      const p = c.pol[k], q = c.pol[(k + 1) % c.pol.length];
      if (cruza(a, b, p, q)) return 0;
      melhor = Math.min(melhor, distPS(a[0], a[1], p[0], p[1], q[0], q[1]), distPS(b[0], b[1], p[0], p[1], q[0], q[1]), distPS(p[0], p[1], a[0], a[1], b[0], b[1]), distPS(q[0], q[1], a[0], a[1], b[0], b[1]));
    }
  }
  return melhor;
}
function metrosDentro(coords, c, lim) {
  if (!coords.length || longe(coords, c, Math.max(lim, 0))) return 0;
  const pts = locais(coords, c), ar = c.pol.map((p, k) => [p, c.pol[(k + 1) % c.pol.length]]);
  const perto = (x, y) => {
    if (Math.hypot(x, y) > c.rmax + Math.max(lim, 0)) return false;
    if (lim < 0) return dentroPol(x, y, c.pol) && ar.every(([p, q]) => distPS(x, y, p[0], p[1], q[0], q[1]) > -lim);
    return dentroPol(x, y, c.pol) || ar.some(([p, q]) => distPS(x, y, p[0], p[1], q[0], q[1]) < lim);
  };
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], comp = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.floor(comp / 100));
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; if (perto(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) total += comp / n; }
  }
  return total;
}
const limite = (m) => Math.max(MANTER_MIN_M, m * TOLERANCIA);
const kmTxt = (m) => (m / 1000).toFixed(1).replace(".", ",");
function pontoA(lon, lat, rumoG, d) {
  const la = lat * Math.PI / 180, dd = d / R, b = rumoG * Math.PI / 180;
  const la2 = Math.asin(Math.sin(la) * Math.cos(dd) + Math.cos(la) * Math.sin(dd) * Math.cos(b));
  const lo2 = lon * Math.PI / 180 + Math.atan2(Math.sin(b) * Math.sin(dd) * Math.cos(la), Math.cos(dd) - Math.sin(la) * Math.sin(la2));
  return [lo2 * 180 / Math.PI, la2 * 180 / Math.PI];
}
function invasoes(rota, cidades, manter, extremos) {
  const r = limite(manter);
  return cidades.filter((c) => !extremos.some((p) => distanciaCidade([p], c, r) < r) && distanciaCidade(rota.coords, c, r) < r);
}
function candidatos(c, manter, origem, destino) {
  const lim = Math.max(MANTER_MIN_M, manter), pts = [];
  for (const extra of [400, lim * 1.15 + 300, lim * 1.8 + 300])
    for (let k = 0; k < CANDIDATOS_POR_CIDADE; k++) {
      const ang = k * 2 * Math.PI / CANDIDATOS_POR_CIDADE, ux = Math.sin(ang), uy = Math.cos(ang);
      const borda = Math.max(...c.pol.map(([x, y]) => x * ux + y * uy));
      pts.push(pontoA(c.lon, c.lat, ang * 180 / Math.PI, borda + extra));
    }
  const custo = (p) => {
    const a = xy(origem[0], origem[1], c.lat), b = xy(p[0], p[1], c.lat), z = xy(destino[0], destino[1], c.lat);
    const reta = Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.hypot(b[0] - z[0], b[1] - z[1]);
    return [distanciaCidade([origem, p, destino], c, lim) >= lim * 0.5 ? 0 : 1, reta];
  };
  return pts.map((p) => [custo(p), p]).sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1]).slice(0, CANDIDATOS_TESTADOS).map((x) => x[1]);
}
function tirarVoltas(r) {
  const vistos = new Map(), saida = [];
  for (const p of r.coords) {
    const k = p[0].toFixed(5) + "," + p[1].toFixed(5), j = vistos.get(k);
    if (j != null) { for (const q of saida.slice(j + 1)) vistos.delete(q[0].toFixed(5) + "," + q[1].toFixed(5)); saida.length = j + 1; continue; }
    vistos.set(k, saida.length); saida.push(p);
  }
  if (saida.length === r.coords.length) return r;
  const f = G.comprimento(r.coords) > 0 ? G.comprimento(saida) / G.comprimento(r.coords) : 1;
  return { ...r, distancia: r.distancia * f, duracao: r.duracao * f, coords: saida };
}
const ordenarVias = (vias, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; return vias.slice().sort((p, q) => ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) - ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy)); };
const cmpPen = (p, q) => p[0] - q[0] || p[1] - q[1];
async function rotear(pontos, perfil, manter, parcial) {
  const inicio = performance.now();
  if (pontos.length === 3) {
    const [[r1], av1] = await rotear(pontos.slice(0, 2), perfil, manter);
    const [[r2], av2] = await rotear(pontos.slice(1), perfil, manter);
    return [[{ distancia: r1.distancia + r2.distancia, duracao: r1.duracao + r2.duracao, coords: r1.coords.concat(r2.coords.slice(1)),
      pontos: r1.pontos.concat(r2.pontos.slice(1)), legs: (r1.legs || []).concat(r2.legs || []) }], av1.concat(av2)];
  }
  const [rotas, cidades] = await Promise.all([consultar(pontos, perfil), cidadesLocais(pontos).catch(() => null)]);
  parcial?.(rotas);
  if (!cidades) return [rotas, ["Mostrei a rota normal: não consegui as áreas urbanas."]];
  if (!cidades.length) return [rotas, []];
  const lim = limite(manter);
  const validas = cidades.filter((c) => !pontos.some((p) => distanciaCidade([p], c, lim) < lim));
  const penalidade = (r) => [validas.reduce((s, c) => s + metrosDentro(r.coords, c, DENTRO_M), 0), validas.reduce((s, c) => s + metrosDentro(r.coords, c, lim), 0)];
  const limpas = rotas.filter((r) => { const p = penalidade(r); return p[0] === 0 && p[1] === 0; });
  if (limpas.length) return [limpas, []];
  const normal = rotas[0];
  let melhor = rotas.map((r) => [penalidade(r), r]).sort((a, b) => cmpPen(a[0], b[0]) || a[1].duracao - b[1].duracao)[0][1];
  let pen = penalidade(melhor), vias = [];
  for (let volta = 0; volta < 4; volta++) {
    if (pen[0] === 0 && pen[1] === 0) return [[melhor], []];
    if ((performance.now() - inicio) / 1000 > ORCAMENTO_S) break;
    const pend = invasoes(melhor, validas, manter, pontos);
    if (!pend.length) break;
    const c = pend.reduce((m, x) => (metrosDentro(melhor.coords, x, lim) > metrosDentro(melhor.coords, m, lim) ? x : m), pend[0]);
    const testar = async (cand) => {
      const seq = [pontos[0], ...ordenarVias(vias.concat([cand]), pontos[0], pontos[pontos.length - 1]), pontos[pontos.length - 1]];
      try {
        const r = tirarVoltas((await consultar(seq, perfil))[0]);
        if (r.duracao > Math.max(normal.duracao * DESVIO_MAX, normal.duracao + DESVIO_MIN_S)) return null;
        return [cand, r, penalidade(r)];
      } catch { return null; }
    };
    const ok = (await Promise.all(candidatos(c, manter, pontos[0], pontos[pontos.length - 1]).map(testar))).filter(Boolean);
    if (!ok.length) break;
    const [cand, r, p] = ok.sort((a, b) => cmpPen(a[2], b[2]) || a[1].duracao - b[1].duracao)[0];
    const afasta = p[0] <= pen[0] && p[1] < pen[1] - 300 && r.duracao - melhor.duracao <= 180;
    if (!(p[0] < pen[0] - 50 || afasta)) break;
    melhor = r; pen = p; vias = ordenarVias(vias.concat([cand]), pontos[0], pontos[pontos.length - 1]);
  }
  if (pen[0] === 0 && pen[1] === 0) return [[melhor], []];
  if (pen[0] === 0) {
    const perto = Math.min(...validas.map((x) => distanciaCidade(melhor.coords, x, lim)));
    return [[melhor], [`Não passa por dentro de nenhuma cidade, mas chega a ${kmTxt(perto)} km da borda (não deu para manter ${kmTxt(manter)} km).`]];
  }
  const dentro = validas.map((x) => [x.nome, metrosDentro(melhor.coords, x, DENTRO_M)]).filter((x) => x[1] > 0);
  const txt = dentro.map(([n, m]) => `${n} (${kmTxt(m)} km)`).join(", ") || invasoes(melhor, validas, manter, pontos).map((x) => x.nome).join(", ");
  if (dentro.every(([, m]) => m < 1000)) return [[melhor], [`Não há estrada por fora: a rota passa pela borda de ${txt}.`]];
  return [[melhor], [`Não achei estrada que contorne toda cidade: a rota ainda corta ${txt}.`]];
}
G.rotear = rotear;

// ================================================================ bloqueios e pedágios
// Bloqueio = círculo (centro, raio) por onde a rota não pode passar. Online: pontos de passagem em volta do círculo
// (como o desvio de cidades) e várias rotas testadas; ficam as que não tocam nenhum bloqueio. Pedágio = bloqueio
// pequeno em cada praça (dados/pub/pedagios.gz, OpenStreetMap), pois o OSRM público não aceita "evitar pedágio".
const RAIO_PEDAGIO = 120, VOLTAS_BLOQ = 6, MAX_BLOQ = 15;
let PEDAGIOS = null;
async function pedagios() { if (!PEDAGIOS) { try { PEDAGIOS = await G.publico("pedagios"); } catch { PEDAGIOS = []; } } return PEDAGIOS; }
G.pedagios = pedagios;
function tocaCirculo(coords, b) {
  const [cx, cy] = xy(b.c[0], b.c[1], b.c[1]); let ant = null;
  for (const p of coords) {
    const [x, y] = xy(p[0], p[1], b.c[1]), q = [x - cx, y - cy];
    if (ant ? distPS(0, 0, ant[0], ant[1], q[0], q[1]) < b.r : Math.hypot(q[0], q[1]) < b.r) return true;
    ant = q;
  }
  return false;
}
const bloqueiosNa = (r, blq) => blq.filter((b) => tocaCirculo(r.coords, b));
G.pedagiosNaRota = async (r) => bloqueiosNa(r, (await pedagios()).map((c) => ({ c, r: RAIO_PEDAGIO }))).length;
const mesma = (a, b) => Math.abs(a.distancia - b.distancia) < Math.max(150, a.distancia * 0.01) && Math.abs(a.duracao - b.duracao) < Math.max(30, a.duracao * 0.02);
async function desviarBloqueios(ps, o, blq, rotas, penCidade) {
  const A = ps[0], Z = ps[ps.length - 1], k = chave(o.perfil), achadas = rotas.slice();
  const todos = blq;
  const nota = (r) => [bloqueiosNa(r, blq).filter((b) => !b.ped).length, penCidade(r), bloqueiosNa(r, blq).length, k(r)];
  const cmp = (p, q) => { for (let i = 0; i < 4; i++) if (p[i] !== q[i]) return p[i] - q[i]; return 0; };
  let melhor = rotas.map((r) => [nota(r), r]).sort((p, q) => cmp(p[0], q[0]))[0][1], vias = ps.slice(1, -1);
  const tempoMax = rotas[0].duracao * 2.5 + 30 * 60;
  for (let volta = 0; volta < VOLTAS_BLOQ; volta++) {
    const pend = bloqueiosNa(melhor, blq).sort((p, q) => (p.ped ? 1 : 0) - (q.ped ? 1 : 0));
    if (!pend.length) break;
    const b = pend[0], reta = (p) => G.dist(A, p) + G.dist(p, Z);
    let res = [];
    for (const extra of (b.ped ? [350, b.r + 900] : [350, b.r + 900, b.r * 2 + 2500, b.r * 3 + 5000])) {   // anéis cada vez mais longe até achar volta
      const cands = [];
      for (let a = 0; a < 360; a += 30) cands.push(pontoA(b.c[0], b.c[1], a, b.r + extra));
      const testar = cands.filter((p) => !blq.some((x) => G.dist(p, x.c) < x.r + 80)).sort((p, q) => reta(p) - reta(q)).slice(0, 8);
      const lote = (await Promise.all(testar.map(async (cand) => {
        try { const r = tirarVoltas((await consultar([A, ...ordenarVias(vias.concat([cand]), A, Z), Z], o.perfil))[0]); return r.duracao > tempoMax ? null : [cand, r]; }
        catch { return null; }
      }))).filter(Boolean);
      res = res.concat(lote);
      if (lote.some(([, r]) => !bloqueiosNa(r, [b]).length)) break;
    }
    if (!res.length) break;
    for (const [, r] of res) if (!achadas.some((x) => mesma(x, r))) achadas.push(r);
    const [cand, r] = res.map(([c, r]) => [c, r, nota(r)]).sort((p, q) => cmp(p[2], q[2]))[0];
    if (bloqueiosNa(r, [b]).length) { if (b.ped) { blq = blq.filter((x) => x !== b); continue; } break; }   // sem volta por esse
    melhor = r; vias = ordenarVias(vias.concat([cand]), A, Z);
  }
  const livres = achadas.filter((r) => !bloqueiosNa(r, todos).filter((b) => !b.ped).length).map((r) => [nota(r), r]).sort((p, q) => cmp(p[0], q[0])).map((x) => x[1]);
  const avisos = [];
  if (!livres.length) return [[melhor], ["Não achei caminho que contorne todos os bloqueios: a rota ainda passa por um deles."]];
  const ped = bloqueiosNa(livres[0], todos).filter((b) => b.ped).length;
  if (ped) avisos.push(`Não há caminho razoável sem pedágio: a rota passa por ${ped} praça${ped > 1 ? "s" : ""}.`);
  return [livres.slice(0, 3), avisos];
}

// rotas para os pontos. opc = { perfil, evitar, folga (km), pedagio, bloqueios: [{ c, r }], fonte: offline|online }
// Estradas offline primeiro (quando escolhidas e publicadas), o OSRM online como reserva; sem internet, de novo as
// offline com tolerância maior. Devolve [rotas, avisos].
G.calcularRotas = async (ps, opc = {}, parcial) => {
  const o = { perfil: "fast", evitar: false, folga: 1.5, pedagio: false, bloqueios: [], fonte: "offline", ...opc };
  const avisos = [], blqUser = o.bloqueios.filter((b) => !ps.some((p) => G.dist(p, b.c) < b.r));
  if (blqUser.length < o.bloqueios.length) avisos.push("Um bloqueio cobre o ponto de saída ou de chegada: ignorei esse bloqueio.");
  const off = (maxM) => G.rotaPropria?.(ps, maxM, { perfil: o.perfil, semPedagio: o.pedagio, bloqueios: blqUser });
  if (o.fonte === "offline" && G.temEstradas?.()) {
    const r = off(600);
    if (r) return [[r], ["Rota pelas estradas offline."].concat(avisos)];
    avisos.push("As estradas offline não ligam esses pontos: usei as estradas online.");
  }
  try {
    let [rotas, av] = o.evitar ? await rotear(ps, o.perfil, o.folga * 1000, parcial) : [await consultar(ps, o.perfil), []];
    avisos.push(...av);
    let blq = blqUser.slice();
    if (o.pedagio) {
      const xs = rotas.flatMap((r) => r.coords.map((p) => p[0])), ys = rotas.flatMap((r) => r.coords.map((p) => p[1]));
      const [w, s, e, n] = [Math.min(...xs) - 0.05, Math.min(...ys) - 0.05, Math.max(...xs) + 0.05, Math.max(...ys) + 0.05];
      blq = blq.concat((await pedagios()).filter((p) => p[0] > w && p[0] < e && p[1] > s && p[1] < n).map((c) => ({ c, r: RAIO_PEDAGIO, ped: true })));
    }
    if (blq.length) {
      const livres = rotas.filter((r) => !bloqueiosNa(r, blq).length);
      if (livres.length) rotas = livres;
      else {
        parcial?.(rotas);
        let penCidade = () => 0;
        if (o.evitar) {
          const lim = limite(o.folga * 1000), cid = (await cidadesLocais(ps).catch(() => [])).filter((c) => !ps.some((p) => distanciaCidade([p], c, lim) < lim));
          penCidade = (r) => (r._pc ??= cid.reduce((t, c) => t + metrosDentro(r.coords, c, DENTRO_M), 0));
        }
        const [rs, av2] = await desviarBloqueios(ps, o, blq, rotas, penCidade);
        rotas = rs; avisos.push(...av2);
      }
    }
    return [rotas, avisos];
  } catch (e) {
    const r = off(5000);
    if (r) return [[r], ["Sem internet: rota pelas estradas offline."]];
    throw new Error(navigator.onLine === false ? "sem internet" : e.message);
  }
};
G.urlGoogle = (r) => {
  const g = r.coords, k = Math.min(8, Math.floor(g.length / 30)), via = Array.from({ length: k }, (_, i) => g[Math.floor((i + 1) * g.length / (k + 1))]);
  let s = `https://www.google.com/maps/dir/?api=1&origin=${g[0][1].toFixed(6)},${g[0][0].toFixed(6)}&destination=${g[g.length - 1][1].toFixed(6)},${g[g.length - 1][0].toFixed(6)}&travelmode=driving`;
  if (via.length) s += "&waypoints=" + encodeURIComponent(via.map((p) => `${p[1].toFixed(6)},${p[0].toFixed(6)}`).join("|"));
  return s;
};
G.abrirGoogle = (r) => window.open(G.urlGoogle(r), "_blank");

// ================================================================ aba Rota (só os pontos e as opções) + painel da rota
let n = 2, pontos = { A: null, B: null, C: null }, nomes = { A: "", B: "", C: "" }, marcando = null, pinos = {};
let rotas = [], escolhida = 0, calcId = 0, bloqueios = [], recolhido = false, avisoAtual = "";
const ordem = () => (n === 3 ? ["A", "B", "C"] : ["A", "B"]);
const fonte = () => (G.temEstradas?.() ? pref.fonte || "offline" : "online");
G.opcRota = () => ({ perfil: pref.perfil, evitar: !!pref.evitar, folga: pref.folga, pedagio: !!pref.pedagio, fonte: fonte(), bloqueios: bloqueios.map((b) => ({ c: b.c, r: b.r })) });
function montarPontos() {
  const caixa = $("#r-pontos"), ul = $("#r-sugestoes"); ul.hidden = true; caixa.after(ul); caixa.replaceChildren();
  ordem().forEach((k, i) => {
    const linha = el("div", "ponto-rota");
    const letra = el("span", "letra", k); letra.style.background = COR_PONTO[k];
    const campo = el("input", "campo-txt"); campo.placeholder = "Fazenda, cidade, lugar ou coordenada"; campo.value = nomes[k]; campo.autocomplete = "off"; campo.enterKeyHint = "search";
    campo.oninput = () => { nomes[k] = campo.value; pontos[k] = null; atualizarPino(k); sugerir(k, campo); };
    campo.onfocus = () => sugerir(k, campo);
    campo.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); sugerir(k, campo, true); } };   // Enter: procura lugares na internet
    const gps = el("button", "b-icone"); gps.title = "Minha localização";
    gps.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 8a4 4 0 100 8 4 4 0 000-8zm9 3h-2.1A7 7 0 0013 5.1V3h-2v2.1A7 7 0 005.1 11H3v2h2.1a7 7 0 005.9 5.9V21h2v-2.1a7 7 0 005.9-5.9H21v-2z"/></svg>';
    gps.onclick = () => usarMinhaPosicao(k);
    const pin = el("button", "b-icone" + (marcando === k ? " ativo" : "")); pin.title = "Marcar no mapa";
    pin.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 00-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6.5a2.5 2.5 0 010 5z"/></svg>';
    pin.onclick = () => marcarNoMapa(k);
    linha.append(letra, campo, gps, pin); caixa.append(linha);
    if (i === 0) { const t = el("button", "trocar", "⇅ inverter"); t.onclick = trocar; caixa.append(t); }
  });
}
function sugerir(k, campo, naInternet) {
  const ul = $("#r-sugestoes"); ul.replaceChildren();
  const q = campo.value.trim();
  const add = (t, s, fn) => { const li = el("li"); li.append(el("b", null, t)); if (s) li.append(el("small", null, s)); li.onclick = () => { fn?.(); ul.hidden = true; }; ul.append(li); return li; };
  if (!q) add("📍 Minha localização", "", () => usarMinhaPosicao(k));
  const c = G.coordDe(q);
  if (c) add(`${c[1]}, ${c[0]}`, "Coordenada", () => definir(k, c, `${c[1].toFixed(5)}, ${c[0].toFixed(5)}`));
  for (const km of G.buscarKm?.(q) || []) add("KM " + km.n, "Marco de quilômetro", () => definir(k, [km.x, km.y], "KM " + km.n));
  for (const ci of G.buscarCidades(q, 5)) add(ci.t, "Cidade", () => definir(k, [ci.x, ci.y], ci.t));
  for (const l of G.buscarMeusLugares?.(q, 5) || []) add(l.nome, l.tipo === "medida" ? "Minha medição" : "Meu desenho", () => definir(k, l.c, l.nome));
  if (q) for (const f of G.buscarFazendas(q, 8)) add(G.nomeFazenda(f), "Fazenda", () => definir(k, [(f.bbox[0] + f.bbox[2]) / 2, (f.bbox[1] + f.bbox[3]) / 2], G.nomeFazenda(f)));
  if (!c && q.length >= 3) {   // endereços e lugares de todo o Brasil (Nominatim): só ao pedir, a política dele proíbe autocompletar
    if (!naInternet) { const li = add(`🔎 Procurar “${q}” em endereços e lugares`, "precisa de internet", null); li.onclick = () => sugerir(k, campo, true); }
    else {
      const li = add("Procurando lugares…", "", null); li.onclick = null;
      G.buscarLugares(q).then((ls) => {
        if (campo.value.trim() !== q || !li.isConnected) return;
        li.remove();
        for (const l of ls) add(l.nome.split(",").slice(0, 2).join(","), l.nome.split(",").slice(2, 5).join(",").trim(), () => definir(k, [l.x, l.y], l.nome.split(",")[0]));
        if (!ls.length) add("Nenhum lugar encontrado.", "", null).onclick = null;
      }).catch(() => { if (li.isConnected) li.querySelector("b").textContent = "Sem internet para buscar lugares."; });
    }
  }
  ul.hidden = !ul.children.length;
  const linha = campo.closest(".ponto-rota"); linha.after(ul);
}
function definir(k, p, nome) { pontos[k] = p; nomes[k] = nome; atualizarPino(k); montarPontos(); $("#r-sugestoes").hidden = true; }
function usarMinhaPosicao(k, depois) {
  if (G.pos) { definir(k, [G.pos.x, G.pos.y], "Minha localização"); depois?.(); return; }
  G.iniciarGPS(false); G.aviso("Aguardando sua localização…");
  const fn = (p) => { G.ouvintesPos.splice(G.ouvintesPos.indexOf(fn), 1); definir(k, [p.x, p.y], "Minha localização"); depois?.(); };
  G.ouvintesPos.push(fn);
}
function marcarNoMapa(k) {
  marcando = k; G.fecharAba(); G.aviso(`Toque no mapa para marcar o ponto ${k}.`);
  G.modoClique = (ll) => {
    G.modoClique = null; marcando = null;
    const f = G.talhaoEm(ll.lng, ll.lat, true);
    definir(k, [ll.lng, ll.lat], f ? G.tituloTalhao(f.layer).titulo : `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`);
    G.abrirAba("rota");
  };
}
function atualizarPino(k) {
  pinos[k]?.remove(); delete pinos[k];
  if (!pontos[k] || nomes[k] === "Minha localização") return;   // o ponto azul já marca
  const d = el("div", "pino"); d.style.background = COR_PONTO[k]; d.append(el("b", null, k));
  pinos[k] = new maplibregl.Marker({ element: d, anchor: "bottom-left", offset: [-4, 4] }).setLngLat(pontos[k]).addTo(G.mapa);
}
function trocar() {
  const [a, z] = [ordem()[0], ordem()[ordem().length - 1]];
  [pontos[a], pontos[z]] = [pontos[z], pontos[a]]; [nomes[a], nomes[z]] = [nomes[z], nomes[a]];
  atualizarPino(a); atualizarPino(z); montarPontos();
}
G.$$("#painel-aba .segmento[data-n]").forEach((b) => (b.onclick = () => {
  n = +b.dataset.n; G.$$("#painel-aba .segmento[data-n]").forEach((x) => x.classList.toggle("sel", x === b));
  if (n === 2) { if (pontos.C) { pontos.B = pontos.C; nomes.B = nomes.C; } pontos.C = null; nomes.C = ""; atualizarPino("B"); atualizarPino("C"); }
  montarPontos();
}));

// opções: as mesmas na aba e no painel da rota; mudar uma com rota na tela recalcula
function sincronizarOpcoes() {
  $("#r-perfil").value = $("#rr-perfil").value = pref.perfil;
  $("#r-evitar").checked = !!pref.evitar; $("#r-linha-folga").hidden = !pref.evitar; $("#r-folga").value = pref.folga;
  $("#r-pedagio").checked = !!pref.pedagio;
  $("#rr-evitar").classList.toggle("sel", !!pref.evitar); $("#rr-pedagio").classList.toggle("sel", !!pref.pedagio);
  $("#rr-mais-txt").textContent = [{ fast: "Mais rápida", curv: "Menos curvas", eco: "Mais curta", hwy: "Priorizar rodovias" }[pref.perfil],
    pref.evitar && "sem cidades", pref.pedagio && "sem pedágio", G.temEstradas?.() ? (fonte() === "offline" ? "offline" : "online") : ""].filter(Boolean).join(" · ");
  const tem = !!G.temEstradas?.();
  for (const c of ["#r-fonte", "#rr-fonte"]) G.$$(c + " .segmento").forEach((b) => {
    b.classList.toggle("sel", b.dataset.fonte === fonte());
    if (b.dataset.fonte === "offline") { b.disabled = !tem; b.textContent = tem ? "Estradas offline" : "Offline (em breve)"; }
  });
}
G.sincronizarOpcoesRota = sincronizarOpcoes;
let pendente = false;
function marcarPendente(sim = true) {
  pendente = sim && rotas.length > 0;
  const b = $("#rr-navegar"); b.classList.toggle("pulsar", pendente);
  b.innerHTML = pendente ? "↻&nbsp; Atualizar rota" : "➜&nbsp; Iniciar navegação";
  if (pendente) { G.aviso("Calcule a rota novamente!", 3500); $("#rr-aviso").textContent = "Calcule a rota novamente: toque em Atualizar rota."; $("#rr-aviso").hidden = false; }
}
const mudou = () => { G.salvarPref(); sincronizarOpcoes(); if (rotas.length && !G.navegando) marcarPendente(); };
$("#r-perfil").onchange = () => { pref.perfil = $("#r-perfil").value; G.salvarPref(); sincronizarOpcoes(); };
$("#rr-perfil").onchange = () => { pref.perfil = $("#rr-perfil").value; mudou(); };
$("#r-evitar").onchange = () => { pref.evitar = $("#r-evitar").checked; G.salvarPref(); sincronizarOpcoes(); };
$("#r-pedagio").onchange = () => { pref.pedagio = $("#r-pedagio").checked; G.salvarPref(); sincronizarOpcoes(); };
$("#rr-evitar").onclick = () => { pref.evitar = !pref.evitar; mudou(); };
$("#rr-pedagio").onclick = () => { pref.pedagio = !pref.pedagio; mudou(); };
$("#r-folga").onchange = () => { pref.folga = Math.max(0, +$("#r-folga").value || 0); G.salvarPref(); };
for (const c of ["#r-fonte", "#rr-fonte"]) G.$$(c + " .segmento").forEach((b) => (b.onclick = () => {
  pref.fonte = b.dataset.fonte; if (c === "#rr-fonte") mudou(); else { G.salvarPref(); sincronizarOpcoes(); }
}));
sincronizarOpcoes();

function avisar(t) {
  avisoAtual = t || "";
  $("#r-aviso").textContent = avisoAtual; $("#r-aviso").hidden = !avisoAtual || !!rotas.length;
  $("#rr-aviso").textContent = avisoAtual; $("#rr-aviso").hidden = !avisoAtual;
}
async function calcular() {
  const ps = ordem().map((k) => pontos[k]);
  if (ps.some((p) => !p)) { G.abrirAba("rota"); return avisar("Escolha os pontos (fazenda da lista, coordenada, minha localização ou marque no mapa)."); }
  const id = ++calcId; avisar(""); marcarPendente(false);
  G.fecharAba(); mostrarPainel(true);
  $("#rr-resumo").textContent = pref.evitar || bloqueios.length || pref.pedagio ? "Calculando e desviando…" : "Calculando…";
  $("#rr-navegar").disabled = true; document.body.classList.add("calculando-rota");
  try {
    const [rs, avisos] = await G.calcularRotas(ps, G.opcRota(), (parc) => { if (id === calcId) { rotas = parc; escolhida = 0; mostrarRotas(true); } });
    if (id !== calcId) return;
    rotas = rs; escolhida = 0; mostrarRotas(true); avisar(avisos.join(" "));
  } catch (e) {
    if (id !== calcId) return;
    $("#rr-resumo").textContent = "Sem rota";
    avisar(e.message === "sem internet" ? "Sem internet e sem estrada offline ligando os pontos." : "Não consegui calcular a rota (" + e.message + ").");
  } finally { if (id === calcId) { $("#rr-navegar").disabled = !rotas.length; document.body.classList.remove("calculando-rota"); } }
}
$("#r-calc").onclick = calcular;
const tituloOpcao = (i) => (i === 0 ? ({ fast: "Mais rápida", curv: "Menos curvas", eco: "Mais curta", hwy: "Mais rodovia" }[pref.perfil] || "Melhor opção") : "Alternativa " + i);
function mostrarRotas(enquadrar) {
  const cores = CORES[Math.min(3, rotas.length)] || CORES[1];
  G.dados("rota", { type: "FeatureCollection", features: rotas.map((r, i) => ({ type: "Feature", geometry: { type: "LineString", coordinates: r.coords },
    properties: { cor: i === escolhida ? "#16c060" : cores[Math.max(1, i)] || "#ffab1a", sel: i === escolhida } })) });
  const caixa = $("#rr-opcoes"); caixa.replaceChildren();
  rotas.forEach((r, i) => {
    const b = el("button", "rota-opcao" + (i === escolhida ? " sel" : "")); b.style.borderLeftColor = i === escolhida ? "#16c060" : cores[Math.max(1, i)] || "#ffab1a";
    b.append(document.createTextNode(`${G.km(r.distancia)}  ·  ≈ ${G.minutos(r.duracao)}`));
    const sub = el("small", null, tituloOpcao(i) + (r.propria ? " · estradas offline" : "")); b.append(sub);
    if (!r.propria) G.pedagiosNaRota(r).then((k) => { if (k) sub.textContent += ` · ${k} pedágio${k > 1 ? "s" : ""}`; });
    b.onclick = () => { escolhida = i; mostrarRotas(); };
    caixa.append(b);
  });
  const r = rotas[escolhida];
  $("#rr-resumo").textContent = r ? `${G.km(r.distancia)} · ${G.minutos(r.duracao)}` : "";
  $("#rr-pilula-txt").textContent = r ? `${G.km(r.distancia)} · ${G.minutos(r.duracao)}` : "Rota";
  $("#rr-navegar").disabled = !r;
  if (enquadrar && r) enquadrarRota();
}
function enquadrarRota() {
  if (!G.navegando) G.pararSeguir();
  const cs = rotas.flatMap((r) => r.coords), xs = cs.map((p) => p[0]), ys = cs.map((p) => p[1]);
  const painel = $("#rota-res"), baixo = recolhido || painel.hidden ? 90 : Math.min(innerHeight * 0.55, painel.offsetHeight + 90);
  G.mapa.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 80, bottom: baixo, left: 36, right: 70 }, pitch: 0, bearing: 0, duration: 600 });
}
function mostrarPainel(abrir) {
  if (!abrir) { $("#rota-res").hidden = true; $("#rr-pilula").hidden = true; document.body.classList.remove("com-rota"); return; }
  if (G.painelAberto) G.fecharPainel(true);
  document.body.classList.add("com-rota");
  $("#rota-res").hidden = recolhido; $("#rr-pilula").hidden = !recolhido;
}
function recolher(sim) { recolhido = sim; mostrarPainel(true); if (rotas.length) enquadrarRota(); }
G.recolhivel($("#rr-mais-bt"), $("#rr-mais"));
$("#rr-recolher").onclick = () => recolher(true);
$("#rr-pilula").onclick = () => recolher(false);
$("#rr-fechar").onclick = () => G.limparRota();
$("#rr-limpar").onclick = () => G.limparRota();
$("#rr-editar").onclick = () => { G.abrirAba("rota"); };
$("#rr-compartilhar").onclick = async () => {
  const r = rotas[escolhida]; if (!r) return;
  const url = G.urlGoogle(r), destino = nomes[ordem()[ordem().length - 1]];
  if (navigator.share) { try { await navigator.share({ title: "Rota" + (destino ? " até " + destino : ""), text: `${G.km(r.distancia)} · ≈ ${G.minutos(r.duracao)}`, url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  window.open(url, "_blank");
};
$("#rr-navegar").onclick = () => { if (pendente) return calcular(); const r = rotas[escolhida]; if (r) { mostrarPainel(false); G.iniciarNavegacao(r, nomes[ordem()[ordem().length - 1]]); } };
G.rotaEscolhida = () => rotas[escolhida];
G.temRota = () => rotas.length > 0;
G.limparRota = () => {
  calcId++; rotas = []; G.dados("rota"); $("#rr-opcoes").replaceChildren(); avisar(""); recolhido = false; mostrarPainel(false); marcarPendente(false);
  for (const k of "ABC") { pontos[k] = null; nomes[k] = ""; atualizarPino(k); }
  limparBloqueios(); montarPontos();
};
G.voltouDaNavegacao = () => { if (rotas.length) mostrarPainel(true); };

// ---------------------------------------------------------------- bloqueios (botão ao lado do Limpar)
const circulo = (c, r) => { const anel = []; for (let a = 0; a <= 360; a += 10) anel.push(pontoA(c[0], c[1], a, r)); return anel; };
function desenharBloqueios() {
  G.dados("bloqueio", { type: "FeatureCollection", features: bloqueios.map((b) => ({ type: "Feature", geometry: { type: "Polygon", coordinates: [circulo(b.c, b.r)] }, properties: {} })) });
  const txt = !bloqueios.length ? "" : (bloqueios.length === 1 ? "1 bloqueio" : bloqueios.length + " bloqueios") + ` (máx. ${MAX_BLOQ})`;
  $("#rr-bloq").hidden = !bloqueios.length; $("#rr-bloq-n").textContent = txt; $("#r-bloq-n").textContent = txt;
  $("#r-bloquear").disabled = bloqueios.length >= MAX_BLOQ;
}
function limparBloqueios() { for (const b of bloqueios) b.m.remove(); bloqueios = []; desenharBloqueios(); }
function addBloqueio(c, raio) {
  const d = el("div", "bloq-pino"); d.title = "Bloqueio";
  const b = { c, r: raio, m: null };
  d.onclick = async (ev) => {
    ev.stopPropagation();
    if (await G.confirmar("Remover este bloqueio?", `Raio de ${G.num(b.r)} m. A rota volta a poder passar por ali.`, "Remover", "Manter")) {
      b.m.remove(); bloqueios = bloqueios.filter((x) => x !== b); desenharBloqueios(); marcarPendente();
    }
  };
  b.m = new maplibregl.Marker({ element: d }).setLngLat(c).addTo(G.mapa);
  bloqueios.push(b); desenharBloqueios();
}
// lista dos bloqueios: ver ou remover um, ou remover todos
function listaBloqueios() {
  const fundo = el("div", "dlg-fundo"), caixa = el("div", "dlg lista-bloq");
  const fechar = () => fundo.remove();
  const montar = () => {
    caixa.replaceChildren(el("b", "dlg-tit", `Bloqueios (${bloqueios.length} de ${MAX_BLOQ})`));
    bloqueios.forEach((b, i) => {
      const lin = el("div", "bloq-item"), ver = el("button", "botao", "Ver"), rem = el("button", "botao", "Remover");
      lin.append(el("i", "bloq-ic"), el("span", null, `Bloqueio ${i + 1} · raio ${G.num(b.r)} m`), ver, rem);
      ver.onclick = () => { fechar(); G.pararSeguir(); G.mapa.flyTo({ center: b.c, zoom: Math.max(G.mapa.getZoom(), 13.5) }); };
      rem.onclick = () => { b.m.remove(); bloqueios = bloqueios.filter((x) => x !== b); desenharBloqueios(); marcarPendente(); if (bloqueios.length) montar(); else fechar(); };
      caixa.append(lin);
    });
    const linha = el("div", "dlg-bts"), todos = el("button", "botao", "Remover todos"), ok = el("button", "botao primario", "Fechar");
    todos.onclick = () => { limparBloqueios(); marcarPendente(); fechar(); };
    ok.onclick = fechar; linha.append(todos, ok); caixa.append(linha);
  };
  montar(); fundo.append(caixa); fundo.onclick = (e) => { if (e.target === fundo) fechar(); };
  document.body.append(fundo);
}
$("#rr-bloq-limpar").onclick = listaBloqueios;
// raio dos próximos bloqueios: configurável (aba Rota e Opções do painel), sem perguntar a cada toque
G.$$(".i-raio").forEach((i) => {
  i.value = pref.raioBloq || 500;
  i.onchange = () => { pref.raioBloq = Math.round(Math.max(50, Math.min(20000, +i.value || 500))); G.salvarPref(); G.$$(".i-raio").forEach((x) => (x.value = pref.raioBloq)); };
});
// Bloquear: pede o raio, depois um toque no mapa marca o centro. Até MAX_BLOQ por rota.
let marcandoBloq = false;
function modoBloqueio(sim, daAba) {
  marcandoBloq = false; $("#b-bloqueio").classList.remove("ativo");
  if (G.modoClique?.bloq) G.modoClique = null;
  if (!sim) return;
  if (bloqueios.length >= MAX_BLOQ) return G.aviso(`Até ${MAX_BLOQ} bloqueios por rota. Remova algum em “bloqueios” no painel da rota.`);
  const raio = Math.max(50, +pref.raioBloq || 500);
  if (daAba) G.fecharAba();
  marcandoBloq = true; $("#b-bloqueio").classList.add("ativo");
  G.aviso(`Toque no mapa onde a rota não pode passar (raio de ${G.num(raio)} m).`, 6000);
  const fn = (ll) => {
    modoBloqueio(false); addBloqueio([ll.lng, ll.lat], raio);
    if (rotas.length) { mostrarPainel(true); marcarPendente(); } else if (daAba) G.abrirAba("rota");
  };
  fn.bloq = true; G.modoClique = fn;
}
$("#b-bloqueio").onclick = () => modoBloqueio(!marcandoBloq);
$("#r-bloquear").onclick = () => modoBloqueio(true, true);
// para o tour: rota de exemplo e bloqueio sem toque
G.rotaDemo = (pA, nA, pB, nB) => { G.limparRota(); if (n !== 2) $("#painel-aba .segmento[data-n='2']").click(); definir("A", pA, nA); definir("B", pB, nB); };
G.bloqueioDemo = (c) => { addBloqueio(c, Math.max(50, +pref.raioBloq || 500)); marcarPendente(); };
setInterval(() => { $("#b-bloqueio").hidden = G.navegando || !rotas.length; }, 500);

// ================================================================ Como chegar: daqui (GPS) até o ponto, no mesmo painel
G.comoChegar = (destino, nome) => {
  G.fecharAba(); G.fecharLista?.(); if (G.painelAberto) G.fecharPainel(true);
  rotas = []; G.dados("rota");
  if (n !== 2) $("#painel-aba .segmento[data-n='2']").click();
  definir("B", destino, nome || "Destino");
  recolhido = false; mostrarPainel(true);
  $("#rr-opcoes").replaceChildren(); avisar(""); $("#rr-resumo").textContent = G.pos ? "Calculando…" : "Aguardando sua localização…";
  usarMinhaPosicao("A", () => calcular());
};
document.addEventListener("gsi-aba", (e) => { if (e.detail === "rota") { montarPontos(); sincronizarOpcoes(); } });
})();
