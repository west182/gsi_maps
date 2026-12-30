// GSI Maps — rodapé, como a caixa de ferramentas do GSI Earth: Medir, Desenhar e Calcular abrem uma lista com ícone
// e nome; Radar (RainViewer, abaixo dos talhões) e Clima (Open-Meteo na sua posição). Desenhos e medições ficam no
// aparelho (localStorage), como "Meus lugares" do Earth.
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el;
const IC = {
  linha: '<path d="M4 19 19 4"/><circle cx="4" cy="19" r="2"/><circle cx="19" cy="4" r="2"/>', poligono: '<path d="M5 6 17 4l3 11-9 5-7-6z"/>',
  circulo: '<circle cx="12" cy="12" r="8"/><path d="M12 12h8"/>', lista: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  exportar: '<path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M4 17v3h16v-3"/>', importar: '<path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M4 17v3h16v-3"/>',
  d_ponto: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  d_linha: '<path d="m4 17 5-8 4 5 7-9"/><circle cx="4" cy="17" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="13" cy="14" r="1.6"/><circle cx="20" cy="5" r="1.6"/>',
  d_poligono: '<path d="M5 6 17 4l3 11-9 5-7-6z" fill="currentColor" fill-opacity=".22"/>', d_circulo: '<circle cx="12" cy="12" r="8" fill="currentColor" fill-opacity=".22"/><circle cx="12" cy="12" r="1.3"/>',
  perfil: '<path d="M3 19h18"/><path d="m3 15 4-6 3 4 4-8 4 7 3-3"/>', perfil_area: '<path d="M4 7 15 4l5 9-7 7-9-4z" fill="currentColor" fill-opacity=".18"/><path d="m6 15 3-4 3 2 3-5 3 3"/>',
  c_linear: '<path d="M4 20V4M9 20V4M14 20V4M19 20V4"/><path d="M2 12h20" stroke-dasharray="2 2"/>', c_cerca: '<path d="M4 20V7l2-2 2 2v13M16 20V7l2-2 2 2v13"/><path d="M4 10h16M4 15h16"/>',
  c_conversor: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>', c_producao: '<path d="M5 20c0-6 3-11 7-15 4 4 7 9 7 15"/><path d="M12 5v15M8.5 12l3.5 3 3.5-3"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" class="tr">${IC[k]}</svg>`;
const OPCOES = {
  medir: [["linha", "Medir distância", () => G.medir("linha")], ["poligono", "Medir área", () => G.medir("poligono")], ["circulo", "Medir círculo", () => G.medir("circulo")],
  ],
  desenhar: [["d_ponto", "Desenhar um ponto", () => G.desenhar("ponto")], ["d_linha", "Desenhar uma linha", () => G.desenhar("linha")],
    ["d_poligono", "Desenhar um polígono", () => G.desenhar("poligono")], ["d_circulo", "Desenhar um círculo", () => G.desenhar("circulo")],
    null, ["exportar", "Exportar meus desenhos (KML ou KMZ)", () => G.exportarKml()]],
  calcular: [["perfil", "Perfil de elevação (linha)", calcPerfil], ["perfil_area", "Elevação da área (polígono)", calcElevArea],
    ["c_linear", "Metragem linear de plantio", () => comArea(calcLinear)], ["c_cerca", "Cerca / contorno", () => comArea(calcCerca)],
    ["c_conversor", "Conversor de área", () => calcConversor()], ["c_producao", "Estimativa de produção", () => calcProducao()]],
};

// ================================================================ rodapé e listas
let grupoAberto = null;
G.fecharLista = () => { grupoAberto = null; $("#lista-ferr").hidden = true; G.$$(".ferr-grupo").forEach((b) => b.classList.remove("sel")); };
// janelas do rodapé fecham ao tocar fora (lista de ferramentas e painéis abertos pelo rodapé, mesmo sem o véu)
const DO_RODAPE = ["#p-calc", "#p-ctrl", "#p-legenda", "#p-clima"];
document.addEventListener("pointerdown", (e) => {
  if (G.emTour) return;
  const t = e.target;
  if (!$("#lista-ferr").hidden && !t.closest("#lista-ferr, .ferr-grupo")) G.fecharLista();
  if (DO_RODAPE.includes(G.painelAberto) && !t.closest(G.painelAberto) && !t.closest("#rodape, #veu, .dlg-fundo, .barra-modo")) G.fecharPainel();
}, true);
G.$$(".ferr-grupo").forEach((b) => (b.onclick = () => {
  const g = b.dataset.grupo;
  if (grupoAberto === g) return G.fecharLista();
  G.fecharAba(); if (G.painelAberto) G.fecharPainel(true);
  grupoAberto = g; G.$$(".ferr-grupo").forEach((x) => x.classList.toggle("sel", x === b));
  const caixa = $("#lista-ferr"); caixa.replaceChildren();
  for (const o of OPCOES[g]) {
    if (!o) { caixa.append(el("hr")); continue; }
    const bt = el("button"); bt.innerHTML = svg(o[0]); bt.append(document.createTextNode(o[1]));
    bt.onclick = () => { G.fecharLista(); o[2](); };
    caixa.append(bt);
  }
  caixa.style.left = Math.max(10, Math.min(b.getBoundingClientRect().left - 6, innerWidth - 270 * (G.ui || 1))) / (G.ui || 1) + "px";   // a lista tem zoom = --ui
  caixa.hidden = false;
}));

// ================================================================ calculadoras (dialogo_calculos.py)
function painelCalc(titulo, sub) {
  const c = $("#calc-conteudo"); c.replaceChildren(el("h4", "titulo", titulo), el("p", "suave", sub));
  const params = el("div", "params"), cartoes = el("div", "cartoes"); c.append(params, cartoes);
  G.abrirPainel("#p-calc");
  return { c, params, cartoes };
}
function param(params, rotulo, valor, passo, sufixo, aoMudar, opcoes) {
  const r = el("span", null, rotulo + (sufixo ? ` (${sufixo})` : ""));
  let i;
  if (opcoes) { i = el("select"); opcoes.forEach((o, k) => { const op = el("option", null, o); op.value = k; i.append(op); }); }
  else { i = el("input"); i.type = "number"; i.step = passo; i.value = valor; i.inputMode = "decimal"; }
  i.oninput = aoMudar; params.append(r, i); return i;
}
function cartao(cartoes, rotulo, tom) { const q = el("div", "metrica"), v = el("b", "valor " + (tom || ""), "–"); v.style.fontSize = "17px"; q.append(v, el("small", null, rotulo)); cartoes.append(q); return v; }
async function comArea(fn) {   // talhão selecionado ou um polígono desenhado
  if (G.selecionado) {
    const f = G.selecionado, t = G.tituloTalhao(f.layer);
    if (await G.confirmar("Usar o talhão selecionado?", `${t.titulo} – ${t.sub.replace(/^Fazenda \d+ · /, "")}`, "Usar o talhão", "Desenhar área"))
      return fn(G.areaGeom(f.geom), G.perimetroGeom(f.geom), t.titulo);
  }
  G.editar({ forma: "poligono", titulo: "Desenhe a área", aoConcluir: (g) => fn(G.areaGeom(g), G.perimetroGeom(g), "área desenhada") });
}
function calcLinear(area, _p, nome) {
  const { params, cartoes } = painelCalc("Metragem linear de plantio", `Metros de linha (sulco) que cabem na ${nome}, pelo espaçamento entre linhas.`);
  const esp = param(params, "Espaçamento entre linhas", 1.5, 0.05, "m", calc), man = param(params, "Área não plantada", 0, 1, "%", calc);
  const va = cartao(cartoes, "Área"), vu = cartao(cartoes, "Área plantada", "verde"), vm = cartao(cartoes, "Metros lineares", "amarelo"), vk = cartao(cartoes, "Quilômetros", "laranja");
  function calc() { const util = area * (1 - (+man.value || 0) / 100), m = util / Math.max(0.01, +esp.value || 1.5);
    va.textContent = G.num(area / 1e4, 2) + " ha"; vu.textContent = G.num(util / 1e4, 2) + " ha"; vm.textContent = G.num(m) + " m"; vk.textContent = G.num(m / 1000, 2) + " km"; }
  calc();
}
function calcCerca(_a, perim, nome) {
  const { params, cartoes } = painelCalc("Cerca / contorno", `Material para cercar a ${nome}.`);
  const vao = param(params, "Distância entre mourões", 2.5, 0.5, "m", calc), fios = param(params, "Fios de arame", 4, 1, "", calc), sobra = param(params, "Sobra de arame", 5, 1, "%", calc);
  const vp = cartao(cartoes, "Perímetro"), vmo = cartao(cartoes, "Mourões", "amarelo"), var_ = cartao(cartoes, "Arame", "laranja"), vr = cartao(cartoes, "Rolos de 500 m", "verde");
  function calc() { const mour = Math.ceil(perim / Math.max(0.1, +vao.value || 2.5)) + 1, arame = perim * (+fios.value || 1) * (1 + (+sobra.value || 0) / 100);
    vp.textContent = G.num(perim) + " m"; vmo.textContent = G.num(mour); var_.textContent = G.num(arame) + " m"; vr.textContent = G.num(Math.ceil(arame / 500)); }
  calc();
}
const AREA_U = [["ha", 1e4], ["alq. paulista", 24200], ["alq. mineiro", 48400], ["m²", 1], ["km²", 1e6]];
function calcConversor() {
  const { params, cartoes } = painelCalc("Conversor de área", "Hectare, alqueire paulista (24.200 m²), alqueire mineiro (48.400 m²), m² e km².");
  const val = param(params, "Valor", 1, 1, "", calc), un = param(params, "Unidade", 0, 0, "", calc, AREA_U.map((u) => u[0]));
  const saidas = AREA_U.map((u, k) => [u, cartao(cartoes, u[0], ["verde", "amarelo", "laranja", "", "verde"][k])]);
  function calc() { const m2 = (+val.value || 0) * AREA_U[+un.value][1]; for (const [[, f], v] of saidas) { const x = m2 / f; v.textContent = G.num(x, x < 10 ? 4 : 2); } }
  calc();
}
// ---------------------------------------------------------------- produção: digitando ou escolhendo talhões no mapa
const temTchAtr = () => (G.rotIdx["TCH real"] != null || G.rotIdx["TCH est."] != null) && G.rotIdx["Hist. ATR"] != null;
const media = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
// TCH por talhão = estimado, senão real; ATR = média do histórico (o cadastro não tem ATR da safra atual).
// Média do TCH ponderada pela área; a do ATR pelas toneladas. Talhão sem dado entra na área com a média dos outros.
function resumoSelecao(feicoes) {
  const t = feicoes.map((f) => {
    const L = f.layer, s = G.seriesDe(G.dicionario(L));
    return { a: G.paraNum(G.valor(L, "Área talhão (ha)")) || G.areas[L] || G.areaGeom(f.geom) / 1e4,
      tch: G.paraNum(G.valor(L, "TCH est.")) || G.paraNum(G.valor(L, "TCH real")) || null, atr: media(s ? s.atr.filter((v) => v > 0) : []) };
  });
  const area = t.reduce((s, x) => s + x.a, 0), comTch = t.filter((x) => x.tch), comAtr = t.filter((x) => x.atr);
  const areaTch = comTch.reduce((s, x) => s + x.a, 0), tch = areaTch ? comTch.reduce((s, x) => s + x.a * x.tch, 0) / areaTch : null;
  const peso = (x) => x.a * (x.tch || tch || 1), somaP = comAtr.reduce((s, x) => s + peso(x), 0);
  const atr = somaP ? comAtr.reduce((s, x) => s + peso(x) * x.atr, 0) / somaP : null;
  return { n: t.length, area, tch, atr, nTch: comTch.length, nAtr: comAtr.length };
}

// modo de seleção: cada toque marca/desmarca um talhão; Limpar, Confirmar ou ✕
let sairSel = null;
G.sairSelecao = () => sairSel?.();
function selecionarTalhoes(antes, aoConfirmar, aoCancelar) {
  G.fecharAba?.(); G.fecharLista(); if (G.painelAberto) G.fecharPainel(true);
  G.sairEditor?.(); G.marcarSelecao(null);
  const sel = new Map(antes.map((f) => [f.layer, f]));
  const barra = el("div", "barra-modo"), info = el("div", "bm-info"), qt = el("span"), bts = el("div", "bm-botoes");
  info.append(el("b", null, "Toque nos talhões"), qt);
  const bLimpar = el("button", "botao mini", "Limpar"), bOk = el("button", "botao mini primario", "Confirmar"), bX = el("button", "botao mini", "✕");
  bts.append(bLimpar, bOk, bX); barra.append(info, bts); document.body.append(barra);
  $("#b-gps").hidden = true; $("#b-modo-nav").hidden = true;
  function desenhar() {
    const fs = [...sel.values()];
    G.dados("sel", { type: "FeatureCollection", features: fs.map((f) => ({ type: "Feature", geometry: f.geom, properties: { m: 1 } })) });
    qt.textContent = fs.length ? `${fs.length} talhão(ões) · ${G.num(resumoSelecao(fs).area, 2)} ha` : "nenhum selecionado";
    bOk.disabled = bLimpar.disabled = !fs.length;
  }
  sairSel = () => { sairSel = null; G.modoClique = null; barra.remove(); G.dados("sel"); $("#b-gps").hidden = false; $("#b-modo-nav").hidden = false; };
  G.modoClique = (ll) => { const f = G.talhaoEm(ll.lng, ll.lat); if (!f) return; if (!sel.delete(f.layer)) sel.set(f.layer, f); desenhar(); };
  bLimpar.onclick = () => { sel.clear(); desenhar(); };
  bOk.onclick = () => { const fs = [...sel.values()]; sairSel(); aoConfirmar(fs); };
  bX.onclick = () => { sairSel(); aoCancelar(); };
  desenhar();
}

function calcProducao(ini) {
  if (!ini) {
    const f = G.selecionado;
    ini = { area: +(f ? (G.paraNum(G.valor(f.layer, "Área talhão (ha)")) || G.areas[f.layer] || G.areaGeom(f.geom) / 1e4) : 10).toFixed(2),
      tch: f ? (G.paraNum(G.valor(f.layer, "TCH est.")) || G.paraNum(G.valor(f.layer, "TCH real")) || 80) : 80, atr: 135, carga: 75, moagem: 1800,
      sel: [], nota: f ? "Começa com o talhão selecionado." : "" };
  }
  const { c, params, cartoes } = painelCalc("Estimativa de produção", "Toneladas de cana e de ATR a partir da área, TCH e ATR esperados.");
  const area = param(params, "Área", ini.area, 1, "ha", calc), tch = param(params, "TCH", ini.tch, 1, "t/ha", calc), atr = param(params, "ATR", ini.atr, 1, "kg/t", calc);
  const carga = param(params, "Carga por viagem", ini.carga, 1, "t", calc), moagem = param(params, "Moagem diária", ini.moagem, 500, "t/dia", calc);
  if (temTchAtr()) {
    const b = el("button", "botao", "Selecionar talhões no mapa"); b.style.cssText = "width:100%;margin-bottom:10px";
    b.onclick = () => {
      const atual = { area: area.value, tch: tch.value, atr: atr.value, carga: carga.value, moagem: moagem.value, sel: ini.sel, nota: ini.nota };
      selecionarTalhoes(atual.sel, (fs) => {
        const r = resumoSelecao(fs), falta = [r.tch ? "" : "TCH", r.atr ? "" : "ATR"].filter(Boolean).join(" e ");
        calcProducao({ ...atual, sel: fs, area: +r.area.toFixed(2), tch: r.tch ? +r.tch.toFixed(1) : "", atr: r.atr ? +r.atr.toFixed(1) : "",
          nota: `${r.n} talhão(ões). TCH (estimado ou real) em ${r.nTch}; ATR (média do histórico) em ${r.nAtr}.`
            + (falta ? ` ${falta} não encontrado: preencha à mão ou deixe vazio.` : "") });
      }, () => calcProducao(atual));
    };
    c.insertBefore(b, params);
  }
  if (ini.nota) c.insertBefore(el("p", "suave", ini.nota), params);
  const vt = cartao(cartoes, "Cana", "verde"), va = cartao(cartoes, "ATR total", "amarelo"), vc = cartao(cartoes, "Viagens", "laranja"), vd = cartao(cartoes, "Dias de moagem");
  function calc() { const t = (+area.value || 0) * (+tch.value || 0), tem = tch.value !== "";
    vt.textContent = tem ? G.num(t) + " t" : "–"; va.textContent = tem && atr.value !== "" ? G.num(t * (+atr.value || 0) / 1000) + " t" : "–";
    vc.textContent = tem ? G.num(Math.ceil(t / Math.max(1, +carga.value || 75))) : "–"; vd.textContent = tem ? G.num(t / Math.max(1, +moagem.value || 1), 1) : "–"; }
  calc();
}
async function elevacoes(pts) {   // Open-Meteo (Copernicus 90 m), até 100 pontos por consulta
  const saida = [];
  for (let i = 0; i < pts.length; i += 100) {
    const lote = pts.slice(i, i + 100);
    const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lote.map((p) => p[1].toFixed(5)).join(",")}&longitude=${lote.map((p) => p[0].toFixed(5)).join(",")}`);
    if (!r.ok) throw new Error("elevação " + r.status);
    saida.push(...(await r.json()).elevation);
  }
  return saida;
}
// ---------------------------------------------------------------- perfil de elevação (igual ao GSI Earth)
// elevacao/analise.py + janela/painel_perfil.py: o Copernicus GLO-90 vem em degraus de ~90 m, então a curva é
// suavizada (gaussiana na escala da célula) e desenhada com cúbica monótona, sem picos pontudos; a declividade é
// medida numa base de uma célula. Fechar o painel apaga a linha traçada.
const CELULA_M = 90, CLASSES_GRAUS = [[0, 3], [3, 6], [6, 9], [9, 12], [12, 20], [20, 90]];
const CORES_GRAUS = ["#16a34a", "#84cc16", "#eab308", "#f59e0b", "#f97316", "#dc2626"];
function suavizar(d, h, sigma) {
  const n = h.length; if (n < 3) return h.slice();
  const s = sigma ?? Math.max(CELULA_M / 2, 0.8 * ((d[n - 1] - d[0]) / (n - 1) || 1)), out = [];
  for (let i = 0; i < n; i++) {
    let soma = 0, peso = 0, j = i;
    while (j > 0 && d[i] - d[j - 1] <= 3 * s) j--;
    for (; j < n && d[j] - d[i] <= 3 * s; j++) { const w = Math.exp(-0.5 * ((d[j] - d[i]) / s) ** 2); soma += w * h[j]; peso += w; }
    out.push(soma / peso);
  }
  return out;
}
function declividade(d, h) {
  const n = h.length;
  return h.map((_, i) => {
    let a = i, b = i;
    while (a > 0 && d[i] - d[a] < CELULA_M / 2) a--;
    while (b < n - 1 && d[b] - d[i] < CELULA_M / 2) b++;
    const base = d[b] - d[a];
    return base > 0 ? Math.atan(Math.abs(h[b] - h[a]) / base) * 180 / Math.PI : 0;
  });
}
function pct(v, q) { if (v.length === 1) return v[0]; const k = (v.length - 1) * q / 100, i = Math.floor(k); return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (k - i); }
function resumo(vals) {
  const v = vals.slice().sort((a, b) => a - b), media = v.reduce((s, x) => s + x, 0) / v.length;
  return { min: v[0], max: v[v.length - 1], media, mediana: pct(v, 50), p90: pct(v, 90) };
}
const corGrau = (g) => { for (let i = 0; i < CLASSES_GRAUS.length; i++) if (g < CLASSES_GRAUS[i][1]) return CORES_GRAUS[i]; return CORES_GRAUS[CORES_GRAUS.length - 1]; };
const fm = (v) => G.num(v, 0) + " m";
const fg = (v) => { const p = Math.tan(Math.min(v, 89) * Math.PI / 180) * 100; return `${G.num(v, 1)}° (${G.num(p, p < 10 ? 1 : 0)}%)`; };
function curvaMonotona(pts) {   // Fritsch–Carlson: passa por todos os pontos sem ultrapassar picos e vales
  const n = pts.length; let s = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  if (n < 3) return s + pts.slice(1).map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); m.push(dx[i] ? (pts[i + 1][1] - pts[i][1]) / dx[i] : 0); }
  const t = [m[0]]; for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2); t.push(m[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], q = a * a + b * b;
    if (q > 9) { const k = 3 / Math.sqrt(q); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3, [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    s += `C${(x0 + h).toFixed(1)},${(y0 + t[i] * h).toFixed(1)} ${(x1 - h).toFixed(1)},${(y1 - t[i + 1] * h).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
  }
  return s;
}
let marcaPerfil = null;
function marcarPerfil(ll) {
  if (!ll) { marcaPerfil?.remove(); marcaPerfil = null; return; }
  if (!marcaPerfil) { const d = el("div", "vtx ctr"); d.style.pointerEvents = "none"; marcaPerfil = new maplibregl.Marker({ element: d }).setLngLat(ll).addTo(G.mapa); }
  else marcaPerfil.setLngLat(ll);
}
function graficoPerfil(r) {
  const NS = "http://www.w3.org/2000/svg", W = 340, H = 178, FAIXA = 8, A = { l: 46, t: 12, r: W - 8, b: H - 30 - FAIXA };
  const { d, h, graus } = r, tot = d[d.length - 1] || 1, lo = Math.min(...h), hi = Math.max(...h), folga = Math.max((hi - lo) * 0.12, 1), lv = lo - folga, hv = hi + folga;
  const X = (v) => A.l + (A.r - A.l) * v / tot, Y = (v) => A.b - (A.b - A.t) * (v - lv) / (hv - lv);
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "perf-graf");
  let s = `<defs><linearGradient id="pg-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--laranja)" stop-opacity=".47"/><stop offset=".45" stop-color="var(--amarelo)" stop-opacity=".31"/><stop offset="1" stop-color="var(--verde)" stop-opacity=".07"/></linearGradient>
    <linearGradient id="pg-l" gradientUnits="userSpaceOnUse" x1="0" y1="${A.t}" x2="0" y2="${A.b}"><stop offset="0" stop-color="var(--laranja)"/><stop offset=".5" stop-color="var(--amarelo)"/><stop offset="1" stop-color="var(--verde)"/></linearGradient></defs>`;
  for (let k = 0; k < 4; k++) { const y = A.t + (A.b - A.t) * k / 3; s += `<line class="grade" x1="${A.l}" x2="${A.r}" y1="${y}" y2="${y}"/><text x="${A.l - 5}" y="${y + 3.5}" text-anchor="end">${fm(hv - (hv - lv) * k / 3)}</text>`; }
  const fy = A.b + 3;
  for (let i = 0; i < d.length - 1; i++) s += `<rect x="${X(d[i]).toFixed(1)}" y="${fy}" width="${(X(d[i + 1]) - X(d[i]) + 0.6).toFixed(1)}" height="${FAIXA}" fill="${corGrau((graus[i] + graus[i + 1]) / 2)}"/>`;
  const yb = fy + FAIXA + 12;
  s += `<text x="${A.l}" y="${yb}">0</text>`;
  for (let k = 1; k <= 3; k++) s += `<text x="${A.l + (A.r - A.l) * k / 3}" y="${yb}" text-anchor="${k === 3 ? "end" : "middle"}">${G.km(tot * k / 3)}</text>`;
  const pts = d.map((v, i) => [X(v), Y(h[i])]), linha = curvaMonotona(pts);
  s += `<path class="preench" d="${linha}L${pts[pts.length - 1][0].toFixed(1)},${A.b}L${A.l},${A.b}Z" fill="url(#pg-f)"/>`;
  s += `<path class="curva" d="${linha}" fill="none" stroke="url(#pg-l)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" pathLength="2000"/>`;
  for (const [alvo, cor, rot, dy] of [[hi, "var(--laranja)", "máx", -9], [lo, "var(--verde)", "mín", 15]]) {
    const i = h.indexOf(alvo), x = X(d[i]), y = Y(alvo), tx = Math.min(Math.max(x, A.l + 34), A.r - 34);
    const ty = y + dy < A.t + 14 ? y + 15 : y + dy > A.b - 2 ? y - 9 : y + dy;   // sem encostar no eixo
    s += `<circle cx="${x}" cy="${y}" r="4.5" fill="${cor}" stroke="var(--sup)" stroke-width="2"/><text class="rot-ext" x="${tx}" y="${ty}" text-anchor="middle" style="fill:${cor}">${rot} ${fm(alvo)}</text>`;
  }
  s += `<g id="pg-hv" opacity="0"><line id="pg-l1" y1="${A.t}" y2="${fy + FAIXA}" stroke="var(--texto2)" stroke-dasharray="3 3"/><circle id="pg-pt" r="5.5" stroke="var(--sup)" stroke-width="2"/>
    <rect id="pg-cx" class="caixa" y="${A.t + 1}" height="20" rx="6"/><text id="pg-tx" class="txt-caixa" y="${A.t + 15}"></text></g>`;
  svg.innerHTML = s;
  const hv_ = svg.querySelector("#pg-hv"), l1 = svg.querySelector("#pg-l1"), pt = svg.querySelector("#pg-pt"), cx = svg.querySelector("#pg-cx"), tx = svg.querySelector("#pg-tx");
  const mover = (ev) => {
    const b = svg.getBoundingClientRect(), x = Math.min(Math.max((ev.clientX - b.left) / b.width * W, A.l), A.r), dist = (x - A.l) / (A.r - A.l) * tot;
    let i = 0; for (let k = 1; k < d.length; k++) if (Math.abs(d[k] - dist) < Math.abs(d[i] - dist)) i = k;
    const px = X(d[i]), py = Y(h[i]);
    l1.setAttribute("x1", px); l1.setAttribute("x2", px); pt.setAttribute("cx", px); pt.setAttribute("cy", py); pt.setAttribute("fill", corGrau(graus[i]));
    tx.textContent = `${fm(h[i])} · ${G.km(d[i])} · ${fg(graus[i])}`;
    const w = tx.getComputedTextLength() + 14, esq = px + 8 + w > A.r ? px - 8 - w : px + 8;
    cx.setAttribute("x", esq); cx.setAttribute("width", w); tx.setAttribute("x", esq + 7);
    hv_.setAttribute("opacity", 1); marcarPerfil(r.coords[i]);
  };
  svg.addEventListener("pointerdown", (ev) => { svg.setPointerCapture(ev.pointerId); mover(ev); });
  svg.addEventListener("pointermove", mover);
  return svg;
}
function calcPerfil() {
  G.editar({ forma: "linha", titulo: "Perfil: desenhe a linha", aoConcluir: async (g) => {
    const cs = g.coordinates, total = G.comprimento(cs), n = Math.round(Math.min(400, Math.max(100, total / 30 + 1)));
    const amostras = [], dists = [];
    for (let k = 0; k < n; k++) {   // pontos igualmente espaçados ao longo da linha (perfil.amostrar)
      const alvo = total * k / (n - 1); let acc = 0;
      for (let i = 1; i < cs.length; i++) { const dd = G.dist(cs[i - 1], cs[i]);
        if (acc + dd >= alvo || i === cs.length - 1) { const t = dd ? Math.min(1, (alvo - acc) / dd) : 0; amostras.push([cs[i - 1][0] + (cs[i][0] - cs[i - 1][0]) * t, cs[i - 1][1] + (cs[i][1] - cs[i - 1][1]) * t]); break; }
        acc += dd; }
      dists.push(alvo);
    }
    G.dados("rascunho", { type: "Feature", geometry: g, properties: {} });
    const c = $("#calc-conteudo"), cab = el("div", "perf-cab"), novo = el("button", "b-novo", "Nova linha");
    novo.onclick = () => { G.fecharPainel(); calcPerfil(); };
    cab.append(el("h4", "titulo", "Perfil de elevação"), novo);
    c.replaceChildren(cab, el("p", "suave perf-sub", "Altitudes do Copernicus 90 m, suavizadas · declividade em graus e %"), el("p", "suave", `Buscando ${n} altitudes ao longo de ${G.km(total)}…`));
    G.abrirPainel("#p-calc", true);
    let z;
    try { z = await elevacoes(amostras); } catch (e) { c.lastChild.replaceWith(el("p", "aviso-txt", "Sem internet para a elevação (" + e.message + ").")); return; }
    if (G.painelAberto !== "#p-calc") return;
    const hh = suavizar(dists, z.map(Number)), graus = declividade(dists, hh), a = resumo(hh), dc = resumo(graus);
    let sobe = 0, desce = 0; for (let i = 1; i < hh.length; i++) { const dz = hh[i] - hh[i - 1]; if (dz > 0) sobe += dz; else desce -= dz; }
    const r = { d: dists, h: hh, graus, coords: amostras };
    const cartoes = el("div", "perf-cartoes");
    for (const [rot, val, tom] of [["Distância", G.km(total), ""], ["Mínima", fm(a.min), "verde"], ["Máxima", fm(a.max), "laranja"],
      ["Subida ↗", fm(sobe), "amarelo"], ["Descida ↘", fm(desce), "verde"], ["Desnível", fm(hh[hh.length - 1] - hh[0]), ""],
      ["Declive médio", fg(dc.media), "amarelo"], ["Declive P90", fg(dc.p90), "laranja"], ["Declive máx.", fg(dc.max), "laranja"]]) {
      const q = el("div", "metrica"); q.append(el("small", null, rot), el("b", "valor " + tom, val)); cartoes.append(q);
    }
    const faixas = el("div", "faixas"); faixas.append(el("p", "rotulo-campo", "DECLIVE NO TRAJETO"));
    CLASSES_GRAUS.forEach(([lo, hi], k) => {
      const p = 100 * graus.filter((g) => (g >= lo && g < hi) || (hi === 90 && g >= hi)).length / graus.length;
      const lin = el("div", "faixa"), barra = el("i"), em = el("em"); em.style.width = Math.max(p > 0 ? 2 : 0, p) + "%"; em.style.background = CORES_GRAUS[k]; barra.append(em);
      lin.append(el("span", null, hi < 90 ? `${lo}–${hi}°` : `> ${lo}°`), barra, el("b", null, G.num(p, 0) + "%")); faixas.append(lin);
    });
    c.lastChild.remove();
    c.append(cartoes, graficoPerfil(r), faixas);
  } });
}
document.addEventListener("gsi-fechou", (e) => {   // fechar o perfil (ou a elevação da área) apaga o traçado
  if (e.detail !== "#p-calc") return;
  marcarPerfil(null);
  if (!G.navegando) G.dados("rascunho");
});
function calcElevArea() {
  G.editar({ forma: "poligono", titulo: "Elevação: desenhe a área", aoConcluir: async (g) => {
    const anel = g.coordinates[0], xs = anel.map((p) => p[0]), ys = anel.map((p) => p[1]);
    const [w, s_, e, n] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], pts = [];
    for (let k = 14; pts.length < 60 && k <= 40; k += 6) { pts.length = 0;
      for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) { const p = [w + (e - w) * (i + 0.5) / k, s_ + (n - s_) * (j + 0.5) / k]; if (G.dentroAnel(p[0], p[1], anel)) pts.push(p); } }
    const { c, cartoes } = painelCalc("Elevação da área", `${G.num(G.area(anel) / 1e4, 2)} ha, ${pts.length} pontos amostrados (modelo de 90 m).`);
    let z;
    try { z = await elevacoes(pts.slice(0, 300)); } catch (er) { c.append(el("p", "aviso-txt", "Sem internet para a elevação (" + er.message + ").")); return; }
    const o = z.slice().sort((a, b) => a - b), q = (t) => o[Math.min(o.length - 1, Math.floor(t * (o.length - 1)))];
    cartao(cartoes, "Média", "verde").textContent = G.num(o.reduce((s, x) => s + x, 0) / o.length, 0) + " m";
    cartao(cartoes, "Mediana").textContent = G.num(q(0.5)) + " m";
    cartao(cartoes, "Mínima / máxima", "amarelo").textContent = `${G.num(o[0])} / ${G.num(o[o.length - 1])} m`;
    cartao(cartoes, "P10 / P90", "laranja").textContent = `${G.num(q(0.1))} / ${G.num(q(0.9))} m`;
  } });
}

