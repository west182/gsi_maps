// GSI Maps — navegação dentro do app: câmera 3D que gira com o rumo e acompanha a posição, instrução da próxima
// manobra (OSRM steps, em português), velocímetro, tempo/distância restantes, recálculo ao sair da rota e chegada.
"use strict";
(() => {
const G = window.G, $ = G.$, pref = G.pref;
let rota = null, passos = [], destino = null, nomeDestino = "", fora = 0, recalculando = false, travaTela = null, ultimoRecalc = null;
let acompanhar = true, idxAnt = 0, chegou = false, ultimoRumo = 0, livre = false;
G.navegando = false;

// ---------------------------------------------------------------- instruções (OSRM maneuver -> português)
const LADO = { left: "à esquerda", right: "à direita", "slight left": "levemente à esquerda", "slight right": "levemente à direita",
  "sharp left": "fechado à esquerda", "sharp right": "fechado à direita", straight: "em frente", uturn: "e faça o retorno" };
function instrucao(p) {
  const m = p.maneuver || {}, mod = m.modifier || "", via = p.name ? ` na ${p.name}` : "", lado = LADO[mod] || "";
  switch (m.type) {
    case "depart": return `Siga${p.name ? " pela " + p.name : ""}`;
    case "arrive": return "Chegada ao destino";
    case "roundabout": case "rotary": return `Na rotatória, pegue a ${m.exit || 1}ª saída${via}`;
    case "exit roundabout": case "exit rotary": return `Saia da rotatória${via}`;
    case "merge": return `Entre ${lado}${via}`.replace("  ", " ");
    case "on ramp": return `Pegue o acesso ${lado}${via}`;
    case "off ramp": return `Pegue a saída ${lado}${via}`;
    case "fork": return `Na bifurcação, mantenha-se ${lado}${via}`;
    case "end of road": return `No fim da via, vire ${lado}${via}`;
    case "continue": case "new name": return mod === "straight" || !mod ? `Continue${via}` : `Continue ${lado}${via}`;
    default: return mod === "uturn" ? "Faça o retorno" : mod === "straight" ? `Siga em frente${via}` : `Vire ${lado}${via}`;
  }
}
const SETAS = {
  straight: '<path d="M12 21V4m-6 6 6-6 6 6"/>', left: '<path d="M17 21v-8a4 4 0 0 0-4-4H5m5-5L5 9l5 5"/>', right: '<path d="M7 21v-8a4 4 0 0 1 4-4h8m-5-5 5 5-5 5"/>',
  "slight left": '<path d="M15 21v-7L7 6m0 6V6h6"/>', "slight right": '<path d="M9 21v-7l8-8m0 6V6h-6"/>',
  "sharp left": '<path d="M16 3v10l-9 7m0-6v6h6"/>', "sharp right": '<path d="M8 3v10l9 7m0-6v6h-6"/>',
  uturn: '<path d="M8 21V9a5 5 0 0 1 10 0v4m-4-3 4 4 4-4"/>', arrive: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  roundabout: '<circle cx="12" cy="10" r="4"/><path d="M12 14v7M16 10h5m-3-3 3 3-3 3"/>',
};
const seta = (p) => { const m = p?.maneuver || {}; const k = m.type === "arrive" ? "arrive" : /round|rotary/.test(m.type || "") ? "roundabout" : (m.modifier || "straight");
  return `<svg viewBox="0 0 24 24">${SETAS[k] || SETAS.straight}</svg>`; };

// ---------------------------------------------------------------- voz da navegação (liga/desliga no botão 🔊 e em Configurações › Rota)
const vozNav = () => pref.navVoz !== false && "speechSynthesis" in window && !G.emTour;
function dizer(txt) {
  if (!vozNav()) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(G.paraFala ? G.paraFala(txt) : txt);   // códigos de fazenda: "trinta zero dez"
    u.lang = "pt-BR"; const v = G.vozPt?.(); if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch {}
}
const distFalada = (d) => { if (d < 950) return `${Math.max(50, Math.round(d / 50) * 50)} metros`;
  const km = Math.round(d / 100) / 10; return `${String(km).replace(".", ",")} ${km === 1 ? "quilômetro" : "quilômetros"}`; };
let falado = { idx: -1, longe: false, perto: false };
function falarManobra(s, d, kmh) {
  if (!vozNav() || !s || s.maneuver?.type === "arrive" || s.maneuver?.type === "depart") return;
  if (falado.idx !== s.idx) falado = { idx: s.idx, longe: false, perto: false };
  const longe = kmh > 60 ? 1000 : 400, perto = kmh > 60 ? 150 : 60, txt = instrucao(s);
  if (!falado.perto && d <= perto) { falado.perto = falado.longe = true; dizer(txt); }
  else if (!falado.longe && d <= longe && d > perto * 1.5) { falado.longe = true; dizer(`Em ${distFalada(d)}, ${txt.charAt(0).toLowerCase() + txt.slice(1)}`); }
}
function botaoVoz() { const b = $("#nav-voz"); if (b) { b.textContent = pref.navVoz !== false ? "🔊" : "🔇"; b.setAttribute("aria-label", pref.navVoz !== false ? "Voz ligada" : "Voz desligada"); } }
G.botaoVozNav = botaoVoz;

// ---------------------------------------------------------------- geometria ao longo da rota
let acum = [];
function prepararRota(r) {
  rota = r; acum = [0];
  for (let i = 1; i < r.coords.length; i++) acum.push(acum[i - 1] + G.dist(r.coords[i - 1], r.coords[i]));
  passos = (r.legs || []).flatMap((l) => l.steps || []).map((s) => ({ ...s, pos: s.maneuver.location, idx: maisPerto(s.maneuver.location, 0, r.coords.length).i }));
  idxAnt = 0; fora = 0;
}
function maisPerto(p, de, ate) {   // segmento mais próximo (projeção local) em [de, ate)
  let melhor = { d: Infinity, i: de, t: 0 };
  const k = 111320, kx = k * Math.cos(p[1] * Math.PI / 180);
  for (let i = Math.max(0, de); i < Math.min(ate, rota.coords.length - 1); i++) {
    const a = rota.coords[i], b = rota.coords[i + 1];
    const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * k, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * k;
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < melhor.d) melhor = { d, i, t };
  }
  return melhor;
}
function desenhar(i, t) {   // trecho percorrido em cinza, restante em azul
  const c = rota.coords, ponto = [c[i][0] + (c[i + 1 < c.length ? i + 1 : i][0] - c[i][0]) * t, c[i][1] + (c[i + 1 < c.length ? i + 1 : i][1] - c[i][1]) * t];
  G.dados("rota", { type: "FeatureCollection", features: [
    { type: "Feature", geometry: { type: "LineString", coordinates: c.slice(0, i + 1).concat([ponto]) }, properties: { cor: "#9aa5b1", sel: false } },
    { type: "Feature", geometry: { type: "LineString", coordinates: [ponto].concat(c.slice(i + 1)) }, properties: { cor: "#1a73e8", sel: true } }] });
}

// ---------------------------------------------------------------- velocímetro
function velocimetro(kmh) {
  $("#vel").textContent = Math.round(kmh);
  $(".velocimetro").classList.toggle("rapido", kmh > 80);
  const ang = Math.min(1, kmh / 120) * 270 * Math.PI / 180, x = 60 + 50 * Math.cos(ang), y = 60 + 50 * Math.sin(ang);
  $("#vel-arco").setAttribute("d", kmh < 0.5 ? "" : `M110 60 A50 50 0 ${ang > Math.PI ? 1 : 0} 1 ${x.toFixed(1)} ${y.toFixed(1)}`);
}

// ---------------------------------------------------------------- ciclo a cada posição
function aCadaPosicao(p) {
  if (!G.navegando) return;
  if (livre) return posLivre(p);
  if (!rota) return;
  const aqui = [p.x, p.y];
  velocimetro((p.speed || 0) * 3.6);
  const m = maisPerto(aqui, Math.max(0, idxAnt - 30), rota.coords.length);
  const tolerancia = Math.max(45, Math.min(120, (p.acc || 20) * 1.5));
  // fora da rota: recalcula, mas não de novo enquanto não andar 150 m (no talhão/carreador fora do mapa de ruas
  // a rota nova começaria no mesmo ponto da estrada); até lá, tracejado até a estrada
  if (m.d > tolerancia) { if (++fora >= 3 && !recalculando && (!ultimoRecalc || G.dist(aqui, ultimoRecalc) > 150)) recalcular(aqui); }
  else { fora = 0; idxAnt = m.i; ultimoRecalc = null; }
  const i = fora ? idxAnt : m.i, t = fora ? 0 : m.t;
  if (m.d > tolerancia) { const a = rota.coords[m.i], b = rota.coords[Math.min(m.i + 1, rota.coords.length - 1)];
    G.dados("rascunho", { type: "Feature", geometry: { type: "LineString", coordinates: [aqui, [a[0] + (b[0] - a[0]) * m.t, a[1] + (b[1] - a[1]) * m.t]] }, properties: {} }); }
  else G.dados("rascunho");
  const feito = acum[i] + (acum[Math.min(i + 1, acum.length - 1)] - acum[i]) * t, total = acum[acum.length - 1], resta = Math.max(0, total - feito);
  desenhar(i, t);
  const durResta = rota.duracao * (total ? resta / total : 0);
  const eta = new Date(Date.now() + durResta * 1000);
  $("#nav-eta").textContent = eta.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  $("#nav-resta").textContent = `${G.km(resta)} · ${G.minutos(durResta)}${nomeDestino ? " · " + nomeDestino : ""}`;
  // próxima manobra
  const prox = passos.find((s) => s.idx > i || (s.idx === i && t < 0.5 && s.maneuver.type !== "depart")) || passos[passos.length - 1];
  if (prox) {
    const dProx = Math.max(0, acum[prox.idx] - feito);
    $("#nav-dist").textContent = G.km(dProx);
    $("#nav-instr").textContent = instrucao(prox);
    $("#nav-seta").innerHTML = seta(prox);
    falarManobra(prox, dProx, (p.speed || 0) * 3.6);
  } else { $("#nav-dist").textContent = G.km(resta); $("#nav-instr").textContent = "Siga a rota"; $("#nav-seta").innerHTML = seta(null); }
  if (!chegou && G.dist(aqui, destino) < 35) {
    chegou = true; $("#nav-dist").textContent = "Você chegou"; $("#nav-instr").textContent = nomeDestino || "Destino"; $("#nav-seta").innerHTML = seta({ maneuver: { type: "arrive" } });
    navigator.vibrate?.([200, 100, 200]);
    dizer(`Você chegou${nomeDestino ? ": " + nomeDestino : " ao destino"}.`);
  }
  // câmera e seta: sempre no sentido da estrada (trecho mais próximo da rota), a tela gira junto e a seta aponta
  // para a frente da via; longe da rota (300 m+) e andando, vale o rumo do GPS
  let rumo = ultimoRumo;
  const k = m.i < rota.coords.length - 1 ? m.i : rota.coords.length - 2;
  if (m.d >= 300 && p.heading != null && p.speed > 1) rumo = p.heading;
  else if (k >= 0) { let j = k + 1; while (j < rota.coords.length - 1 && G.dist(rota.coords[k], rota.coords[j]) < 25) j++; rumo = G.rumo(rota.coords[k], rota.coords[j]); }
  ultimoRumo = rumo;
  G.marcadorEu()?.setRotation(rumo);
  if (acompanhar) {
    const kmh = (p.speed || 0) * 3.6, zoom = kmh > 70 ? 15.6 : kmh > 40 ? 16.3 : 17.2;
    G.mapa.easeTo({ center: aqui, bearing: rumo, pitch: 60, zoom, duration: 900, easing: (x) => x, padding: { top: innerHeight * 0.42, bottom: 60, left: 0, right: 0 } });
  }
}
async function recalcular(aqui) {
  recalculando = true; ultimoRecalc = aqui; $("#nav-instr").textContent = "Recalculando a rota…"; dizer("Recalculando a rota.");
  try {
    const ps = [aqui, destino];
    const r = (await G.calcularRotas(ps, G.opcRota ? G.opcRota() : { perfil: pref.perfil, evitar: pref.evitar, folga: pref.folga }))[0][0];
    prepararRota(r);
  } catch { G.aviso("Sem internet para recalcular: siga a rota antiga ou volte para ela."); fora = 0; }
  recalculando = false;
}

// ---------------------------------------------------------------- entrar / sair
G.iniciarNavegacao = async (r, nome) => {
  destino = r.coords[r.coords.length - 1]; nomeDestino = nome && nome !== "Minha localização" ? nome : ""; chegou = false;
  falado = { idx: -1, longe: false, perto: false }; botaoVoz();
  if (vozNav()) try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch {}   // iPhone: libera a voz no toque
  G.carregando("Preparando a navegação…");
  let comPassos = r;
  const temPassos = (r.legs || []).some((l) => l.steps?.length);   // rotas novas já vêm com as instruções
  if (!r.propria && !temPassos) try { [comPassos] = await G.consultarOSRM(r.pontos || [r.coords[0], destino], pref.perfil); } catch {}
  G.carregando("");
  prepararRota(comPassos);
  G.navegando = true; acompanhar = true; G.ajustarFundo();
  G.fecharPainel(true); G.fecharAba(); G.fecharLista?.();
  document.body.classList.add("navegando");
  $("#nav").hidden = false; $("#nav-recentrar").hidden = true;
  G.marcadorEu()?.getElement().classList.add("navegando");
  G.atualizarRotulos();
  try { travaTela = await navigator.wakeLock?.request("screen"); } catch {}
  G.iniciarGPS(true);
  dizer(`Navegação iniciada${nomeDestino ? " para " + nomeDestino : ""}.`);
  if (G.pos) aCadaPosicao(G.pos);
  else { $("#nav-instr").textContent = "Aguardando o GPS…"; G.mapa.easeTo({ center: rota.coords[0], pitch: 60, zoom: 16.5, bearing: G.rumo(rota.coords[0], rota.coords[Math.min(5, rota.coords.length - 1)]) }); }
};
function sair() {
  G.navegando = false; rota = null; livre = false; G.ajustarFundo(); try { speechSynthesis.cancel(); } catch {}
  document.body.classList.remove("navegando", "nav-livre");
  $("#nav").hidden = true;
  G.marcadorEu()?.getElement().classList.remove("navegando");
  G.dados("rota"); G.dados("rascunho"); ultimoRecalc = null; G.limparRota?.();
  travaTela?.release?.(); travaTela = null;
  G.mapa.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 700 });
  G.atualizarRotulos();
}
$("#nav-sair").onclick = sair;

