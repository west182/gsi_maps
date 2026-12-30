// GSI Maps — medições e desenhos no esquema do GSI Earth (funcoes/mapa/web/medidas.js): toque marca os vértices,
// arrastar move, a bolinha no meio de cada lado cria um vértice novo, tocar num vértice seleciona para remover;
// metragem de cada lado, total e área ao vivo (UTM 22S, como o Earth). Tudo fica no aparelho (localStorage).
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el;
const COR = { linha: "#38bdf8", poligono: "#7ed321", circulo: "#ffd23f", ponto: "#ff5ab4" };
const NOME = { linha: "Distância", poligono: "Área", circulo: "Círculo", ponto: "Ponto" };
const NOME_D = { ponto: "Ponto", linha: "Linha", poligono: "Polígono", circulo: "Círculo" };
const CORES_D = ["#eab308", "#e84c30", "#16c060", "#2563eb", "#a855f7", "#ffffff"];
const SEG_MIN_PX = 56, SEG_MAX = 60, ROT_MIN_PX = 46;
const raf1 = (fn) => { let p = false; return () => { if (p) return; p = true; requestAnimationFrame(() => { p = false; fn(); }); }; };
const pxDist = (a, b) => { const p = G.mapa.project(a), q = G.mapa.project(b); return Math.hypot(p.x - q.x, p.y - q.y); };
const meio = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
const leste = (c, r) => { const u = G.UTM.fwd(c, G.Z0, true); return G.UTM.inv([u[0] + r, u[1]], G.Z0); };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ================================================================ geometria e números
function geom(f, pts, c, r) {
  if (f === "ponto") return pts[0] ? { type: "Point", coordinates: pts[0] } : null;
  if (f === "circulo") return c && r > 0 ? { type: "Polygon", coordinates: [G.circulo(c[0], c[1], r, 96)] } : null;
  if (f === "linha") return pts.length >= 2 ? { type: "LineString", coordinates: pts } : null;
  if (pts.length >= 3) return { type: "Polygon", coordinates: [[...pts, pts[0]]] };
  return pts.length === 2 ? { type: "LineString", coordinates: pts } : null;
}
function numeros(f, pts, r) {
  if (f === "linha") { const s = G.segs(pts); return { comp: s.reduce((a, b) => a + b, 0), segs: s }; }
  if (f === "poligono") { const fe = pts.length >= 3, s = G.segs(fe ? [...pts, pts[0]] : pts); return { area: fe ? G.areaUTM(pts) : 0, perim: s.reduce((a, b) => a + b, 0), segs: s }; }
  if (f === "circulo") return { r, area: Math.PI * r * r };
  return {};
}
function valor(l) {
  if (l.forma === "ponto") return l.pts[0] ? `${l.pts[0][1].toFixed(6)}, ${l.pts[0][0].toFixed(6)}` : "";
  const n = numeros(l.forma, l.pts, l.r);
  return l.forma === "linha" ? G.fDist(n.comp) : G.fArea(n.area);
}

