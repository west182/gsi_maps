// GSI Maps — roteamento pelas estradas próprias (dados/pub/estradas.gz, gerado pelo publicar.py a partir da pasta
// "estradas" do GSI Maps). Funciona sem internet. Colunas usadas: tipo (código), vel, nome, sentido e pedágio.
// Prioridades: fast (tempo, penaliza terra/rua), eco (metros), hwy (fica em pista/rodovia), curv (evita trecho sinuoso).
// Bloqueios (círculos) e pedágios tiram trechos do grafo. Sem estradas ou ponto longe delas: rotas.js usa o OSRM.
"use strict";
(() => {
const G = window.G;
const VEL_PADRAO = 35, VEL_ACESSO = 12, CEL = 0.01;   // km/h; acesso = trecho fora da estrada até o 1º nó
// tipo: 0 sem tipo, 1 pista, 2 rodovia, 3 trevo/alça, 4 rua, 5 estrada de terra, 6 carreador
const VEL_TIPO = [VEL_PADRAO, 90, 70, 40, 30, 40, 25];
const FATOR = {
  fast: [1, 1, 1, 1.05, 1.35, 1.25, 1.45],
  hwy: [1.3, 0.7, 0.75, 0.85, 1.8, 1.7, 2],
};

let grafo = null;   // { xy: [x0,y0,...], adj: [[viz, metros, seg_por_m, tipo, nome, pedagio, sinuosidade], ...], grade, nomes, vmax }
G.temEstradas = () => !!grafo;
G.carregarEstradas = async () => {
  try {
    const d = await G.publico("estradas");
    G.adicionarEstradasOff?.({ type: "FeatureCollection", features: d.l.map((v, n) => {   // desenho no mapa (Mapa > Estradas offline)
      const c = []; let X = 0, Y = 0; for (let i = 0; i < v.length; i += 2) { X += v[i]; Y += v[i + 1]; c.push([X / 1e5, Y / 1e5]); }
      return { type: "Feature", properties: { t: d.t?.[n] || 0 }, geometry: { type: "LineString", coordinates: c } };
    }) });
    const ids = new Map(), xy = [], adj = [];
    let vmax = 0;
    const no = (X, Y) => { const k = X + "," + Y; let i = ids.get(k); if (i == null) { i = xy.length / 2; ids.set(k, i); xy.push(X / 1e5, Y / 1e5); adj.push([]); } return i; };
    d.l.forEach((v, n) => {
      const tipo = d.t?.[n] || 0, vel = d.v?.[n] > 0 ? d.v[n] : VEL_TIPO[tipo] || VEL_PADRAO, spm = 3.6 / vel;
      const sent = d.s?.[n] || 0, nome = d.n?.[n] || 0, ped = d.p?.[n] || 0;
      vmax = Math.max(vmax, vel);
      const nos = []; let X = 0, Y = 0;
      for (let i = 0; i < v.length; i += 2) { X += v[i]; Y += v[i + 1]; const k = no(X, Y); if (nos[nos.length - 1] !== k) nos.push(k); }
      if (nos.length < 2) return;
      const p = (k) => [xy[k * 2], xy[k * 2 + 1]];
      let comp = 0; for (let i = 1; i < nos.length; i++) comp += G.dist(p(nos[i - 1]), p(nos[i]));
      const sin = Math.min(3, comp / Math.max(1, G.dist(p(nos[0]), p(nos[nos.length - 1]))));   // 1 = reta
      for (let i = 1; i < nos.length; i++) {
        const a = nos[i - 1], b = nos[i], m = G.dist(p(a), p(b));
        if (sent >= 0) adj[a].push([b, m, spm, tipo, nome, ped, sin]);
        if (sent <= 0) adj[b].push([a, m, spm, tipo, nome, ped, sin]);
      }
    });
    const grade = new Map();
    for (let i = 0; i < xy.length / 2; i++) { const c = Math.floor(xy[i * 2] / CEL) + ":" + Math.floor(xy[i * 2 + 1] / CEL); (grade.get(c) || grade.set(c, []).get(c)).push(i); }
    grafo = { xy, adj, grade, nomes: d.nomes || [""], vmax: Math.max(vmax, 90) };
  } catch { grafo = null; }
};
function maisPerto(p, maxM, livre) {
  const r = Math.ceil(maxM / 1000 / (CEL * 111)), cx = Math.floor(p[0] / CEL), cy = Math.floor(p[1] / CEL);
  let melhor = -1, dm = maxM;
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (const k of grafo.grade.get((cx + i) + ":" + (cy + j)) || []) {
    if (!livre(k)) continue;
    const d = G.dist(p, [grafo.xy[k * 2], grafo.xy[k * 2 + 1]]); if (d < dm) { dm = d; melhor = k; }
  }
  return melhor < 0 ? null : { k: melhor, d: dm };
}
function aEstrela(a, b, perfil, bloqueado, semPedagio) {
  const { xy, adj } = grafo, n = xy.length / 2, g = new Float64Array(n).fill(Infinity), de = new Int32Array(n).fill(-1), aresta = new Array(n), fechado = new Uint8Array(n);
  const alvo = [xy[b * 2], xy[b * 2 + 1]], fat = FATOR[perfil];
  const hmin = perfil === "eco" ? 1 : (3.6 / grafo.vmax) * (perfil === "hwy" ? 0.7 : 1);
  const h = (k) => G.dist([xy[k * 2], xy[k * 2 + 1]], alvo) * hmin;
  const custo = perfil === "eco" ? (e) => e[1]
    : perfil === "curv" ? (e) => e[1] * e[2] * (1 + 2.5 * (e[6] - 1))
    : (e) => e[1] * e[2] * fat[e[3]];
  const heap = [[h(a), a]]; g[a] = 0;
  const push = (it) => { heap.push(it); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const t = heap[0], u = heap.pop(); if (heap.length) { heap[0] = u; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
  while (heap.length) {
    const [, u] = pop();
    if (fechado[u]) continue;
    if (u === b) break;
    fechado[u] = 1;
    for (const e of adj[u]) {
      const v = e[0];
      if (fechado[v] || (semPedagio && e[5]) || bloqueado(v)) continue;
      const ng = g[u] + custo(e);
      if (ng < g[v]) { g[v] = ng; de[v] = u; aresta[v] = e; push([ng + h(v), v]); }
    }
  }
  if (!isFinite(g[b])) return null;
  const nos = [], arestas = []; for (let k = b; k >= 0; k = de[k]) { nos.push(k); if (aresta[k] && k !== a) arestas.push(aresta[k]); }
  nos.reverse(); arestas.reverse();
  return { nos, arestas, seg: arestas.reduce((s, e) => s + e[1] * e[2], 0), rod: arestas.reduce((s, e) => s + (e[3] === 1 || e[3] === 2 ? e[1] : 0), 0) };
}
function manobras(cs, nomeEm) {    // instruções no formato do OSRM a partir das curvas da linha
  const passos = [{ maneuver: { type: "depart", location: cs[0] }, name: nomeEm(1) }];
  let acum = 0, ultimo = 0;
  for (let i = 1; i < cs.length - 1; i++) {
    acum += G.dist(cs[i - 1], cs[i]);
    const giro = ((G.rumo(cs[i], cs[i + 1]) - G.rumo(cs[i - 1], cs[i]) + 540) % 360) - 180, a = Math.abs(giro);
    if (a < 35 || acum - ultimo < 40) continue;
    const lado = giro > 0 ? "right" : "left";
    passos.push({ maneuver: { type: "turn", modifier: a > 135 ? "uturn" : a > 100 ? "sharp " + lado : a < 55 ? "slight " + lado : lado, location: cs[i] }, name: nomeEm(i) });
    ultimo = acum;
  }
  passos.push({ maneuver: { type: "arrive", location: cs[cs.length - 1] }, name: "" });
  return passos;
}
// rota pelas estradas próprias passando por todos os pontos; null se algum ponto fica a mais de maxM da estrada
// ou se não há caminho. opc = { perfil, semPedagio, bloqueios: [{ c: [lon, lat], r: metros }] }
G.rotaPropria = (pontos, maxM = 600, opc = {}) => {
  if (!grafo) return null;
  const blq = opc.bloqueios || [];
  const bloqueado = (k) => blq.some((b) => G.dist(b.c, [grafo.xy[k * 2], grafo.xy[k * 2 + 1]]) < b.r);
  let coords = [], nomes = [], seg = 0, rod = 0;
  for (let i = 0; i < pontos.length - 1; i++) {
    const a = maisPerto(pontos[i], maxM, (k) => !bloqueado(k)), b = maisPerto(pontos[i + 1], maxM, (k) => !bloqueado(k));
    if (!a || !b) return null;
    const r = a.k === b.k ? { nos: [a.k], arestas: [], seg: 0, rod: 0 } : aEstrela(a.k, b.k, opc.perfil || "fast", bloqueado, opc.semPedagio);
    if (!r) return null;
    const trecho = [pontos[i], ...r.nos.map((k) => [grafo.xy[k * 2], grafo.xy[k * 2 + 1]]), pontos[i + 1]];
    const nm = ["", "", ...r.arestas.map((e) => grafo.nomes[e[4]] || ""), ""];   // nm[j] = nome do trecho que chega no ponto j
    coords = coords.concat(i ? trecho.slice(1) : trecho); nomes = nomes.concat(i ? nm.slice(1) : nm);
    seg += r.seg + (a.d + b.d) * 3.6 / VEL_ACESSO; rod += r.rod;
  }
  const dist = G.comprimento(coords);
  return { distancia: dist, duracao: seg, coords, pontos, propria: true, fracRodovia: dist ? rod / dist : 0,
    legs: [{ steps: manobras(coords, (i) => nomes[Math.min(i + 1, nomes.length - 1)] || "") }] };   // nome do trecho que sai do ponto i
};
})();