// ---------------------------------------------------------------- modo navegação (sem rota)
// Botão da seta, acima do GPS: a câmera segue a seta de uma distância que mostra as fazendas em volta, sem satélite,
// com os nomes das fazendas, o velocímetro e, no topo, a fazenda e o talhão por onde está passando.
function ondeEstou(p) {
  const f = G.talhaoEm(p.x, p.y);
  if (!f) return ["Fora das fazendas", "Modo navegação"];
  const L = String(f.layer), id = String(+L.slice(2, 8)), faz = (G.fazendas || []).find((x) => String(x.id) === id);
  return [faz ? G.nomeFazenda(faz) : `Fazenda ${id}`, `QD${+L.slice(8, 11)} TA${+L.slice(11, 14)}`];
}
function posLivre(p) {
  const kmh = (p.speed || 0) * 3.6;
  velocimetro(kmh);
  const [a, b] = ondeEstou(p);
  $("#nav-dist").textContent = a; $("#nav-instr").textContent = b;
  $("#nav-eta").textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (p.heading != null && p.speed > 1) ultimoRumo = p.heading;   // parado: mantém o último rumo
  G.marcadorEu()?.setRotation(ultimoRumo);
  if (acompanhar) G.mapa.easeTo({ center: [p.x, p.y], bearing: ultimoRumo, pitch: 50, zoom: kmh > 70 ? 14.2 : kmh > 40 ? 14.7 : 15.2,
    duration: 900, easing: (x) => x, padding: { top: innerHeight * 0.35, bottom: 60, left: 0, right: 0 } });
}
G.iniciarModoNavegacao = async () => {
  if (G.navegando) return;
  livre = true; G.navegando = true; acompanhar = true; ultimoRumo = G.mapa.getBearing();
  G.fecharPainel(true); G.fecharAba(); G.fecharLista?.(); G.fecharFaixa?.();
  document.body.classList.add("navegando", "nav-livre"); G.ajustarFundo();
  $("#nav").hidden = false; $("#nav-recentrar").hidden = true;
  $("#nav-seta").innerHTML = '<svg viewBox="0 0 24 24"><path fill="#fff" d="M12 2.8 19.6 20.4 12 16.4 4.4 20.4z"/></svg>';
  $("#nav-dist").textContent = "Modo navegação"; $("#nav-instr").textContent = "Aguardando o GPS…";
  $("#nav-eta").textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); $("#nav-resta").textContent = "Modo navegação · sem rota";
  velocimetro(0);
  G.marcadorEu()?.getElement().classList.add("navegando");
  G.atualizarRotulos();
  try { travaTela = await navigator.wakeLock?.request("screen"); } catch {}
  G.iniciarGPS(true);
  if (G.pos) aCadaPosicao(G.pos);
};
$("#b-modo-nav").onclick = () => G.iniciarModoNavegacao();
$("#nav-voz").onclick = () => { pref.navVoz = pref.navVoz === false; G.salvarPref(); botaoVoz(); if (pref.navVoz) dizer("Voz ligada."); else try { speechSynthesis.cancel(); } catch {} };
$("#nav-recentrar").onclick = () => { acompanhar = true; $("#nav-recentrar").hidden = true; if (G.pos) aCadaPosicao(G.pos); };
document.addEventListener("gsi-arrastou", () => { if (G.navegando) { acompanhar = false; $("#nav-recentrar").hidden = false; } });
document.addEventListener("visibilitychange", async () => { if (G.navegando && document.visibilityState === "visible" && !travaTela) { try { travaTela = await navigator.wakeLock?.request("screen"); } catch {} } });
G.ouvintesPos.push(aCadaPosicao);
})();