// ================================================================ meus lugares (medições e desenhos)
const CHAVE = "gsimaps.lugares";
let cache = null;
function normalizar(l) {   // versões antigas guardavam só a geometria
  if (!l.forma && l.geom) {
    const g = l.geom; l.forma = g.type === "Point" ? "ponto" : g.type === "LineString" ? "linha" : "poligono";
    l.pts = g.type === "Point" ? [g.coordinates] : g.type === "LineString" ? g.coordinates : g.coordinates[0].slice(0, -1);
  }
  l.pts ||= [];
  return l;
}
const CHAVE_PEND = "gsimaps.pendentes";
G.pendentes = () => G.lerJSON(localStorage.getItem(CHAVE_PEND)) || [];
function tirarPendente(id) { localStorage.setItem(CHAVE_PEND, JSON.stringify(G.pendentes().filter((x) => x.id !== id))); G.atualizarFaixa?.(); }
const lugares = () => cache || (cache = (G.lerJSON(localStorage.getItem(CHAVE)) || []).map(normalizar));
function salvarLugares(ls) { cache = ls; localStorage.setItem(CHAVE, JSON.stringify(ls)); G.desenharLugares(); }
// busca (Pesquisar e pontos da rota): minhas medições e desenhos pelo nome
G.buscarMeusLugares = (q, max = 5) => {
  const n = G.semAcento(q).trim(); if (n.length < 2) return [];
  const meio = (l) => (l.forma === "circulo" && l.c ? l.c : l.pts.length ? [l.pts.reduce((s, p) => s + p[0], 0) / l.pts.length, l.pts.reduce((s, p) => s + p[1], 0) / l.pts.length] : null);
  return lugares().filter((l) => G.semAcento(l.nome || "").includes(n)).map((l) => ({ nome: l.nome, tipo: l.tipo, c: meio(l) })).filter((l) => l.c).slice(0, max);
};
let ouvindo = false;
G.desenharLugares = () => {
  if (!G.mapa?.getSource("desenhos")) return;
  if (!ouvindo) { ouvindo = true; G.mapa.on("move", raf1(rotulos)); }
  G.dados("desenhos", { type: "FeatureCollection", features: lugares().filter((l) => !ed || l.id !== ed.id).map((l) => ({ type: "Feature",
    geometry: geom(l.forma, l.pts, l.c, l.r) || l.geom, properties: { cor: l.cor, nome: l.nome, t: l.tipo } })).filter((f) => f.geometry) });
  rotulos();
};
async function guardar(tipo, e, existente, nomeSugerido) {
  const ls = lugares(), g = geom(e.forma, e.pts, e.c, e.r);
  if (existente) {
    const l = ls.find((x) => x.id === existente.id); if (!l) return;
    Object.assign(l, { pts: e.pts, c: e.c, r: e.r, geom: g });
    if (tipo === "medida" && l.auto) l.nome = `${NOME[l.forma]} ${valor(l)}`;
    salvarLugares(ls); G.aviso("Alteração salva."); return;
  }
  const l = { id: Date.now(), tipo, forma: e.forma, pts: e.pts, c: e.c, r: e.r, geom: g, em: new Date().toISOString(),
    cor: tipo === "medida" ? COR[e.forma] : CORES_D[ls.filter((x) => x.tipo === "desenho").length % CORES_D.length] };
  const padrao = nomeSugerido ? String(nomeSugerido).slice(0, 80) : tipo === "medida" ? `${NOME[e.forma]} ${valor(l)}` : `${NOME_D[e.forma]} ${ls.filter((x) => x.tipo === "desenho" && x.forma === e.forma).length + 1}`;
  // mostra o desenho enquanto pergunta (o editor já saiu)
  G.dados("rascunho", g ? { type: "Feature", geometry: g, properties: {} } : null);
  const nome = await G.pedirNome(tipo === "medida" ? "Salvar medição" : `Salvar ${NOME_D[e.forma].toLowerCase()}`, padrao, e.forma === "ponto" ? "" : valor(l) + (e.forma === "poligono" ? ` · perímetro ${G.fDist(numeros("poligono", e.pts).perim)}` : ""));
  G.dados("rascunho");
  if (nome === null) { G.desenharLugares(); G.aviso("Descartado."); return; }
  if (nome === undefined) {   // fechou sem escolher: fica pendente até salvar ou descartar (selo vermelho + faixa)
    const p = G.pendentes(); p.push({ ...l, padrao }); localStorage.setItem(CHAVE_PEND, JSON.stringify(p));
    G.aviso("Ficou pendente: salve ou descarte em Minhas medições e desenhos."); G.atualizarFaixa?.(); return;
  }
  l.nome = nome || padrao; l.auto = tipo === "medida" && l.nome === padrao;
  ls.push(l); salvarLugares(ls);
  G.aviso(tipo === "medida" ? `${l.nome} · salva em Minhas medições` : `${l.nome} · salvo em Meus desenhos`);
}
G.medir = (forma, existente) => G.editar({ forma, titulo: existente ? "Editar: " + existente.nome : { linha: "Medir distância", poligono: "Medir área", circulo: "Medir círculo" }[forma],
  pts: existente?.pts, c: existente?.c, r: existente?.r, id: existente?.id, aoConcluir: (g, e) => guardar("medida", e, existente) });
G.desenhar = (forma, existente) => G.editar({ forma, titulo: existente ? "Editar: " + existente.nome : "Desenhar: " + NOME_D[forma].toLowerCase(),
  pts: existente?.pts, c: existente?.c, r: existente?.r, id: existente?.id, aoConcluir: (g, e) => guardar("desenho", e, existente) });
G.criarPonto = (p, nome) => guardar("desenho", { forma: "ponto", pts: [p] }, null, nome);   // nome: ex. título do alerta