// ================================================================ legenda (botão do rodapé, ao lado da calculadora)
$("#b-legenda").onclick = () => { G.fecharLista(); if (G.painelAberto === "#p-legenda") return G.fecharPainel(); G.fecharAba(); G.abrirPainel("#p-legenda"); };

// ================================================================ radar de chuva (RainViewer, só o passado)
let radar = { ids: [], tempos: [], timer: null, atual: 0 };
document.addEventListener("gsi-economia", (e) => { if (e.detail && G.mapa) radarDesligar(); });
G.radarDesligar = () => radarDesligar();
function radarDesligar() {
  clearTimeout(radar.timer);
  radar.ids.forEach((id) => { if (G.mapa.getLayer(id)) G.mapa.removeLayer(id); if (G.mapa.getSource(id)) G.mapa.removeSource(id); });
  radar = { ids: [], tempos: [], timer: null, atual: 0 }; $("#selo-radar").hidden = true; $("#b-radar").classList.remove("sel");
}
function radarMostrar(i) {
  radar.ids.forEach((id, k) => G.mapa.setPaintProperty(id, "raster-opacity", k === i ? 0.7 : 0));
  const d = new Date(radar.tempos[i] * 1000), p = (x) => String(x).padStart(2, "0"), hoje = new Date().toDateString() === d.toDateString();
  $("#selo-radar").textContent = `Radar · ${hoje ? "hoje" : p(d.getDate()) + "/" + p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}` + (i === radar.ids.length - 1 ? " (mais recente)" : "");
}
function radarPasso() {
  radar.atual = (radar.atual + 1) % radar.ids.length; radarMostrar(radar.atual);
  radar.timer = setTimeout(radarPasso, radar.atual === radar.ids.length - 1 ? 2000 : 600);
}
$("#b-radar").onclick = async () => {
  if (radar.ids.length) return radarDesligar();
  $("#b-radar").classList.add("sel");
  try {
    const j = await (await fetch("https://api.rainviewer.com/public/weather-maps.json")).json();
    if (!$("#b-radar").classList.contains("sel") || radar.ids.length) return;   // desligado (ou ligado de novo) enquanto baixava
    const quadros = (j.radar?.past || []).slice(-8), host = j.host || "https://tilecache.rainviewer.com";
    if (!quadros.length) throw new Error("sem quadros");
    quadros.forEach((f, k) => {
      const id = "radar" + k;
      G.mapa.addSource(id, { type: "raster", tiles: [`${host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`], tileSize: 256, maxzoom: 7 });
      G.mapa.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": 0, "raster-fade-duration": 0 } }, "talhoes-cor");
      radar.ids.push(id); radar.tempos.push(f.time);
    });
    radar.atual = radar.ids.length - 1; radarMostrar(radar.atual); $("#selo-radar").hidden = false;
    radar.timer = setTimeout(radarPasso, 1500);
    if (G.mapa.getZoom() > 9) G.mapa.easeTo({ zoom: 8.5 });
  } catch (e) { radarDesligar(); G.aviso("Radar indisponível (" + e.message + ")."); }
};