// ================================================================ editor (desenho em andamento ou edição)
let ed = null, AL = [], selV = -1;
G.editando = () => !!ed;
G.editar = (cfg) => {
  sair();
  G.sairSelecao?.();
  G.fecharAba?.(); G.fecharLista?.(); if (G.painelAberto) G.fecharPainel(true);
  ed = { forma: cfg.forma, titulo: cfg.titulo, pts: (cfg.pts || []).map((p) => p.slice()), c: cfg.c ? cfg.c.slice() : null, r: cfg.r || 0, id: cfg.id, aoConcluir: cfg.aoConcluir };
  selV = -1;
  $("#bm-titulo").textContent = cfg.titulo; $("#barra-modo").hidden = false; $("#b-gps").hidden = true; $("#b-modo-nav").hidden = true;
  G.modoClique = (ll) => tocar([ll.lng, ll.lat]);
  G.mapa.doubleClickZoom.disable();
  G.desenharLugares(); alcas(); redesenhar(); G.atualizarFaixa?.();
};
function tocar(p) {
  if (!ed) return;
  if (selV >= 0) { selV = -1; alcas(); redesenhar(); return; }      // 1º toque fora só tira a seleção do vértice
  const f = ed.forma;
  if (f === "ponto") { ed.pts = [p]; concluir(); return; }
  if (f === "circulo") { if (!ed.c) ed.c = p; else ed.r = Math.max(0.5, G.dist(ed.c, p)); }
  else {
    const n = ed.pts.length;
    if (f === "poligono" && n >= 3 && pxDist(ed.pts[0], p) < 16) { concluir(); return; }
    if (n && pxDist(ed.pts[n - 1], p) < 4) return;
    ed.pts.push(p);
  }
  alcas(); redesenhar();
}
function minimoOk() { return !ed ? false : ed.forma === "ponto" ? ed.pts.length > 0 : ed.forma === "circulo" ? ed.c && ed.r > 0 : ed.pts.length >= (ed.forma === "poligono" ? 3 : 2); }
function concluir() {
  if (!minimoOk()) return G.aviso("Marque mais pontos no mapa.");
  const e = { forma: ed.forma, pts: ed.pts, c: ed.c, r: ed.r }, g = geom(e.forma, e.pts, e.c, e.r), fn = ed.aoConcluir;
  sair();
  fn(g, e);
}
function sair() {
  if (!ed) return;
  ed = null; selV = -1;
  AL.forEach((m) => m.remove()); AL = [];
  G.modoClique = null; G.mapa.doubleClickZoom.enable();
  G.dados("rascunho");
  $("#barra-modo").hidden = true; $("#b-gps").hidden = false; $("#b-modo-nav").hidden = false;
  G.desenharLugares(); G.atualizarFaixa?.();
}
G.sairEditor = sair;
$("#bm-ok").onclick = concluir;
$("#bm-sair").onclick = sair;
$("#bm-desfazer").onclick = () => {
  if (!ed) return;
  if (ed.forma === "circulo") { if (ed.r) ed.r = 0; else ed.c = null; }
  else ed.pts.pop();
  selV = -1; alcas(); redesenhar();
};
$("#bm-remover").onclick = () => {
  if (!ed || selV < 0) return;
  ed.pts.splice(selV, 1); selV = -1; alcas(); redesenhar();
};
$("#bm-gps").onclick = () => { if (G.pos) tocar([G.pos.x, G.pos.y]); else { G.iniciarGPS(false); G.aviso("Aguardando sua localização…"); } };

// alças: vértices arrastáveis e bolinhas do meio de cada lado (criam vértice)
function alca(ll, cls) {
  const m = new maplibregl.Marker({ element: el("div", "vtx " + cls), draggable: true }).setLngLat(ll).addTo(G.mapa);
  AL.push(m); return m;
}
function alcas() {
  AL.forEach((m) => m.remove()); AL = [];
  if (!ed || ed.forma === "ponto") return;
  if (ed.forma === "circulo") {
    if (!ed.c) return;
    const mc = alca(ed.c, "ctr"); let mr = null;
    mc.on("drag", () => { ed.c = mc.getLngLat().toArray(); mr?.setLngLat(leste(ed.c, ed.r)); redesenhar(); });
    if (ed.r) { mr = alca(leste(ed.c, ed.r), "rad"); mr.on("drag", () => { ed.r = Math.max(0.5, G.dist(ed.c, mr.getLngLat().toArray())); redesenhar(); }); mr.on("dragend", () => mr.setLngLat(leste(ed.c, ed.r))); }
    return;
  }
  const pares = ed.pts.map((_, i) => [i, (i + 1) % ed.pts.length]).filter(([, j]) => ed.forma === "poligono" ? ed.pts.length >= 3 || j !== 0 : j !== 0);
  const meios = pares.map(([i, j]) => {
    const m = alca(meio(ed.pts[i], ed.pts[j]), "mid"); let k = -1;
    m.on("dragstart", () => { k = i + 1; ed.pts.splice(k, 0, m.getLngLat().toArray()); });
    m.on("drag", () => { ed.pts[k] = m.getLngLat().toArray(); redesenhar(); });
    m.on("dragend", () => { selV = k; alcas(); redesenhar(); });
    m.getElement().addEventListener("click", (ev) => { ev.stopPropagation(); ed.pts.splice(i + 1, 0, meio(ed.pts[i], ed.pts[j])); selV = i + 1; alcas(); redesenhar(); });
    return { m, i, j };
  });
  const atualizarMeios = () => meios.forEach((x) => ed.pts[x.i] && ed.pts[x.j] && x.m.setLngLat(meio(ed.pts[x.i], ed.pts[x.j])));
  ed.pts.forEach((p, i) => {
    const m = alca(p, (i === 0 ? "first" : "") + (i === selV ? " sel" : ""));
    m.on("dragstart", () => { selV = i; AL.forEach((x) => x.getElement().classList.remove("sel")); m.getElement().classList.add("sel"); barra(); });
    m.on("drag", () => { ed.pts[i] = m.getLngLat().toArray(); atualizarMeios(); redesenhar(); });
    m.getElement().addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (ed.forma === "poligono" && i === 0 && ed.pts.length >= 3 && selV !== 0) { concluir(); return; }   // fecha no 1º ponto
      selV = selV === i ? -1 : i; alcas(); redesenhar();
    });
  });
}
function barra() {
  if (!ed) return;
  const n = numeros(ed.forma, ed.pts, ed.r);
  let t;
  if (ed.forma === "ponto") t = "toque no mapa para marcar o ponto";
  else if (ed.forma === "circulo") t = !ed.c ? "toque no centro do círculo" : !ed.r ? "toque na borda do círculo" : `raio ${G.fDist(ed.r)} · ${G.fArea(n.area)}`;
  else if (ed.forma === "linha") t = ed.pts.length < 2 ? "toque no mapa para marcar os pontos" : G.fDist(n.comp);
  else t = ed.pts.length < 3 ? `marque mais ${3 - ed.pts.length} ponto${3 - ed.pts.length > 1 ? "s" : ""}` : `${G.fArea(n.area)} · perímetro ${G.fDist(n.perim)}`;
  $("#bm-valor").textContent = t;
  $("#bm-ok").disabled = !minimoOk(); $("#bm-ok").hidden = ed.forma === "ponto";
  $("#bm-desfazer").disabled = !(ed.pts.length || ed.c);
  $("#bm-remover").hidden = selV < 0;
  $("#bm-desfazer").hidden = selV >= 0;
}
function desenhar() {
  if (!ed) return;
  const g = geom(ed.forma, ed.pts, ed.c, ed.r);
  G.dados("rascunho", g ? { type: "Feature", geometry: g, properties: {} } : null);
  barra(); rotulos(true);
}
const redesenhar = raf1(desenhar);