// ================================================================ limpar tudo
const algoAtivo = () => G.editando?.() || G.contagem?.rascunho > 0 || !$("#f-limpar").hidden || (G.contagem?.rota > 0 && !G.navegando)
  || !!G.selecionado || G.painelAberto === "#p-ponto";
setInterval(() => { $("#b-limpar").hidden = G.navegando || !algoAtivo(); }, 500);
$("#b-limpar").onclick = () => {
  G.sairEditor?.();
  if (!$("#f-limpar").hidden) $("#f-limpar").click();
  G.limparRota?.(); G.dados("rota"); G.dados("rascunho");
  if (G.painelAberto) G.fecharPainel(); G.fecharAba?.(); G.fecharLista();
  G.marcarSelecao(null);
};

// ================================================================ clima (Open-Meteo)
const WMO = [[0, "☀️", "Céu limpo"], [2, "🌤️", "Poucas nuvens"], [3, "☁️", "Nublado"], [48, "🌫️", "Neblina"], [57, "🌦️", "Garoa"], [67, "🌧️", "Chuva"],
  [77, "🌨️", "Neve"], [82, "🌦️", "Pancadas de chuva"], [86, "🌨️", "Pancadas de neve"], [99, "⛈️", "Trovoada"]];
const desc = (c) => WMO.find((w) => c <= w[0]) || [0, "❔", "Indefinido"];
let clima = null, climaEm = 0;
async function buscarClima() {
  const c = G.pos ? [G.pos.x, G.pos.y] : G.mapa.getCenter().toArray();
  const q = new URLSearchParams({ latitude: c[1].toFixed(3), longitude: c[0].toFixed(3), timezone: "auto", forecast_days: 7,
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum" });
  const j = await (await fetch("https://api.open-meteo.com/v1/forecast?" + q)).json();
  clima = j; climaEm = Date.now(); G.clima = j; G.atualizarFaixa?.();
  $("#temp").textContent = Math.round(j.current.temperature_2m) + "°";
  return j;
}
G.atualizarClima = () => buscarClima().catch(() => {});
setInterval(() => { if (document.visibilityState === "visible" && G.mapa) G.atualizarClima(); }, 15 * 60 * 1000);
$("#b-clima").onclick = async () => {
  const caixa = $("#clima-conteudo"); caixa.replaceChildren(el("h4", "titulo", "Clima"), el("p", "suave", "Carregando…"));
  G.abrirPainel("#p-clima");
  let j;
  try { j = Date.now() - climaEm < 10 * 60 * 1000 && clima ? clima : await buscarClima(); } catch { caixa.lastChild.textContent = "Sem internet para a previsão."; return; }
  const a = j.current, [, ic, tx] = desc(a.weather_code);
  caixa.replaceChildren(el("h4", "titulo", "Clima " + (G.pos ? "na sua posição" : "no centro do mapa")));
  const at = el("div", "clima-atual"); at.append(el("span", "ic", ic)); const t = el("div"); t.append(el("b", null, Math.round(a.temperature_2m) + "°"), el("p", null, tx)); at.append(t); caixa.append(at);
  const gm = el("div", "grade-met");
  for (const [r, v] of [["Sensação", Math.round(a.apparent_temperature) + "°"], ["Umidade", a.relative_humidity_2m + "%"], ["Vento", Math.round(a.wind_speed_10m) + " km/h"],
    ["Rajada", Math.round(a.wind_gusts_10m) + " km/h"], ["Chuva agora", G.num(a.precipitation, 1) + " mm"]]) { const m = el("div", "metrica"); m.append(el("b", null, v), el("small", null, r)); gm.append(m); }
  caixa.append(gm, el("p", "rotulo-campo", "PRÓXIMOS DIAS"));
  const d = j.daily, mn = Math.min(...d.temperature_2m_min), mx = Math.max(...d.temperature_2m_max), ul = el("ul", "dias");
  d.time.forEach((dia, i) => {
    const dt = new Date(dia + "T12:00:00"), nome = i === 0 ? "Hoje" : dt.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
    const li = el("li"); li.append(el("span", "d", nome), el("span", "ic", desc(d.weather_code[i])[1]),
      el("span", "chuva", `💧${d.precipitation_probability_max[i] ?? 0}% ${d.precipitation_sum[i] >= 0.1 ? G.num(d.precipitation_sum[i], d.precipitation_sum[i] < 1 ? 1 : 0) + " mm" : ""}`));
    const fx = el("span", "faixa-t"), b = el("span", "barra-t"), i_ = el("i");
    i_.style.left = ((d.temperature_2m_min[i] - mn) / Math.max(1, mx - mn) * 100) + "%"; i_.style.right = (100 - (d.temperature_2m_max[i] - mn) / Math.max(1, mx - mn) * 100) + "%";
    b.append(i_); fx.append(el("span", null, Math.round(d.temperature_2m_min[i]) + "°"), b, el("span", null, Math.round(d.temperature_2m_max[i]) + "°"));
    li.append(fx); ul.append(li);
  });
  caixa.append(ul, el("p", "rodape-txt", "Previsão: Open-Meteo"));
};
})();