// ================================================================ rótulos de medida no mapa (como o Earth)
const RL = new Map();
function rot(k, ll, html, cls, usados, off) {
  usados.add(k);
  let r = RL.get(k);
  if (!r) { const e = el("div", "mlb " + cls); r = { m: new maplibregl.Marker({ element: e, offset: off || [0, 0] }).setLngLat(ll).addTo(G.mapa), h: "", c: cls }; RL.set(k, r); }
  else { r.m.setLngLat(ll); if (off) r.m.setOffset(off); }
  if (r.c !== cls) { r.m.getElement().className = "mlb " + cls; r.c = cls; }
  if (r.h !== html) { r.m.getElement().innerHTML = html; r.h = html; }
}
function caixaPx(cs) { const xs = cs.map((p) => p[0]), ys = cs.map((p) => p[1]); return pxDist([Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]); }
function rotulos(soRascunho) {
  const us = new Set();
  if (soRascunho === true) { for (const k of RL.keys()) if (k[0] === "o") us.add(k); }   // salvos não mudam no arraste
  else if (G.mapa && (G.pref.desenhos !== false || G.pref.medicoes !== false)) {
    const z = G.mapa.getZoom();
    for (const l of lugares()) {
      if (ed && l.id === ed.id) continue;
      if ((l.tipo === "medida" ? G.pref.medicoes : G.pref.desenhos) === false) continue;
      if (l.forma === "ponto") { if (l.pts[0] && z >= 14) rot("o" + l.id, l.pts[0], esc(l.nome), "pin", us, [0, -16]); continue; }
      if (l.tipo !== "medida") continue;
      const g = geom(l.forma, l.pts, l.c, l.r); if (!g) continue;
      const cs = g.type === "Polygon" ? g.coordinates[0] : g.coordinates;
      if (caixaPx(cs) < ROT_MIN_PX) continue;
      const pos = l.forma === "linha" ? l.pts[l.pts.length - 1] : l.forma === "circulo" ? l.c : G.centroide(l.pts);
      rot("o" + l.id, pos, esc(valor(l)), l.forma === "linha" ? "tot" : "area", us);
    }
  }
  if (ed && ed.forma !== "ponto") {
    const n = numeros(ed.forma, ed.pts, ed.r);
    if (ed.forma === "circulo") {
      if (ed.c && ed.r) {
        const b = leste(ed.c, ed.r);
        rot("cr", meio(ed.c, b), `r ${G.fDist(ed.r)}`, "", us);
        rot("ca", ed.c, `${G.fArea(n.area)}`, "area", us, [0, 26]);
      }
    } else {
      const pts = ed.pts, fecha = ed.forma === "poligono" && pts.length >= 3, ps = fecha ? [...pts, pts[0]] : pts;
      const cen = fecha ? G.mapa.project(G.centroide(pts)) : null;
      if (n.segs.length <= SEG_MAX) n.segs.forEach((s, i) => {
        const p = G.mapa.project(ps[i]), q = G.mapa.project(ps[i + 1]), len = Math.hypot(q.x - p.x, q.y - p.y);
        if (!(s > 0) || len < SEG_MIN_PX) return;
        let nx = -(q.y - p.y) / len, ny = (q.x - p.x) / len;       // normal: para fora do polígono / para cima na linha
        if (cen ? ((p.x + q.x) / 2 - cen.x) * nx + ((p.y + q.y) / 2 - cen.y) * ny < 0 : ny > 0) { nx = -nx; ny = -ny; }
        const d = 13 + Math.abs(nx) * 22;
        rot("s" + i, meio(ps[i], ps[i + 1]), G.fDist(s), "", us, [nx * d, ny * d]);
      });
      if (ed.forma === "linha" && pts.length >= 2) rot("tot", pts[pts.length - 1], `Total ${G.fDist(n.comp)}`, "tot", us, [0, -22]);
      if (fecha) rot("ar", G.centroide(pts), `${G.fArea(n.area)}<small>perímetro ${G.fDist(n.perim)}</small>`, "area", us);
    }
  }
  for (const [k, r] of RL) if (!us.has(k)) { r.m.remove(); RL.delete(k); }
}
G.rotulosMedidas = rotulos;

// ================================================================ listas e exportação
// Meus lugares: medições e desenhos num painel só, com abas; "Pendentes" = fechados sem escolher Salvar/Descartar
let abaLugares = "medida";
G.listarLugares = (tipo) => {
  const pend = G.pendentes();
  if (tipo) abaLugares = tipo; else if (pend.length) abaLugares = "pendente";
  if (abaLugares === "pendente" && !pend.length) abaLugares = "medida";
  const caixa = $("#lista-conteudo"); caixa.replaceChildren(el("h4", "titulo", "Minhas medições e desenhos"));
  const vis = el("div", "linha-chips lugares-vis"); vis.append(el("span", null, "Mostrar no mapa"));   // liga/desliga ficam aqui (não em Camadas)
  for (const [id, t] of [["medicoes", "Medições"], ["desenhos", "Desenhos"]]) {
    const l = el("label", "chip-cam"), i = el("input"), b = el("b", null, t);
    i.type = "checkbox"; i.checked = G.pref[id] !== false; i.onchange = () => G.ligarCamada(id, i.checked); b.style.setProperty("--c", "#eab308");
    l.append(i, b); vis.append(l);
  }
  caixa.append(vis);
  const abas = el("div", "segmentos abas-lugares");
  for (const [k, t] of [["pendente", `Pendentes (${pend.length})`], ["medida", "Medições"], ["desenho", "Desenhos"]]) {
    if (k === "pendente" && !pend.length) continue;
    const bt = el("button", "segmento" + (abaLugares === k ? " sel" : "") + (k === "pendente" ? " pend" : ""), t);
    bt.onclick = () => G.listarLugares(k); abas.append(bt);
  }
  caixa.append(abas);
  if (abaLugares === "pendente") {
    caixa.append(el("p", "suave", "Ficaram sem nome: salve ou descarte."));
    for (const l of pend.slice().reverse()) {
      const li = el("div", "item-lista"), tx = el("div");
      tx.append(el("b", null, l.padrao), el("small", null, (l.tipo === "medida" ? "Medição · " : "Desenho · ") + (l.forma === "ponto" ? "ponto" : valor(l))));
      const ver = el("button", "botao mini", "Ver"); ver.onclick = () => { G.fecharPainel(); enquadrar(l); G.dados("rascunho", l.geom ? { type: "Feature", geometry: l.geom, properties: {} } : null); setTimeout(() => G.dados("rascunho"), 5000); };
      const sal = el("button", "botao mini primario", "Salvar"), des = el("button", "botao mini", "Descartar");
      sal.onclick = async () => { const n = await G.pedirTexto("Nome", l.padrao); if (n == null) return;
        const ls = lugares(); const { padrao, ...x } = l; x.nome = n || padrao; x.auto = x.tipo === "medida" && x.nome === padrao; ls.push(x); salvarLugares(ls);
        tirarPendente(l.id); G.aviso("Salvo."); G.listarLugares(); };
      des.onclick = () => { tirarPendente(l.id); G.aviso("Descartado."); G.listarLugares(); };
      li.append(tx, ver, sal, des); caixa.append(li);
    }
    return G.abrirPainel("#p-lista");
  }
  tipo = abaLugares;
  const itens = lugares().filter((l) => l.tipo === tipo);
  if (!itens.length) caixa.append(el("p", "suave", tipo === "medida" ? "Nenhuma medição salva. Use Medir no rodapé." : "Nenhum desenho. Use Desenhar no rodapé ou segure o dedo no mapa."));
  for (const l of itens.slice().reverse()) {
    const li = el("div", "item-lista"), cor = el("i"); cor.style.cssText = `width:14px;height:14px;border-radius:4px;background:${l.cor};flex:none`;
    const tx = el("div"); tx.append(el("b", null, l.nome), el("small", null, l.forma === "ponto" ? valor(l) : l.forma === "poligono" ? `${valor(l)} · perímetro ${G.fDist(numeros("poligono", l.pts).perim)}` : valor(l)));
    const ver = el("button", "botao mini", "Ver"); ver.onclick = () => { G.fecharPainel(); enquadrar(l); };
    const edt = el("button", "botao mini", "Editar"); edt.hidden = l.forma === "circulo" && !l.c;
    edt.onclick = () => { G.fecharPainel(true); enquadrar(l); (tipo === "medida" ? G.medir : G.desenhar)(l.forma, l); };
    const ren = el("button", "botao mini", "✎"); ren.title = "Renomear";
    ren.onclick = async () => { const n = await G.pedirTexto("Renomear", l.nome); if (n) { const ls = lugares(); const x = ls.find((y) => y.id === l.id); x.nome = n; x.auto = false; salvarLugares(ls); G.listarLugares(tipo); } };
    const ap = el("button", "botao mini", "🗑");
    ap.onclick = async () => { if (await G.confirmar(`Apagar “${l.nome}”?`, "", "Apagar")) { salvarLugares(lugares().filter((x) => x.id !== l.id)); G.listarLugares(tipo); } };
    li.append(cor, tx, ver, edt, ren, ap); caixa.append(li);
  }
  G.abrirPainel("#p-lista");
};
function enquadrar(l) {
  const g = geom(l.forma, l.pts, l.c, l.r) || l.geom;
  const cs = g.type === "Point" ? [g.coordinates] : g.type === "LineString" ? g.coordinates : g.coordinates[0];
  G.pararSeguir();
  if (cs.length === 1) return G.mapa.flyTo({ center: cs[0], zoom: Math.max(G.mapa.getZoom(), 17) });
  G.mapa.fitBounds([[Math.min(...cs.map((p) => p[0])), Math.min(...cs.map((p) => p[1]))], [Math.max(...cs.map((p) => p[0])), Math.max(...cs.map((p) => p[1]))]], { padding: 70, maxZoom: 17 });
}
// KMZ = zip com doc.kml (sem compressão: o KML é pequeno e assim abre em qualquer leitor)
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function zipar(nome, dados) {
  let crc = 0xffffffff; for (const b of dados) crc = CRC[(crc ^ b) & 0xff] ^ (crc >>> 8); crc = (crc ^ 0xffffffff) >>> 0;
  const n = new TextEncoder().encode(nome), d = new Date(), hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const data = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const loc = new DataView(new ArrayBuffer(30)), cen = new DataView(new ArrayBuffer(46)), fim = new DataView(new ArrayBuffer(22));
  [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x800, 2], [8, 0, 2], [10, hora, 2], [12, data, 2], [14, crc, 4], [18, dados.length, 4], [22, dados.length, 4], [26, n.length, 2], [28, 0, 2]]
    .forEach(([o, v, t]) => (t === 4 ? loc.setUint32(o, v, true) : loc.setUint16(o, v, true)));
  [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [10, 0, 2], [12, hora, 2], [14, data, 2], [16, crc, 4], [20, dados.length, 4], [24, dados.length, 4], [28, n.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, 0, 4]]
    .forEach(([o, v, t]) => (t === 4 ? cen.setUint32(o, v, true) : cen.setUint16(o, v, true)));
  const tamLocal = 30 + n.length + dados.length, tamCen = 46 + n.length;
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, 1, 2], [10, 1, 2], [12, tamCen, 4], [16, tamLocal, 4], [20, 0, 2]]
    .forEach(([o, v, t]) => (t === 4 ? fim.setUint32(o, v, true) : fim.setUint16(o, v, true)));
  return new Blob([loc, n, dados, cen, n, fim], { type: "application/vnd.google-earth.kmz" });
}
G.zipar = zipar;
G.exportarKml = async () => {
  const ls = lugares(); if (!ls.length) return G.aviso("Nada para exportar.");
  const cs = (a) => a.map((p) => `${p[0]},${p[1]},0`).join(" ");
  const kmlCor = (h) => { const x = h.replace("#", ""); return "ff" + x.slice(4, 6) + x.slice(2, 4) + x.slice(0, 2); };
  const geo = (g) => g.type === "Point" ? `<Point><coordinates>${cs([g.coordinates])}</coordinates></Point>`
    : g.type === "LineString" ? `<LineString><coordinates>${cs(g.coordinates)}</coordinates></LineString>`
    : `<Polygon><outerBoundaryIs><LinearRing><coordinates>${cs(g.coordinates[0])}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
  const pm = (l) => { const g = geom(l.forma, l.pts, l.c, l.r) || l.geom, c = kmlCor(l.cor || "#eab308");
    return `<Placemark><name>${esc(l.nome)}</name><Style><LineStyle><color>${c}</color><width>2.5</width></LineStyle><PolyStyle><color>${"40" + c.slice(2)}</color></PolyStyle><IconStyle><color>${c}</color></IconStyle></Style>${geo(g)}</Placemark>`; };
  const pasta = (nome, itens) => itens.length ? `<Folder><name>${nome}</name>${itens.map(pm).join("")}</Folder>` : "";
  const kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>GSI Maps</name>${pasta("Minhas medições", ls.filter((l) => l.tipo === "medida"))}${pasta("Meus desenhos", ls.filter((l) => l.tipo !== "medida"))}</Document></kml>`;
  const fmt = await G.escolher("Exportar meus desenhos", "Medições e desenhos num arquivo para o Google Earth, o GSI Earth ou para mandar por mensagem.", [["Cancelar", null], ["KML", "kml"], ["KMZ", "kmz", "primario"]]);
  if (!fmt) return;
  const arq = fmt === "kmz" ? new File([zipar("doc.kml", new TextEncoder().encode(kml))], "gsi_maps.kmz", { type: "application/vnd.google-earth.kmz" })
    : new File([kml], "gsi_maps.kml", { type: "application/vnd.google-earth.kml+xml" });
  try { if (navigator.canShare?.({ files: [arq] })) return await navigator.share({ files: [arq], title: "GSI Maps" }); } catch { return; }
  const a = el("a"); a.href = URL.createObjectURL(arq); a.download = arq.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
})();
