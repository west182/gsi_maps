// GSI Maps — faixa de status (ponta a ponta, embaixo das abas, como a barra do GSI Earth): notificações em rodízio
// (pendências, inbox, chat, alertas, colheita, clima e GPS); no tutorial vira a legenda falada. Também: escala da
// interface (cabe em qualquer tela), tela cheia (iPhone: instrução), Configurações em abas e o botão Meus lugares.
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el, pref = G.pref;

// ---------------------------------------------------------------- escala da interface
// Tudo que é botão/painel usa zoom = --ui. Automático: proporcional à tela (base 390 x 780 px), entre 0,78 e 1,2;
// a pessoa ainda multiplica em Configurações. Rótulos do mapa: --rot.
G.aplicarEscala = () => {
  const auto = Math.max(0.78, Math.min(1.2, Math.min(innerWidth / 390, innerHeight / 780)));
  const ui = Math.max(0.66, Math.min(1.5, auto * (+pref.escala || 0.85)));   // padrão: Pequena
  document.documentElement.style.setProperty("--ui", ui.toFixed(3));
  document.documentElement.style.setProperty("--rot", String(+pref.texto || 1));
  G.ui = ui;
  requestAnimationFrame(() => G.ajustarRodape?.());
};
G.aplicarEscala();
if (![1, 1.5].includes(+pref.tourVel)) { pref.tourVel = 1; G.salvarPref(); }
if (pref.tourAuto == null) pref.tourAuto = 10;
addEventListener("resize", () => { G.aplicarEscala(); G.ajustarFlutuantes?.(); });

// ---------------------------------------------------------------- tela cheia
// iPhone: Safari não tem tela cheia para páginas; só o app instalado (Tela de Início, "Abrir como App Web") abre sem
// as barras. Instalado (standalone) o botão some: já está no máximo que o iOS permite.
const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const comoApp = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches;
const emTelaCheia = () => !!(document.fullscreenElement || document.webkitFullscreenElement) || matchMedia("(display-mode: fullscreen)").matches;
G.iosApp = ios && comoApp();
$("#b-tela").hidden = G.iosApp;
document.documentElement.classList.toggle("como-app", comoApp());
$("#b-tela").onclick = async () => {
  const d = document.documentElement;
  if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); return; }
  if (!ios || /iPad/i.test(navigator.userAgent) || navigator.platform === "MacIntel") {
    try { if (d.requestFullscreen) { await d.requestFullscreen({ navigationUI: "hide" }); return; } if (d.webkitRequestFullscreen) { d.webkitRequestFullscreen(); return; } } catch {}
  }
  if (ios) return G.confirmar("Tela cheia no iPhone",
    "O Safari não deixa nenhum site ficar em tela cheia. Para abrir o GSI Maps sem as barras: 1) no Safari, toque em Compartilhar (□↑); 2) Adicionar à Tela de Início; 3) deixe ligado “Abrir como App Web”; 4) abra pelo ícone novo. Se você já tinha um ícone antigo, apague e adicione de novo.", "Entendi", "Fechar");
  G.confirmar("Tela cheia", "Este navegador não permite tela cheia. Instale o app pelo menu do navegador (Instalar app / Adicionar à tela inicial).", "Entendi", "Fechar");
};
const marcarTela = () => $("#b-tela").classList.toggle("ativo", emTelaCheia());
document.addEventListener("fullscreenchange", marcarTela); document.addEventListener("webkitfullscreenchange", marcarTela);

// ---------------------------------------------------------------- rodapé que sempre cabe
// Ferramentas encolhem (CSS flex); se ainda faltar espaço, tira o texto "Radar" e depois aperta os botões do clima.
// Último recurso (interface Grande/Maior em tela estreita): o rodapé encolhe sozinho até caber, sem sobrepor nada.
function ajustarRodape() {
  const r = $("#rodape"); if (!r) return;
  r.classList.remove("sem-txt-radar", "apertado"); r.style.zoom = "";
  const cabe = () => r.scrollWidth <= r.clientWidth + 1 && $("#b-clima").getBoundingClientRect().right <= innerWidth + 0.5;
  if (!cabe()) r.classList.add("sem-txt-radar");
  if (!cabe()) r.classList.add("apertado");
  if (!cabe()) {
    let z = (G.ui || 1) * r.clientWidth / r.scrollWidth * 0.99; r.style.zoom = z.toFixed(3);
    for (let k = 0; k < 8 && !cabe(); k++) { z *= 0.98; r.style.zoom = z.toFixed(3); }   // arredondamentos de borda/padding
  }
}
G.ajustarRodape = ajustarRodape;
addEventListener("resize", () => requestAnimationFrame(ajustarRodape));
new MutationObserver(() => requestAnimationFrame(ajustarRodape)).observe($("#temp"), { childList: true, characterData: true, subtree: true });
setTimeout(ajustarRodape, 300); document.fonts?.ready?.then(ajustarRodape);

// ---------------------------------------------------------------- faixa de status
const faixa = $("#faixa"), txt = $("#faixa-txt"), ctl = $("#faixa-ctl");
const ICONE = (c) => (c === 0 ? "☀️" : c <= 2 ? "🌤️" : c === 3 ? "☁️" : c <= 48 ? "🌫️" : c <= 67 ? "🌧️" : c <= 77 ? "❄️" : c <= 82 ? "🌦️" : "⛈️");
let legenda = null;   // tutorial: { texto }
G.legenda = (t) => { legenda = t == null ? null : { texto: t }; atualizarFaixa(); };
G.controlesTour = (bts) => { ctl.replaceChildren(...(bts || [])); ctl.hidden = !bts; faixa.classList.toggle("tour-on", !!bts); };
function pendencias() {
  const p = G.pendentes?.() || [], m = p.filter((x) => x.tipo === "medida").length, d = p.length - m, ed = G.editando?.();
  const msgs = [];
  if (m) msgs.push("Você tem medições pendentes para salvar");
  if (d) msgs.push("Você tem desenhos pendentes para salvar");
  if (ed && !G.emTour) msgs.push("Medição ou desenho em andamento: toque em Concluir");
  return { n: p.length + (ed ? 1 : 0), msgs };
}
// Faixa = lugar das notificações: cada item fica 5 s e passa para o próximo (pendências em vermelho primeiro, inbox,
// pessoas e chat, alertas, colheita conforme o tier, clima e GPS). No tutorial fica fixa na legenda.
// Toque abre a lista com todas as notificações e o resumo do que está no mapa (como o Resumo do GSI Earth);
// tocar de novo, ou fora, recolhe.
const T_ITEM = 5000;
let atual = null, desde = 0, colheita = null, temaColheita = null;
function carregarColheita() {   // resumo da safra pelo tema Colheita (só quem tem o tema no tier); legenda já traz a área
  if (colheita !== null || !G.indice?.temas || !G.feicoes?.length) return;
  colheita = [];
  if (!G.indice.temas.some((t) => t.id === "colheita")) return;
  G.lerTema("colheita").then((t) => {
    temaColheita = t;
    const meses = t.legenda.filter((x) => x.m), nao = t.legenda.find((x) => !x.m && /não colhid/i.test(x.t || ""));
    if (!meses.length) return;
    const colhido = meses.reduce((s, x) => s + (x.a || 0), 0), falta = nao?.a || 0, total = colhido + falta;
    const ano = meses.map((x) => x.g).sort().pop(), hoje = new Date(), mes = hoje.toLocaleDateString("pt-BR", { month: "long" });
    const it = [{ k: "colheita", t: `🌾 Colheita ${ano}: ${G.num(colhido, 0)} ha colhidos` + (total ? ` (${G.num((100 * colhido) / total, 0)}%)  ·  ${G.num(falta, 0)} ha a colher` : "") }];
    const m = meses.find((x) => x.m === mes && String(x.g) === String(hoje.getFullYear()));
    if (m?.a) it.push({ k: "colheita-mes", t: `🌾 Colhido em ${mes}: ${G.num(m.a, 0)} ha em ${G.num(m.n || 0)} talhões` });
    it.forEach((x) => (x.acao = () => { G.aplicarTema("colheita"); G.aviso("Tema Colheita no mapa."); }));
    colheita = it;
  }).catch(() => {});
}
function textoClima() {
  const c = G.clima?.current, partes = [];
  if (c && pref.faixaClima !== false) partes.push(`${ICONE(c.weather_code)} ${Math.round(c.temperature_2m)}°  ·  umidade ${Math.round(c.relative_humidity_2m)}%  ·  vento ${Math.round(c.wind_speed_10m)} km/h`);
  const pr = G.clima?.daily?.precipitation_probability_max?.[0]; if (pr != null && pref.faixaClima !== false) partes.push(`chuva hoje ${pr}%`);
  partes.push(G.pos ? `GPS ±${Math.round(G.pos.acc || G.pos.precisao || 0)} m` : "GPS desligado");
  if (pref.eco) partes.push("econômico");
  return partes.join("  ·  ");
}
function itensFaixa() {
  const out = [], { msgs } = pendencias();
  for (const t of msgs) out.push({ k: "pend:" + t, t: "⚠ " + t, cls: "fx-pend", acao: () => G.listarLugares() });
  out.push(...(G.itensRede?.() || []));
  carregarColheita(); if (colheita) out.push(...colheita);
  out.push({ k: "clima", t: textoClima(), acao: () => $("#b-clima")?.click() });
  return out;
}
let itens = [];
function atualizarFaixa() {
  const { n } = pendencias();
  const selo = $("#selo-lugares"); selo.hidden = !n; selo.textContent = n > 9 ? "9+" : n;
  faixa.classList.remove("fx-alerta", "fx-legenda", "fx-pend", "fx-novo");
  if (legenda) { fecharLista(); faixa.classList.add("fx-legenda"); txt.classList.remove("fx-sai"); txt.textContent = legenda.texto; atual = null; return; }
  itens = itensFaixa();
  const agora = Date.now();
  let i = itens.findIndex((x) => x.k === atual);
  if (i < 0) { i = 0; desde = agora; }
  else if (agora - desde >= T_ITEM && itens.length > 1) { i = (i + 1) % itens.length; desde = agora; }
  const it = itens[i];
  if (it.cls) faixa.classList.add(it.cls);
  if (it.k !== atual && atual !== null) {   // troca com transição curta
    txt.classList.add("fx-sai");
    setTimeout(() => { if (!legenda) { txt.textContent = (itens.find((x) => x.k === atual) || it).t; txt.classList.remove("fx-sai"); } }, 220);
  } else if (!txt.classList.contains("fx-sai")) txt.textContent = it.t;
  atual = it.k;
  if (aberta() && agora - montadaEm >= T_ITEM) montarNotif();
}
G.atualizarFaixa = atualizarFaixa;

// ---------------------------------------------------------------- lista expandida
const lista = $("#faixa-lista");
let montadaEm = 0;
const aberta = () => !lista.hidden;
function abrirLista() {
  if (legenda || G.emTour) return;
  montarNotif(); montarResumo(); G.expandiu("faixa", fecharLista);
  lista.hidden = false; faixa.classList.add("expandida");
  requestAnimationFrame(() => lista.classList.add("aberta"));
}
function fecharLista() {
  if (lista.hidden) return;
  G.recolheu("faixa"); lista.classList.remove("aberta"); faixa.classList.remove("expandida");
  setTimeout(() => { if (!lista.classList.contains("aberta")) lista.hidden = true; }, 200);
}
G.fecharFaixa = fecharLista;
function montarNotif() {
  montadaEm = Date.now();
  const box = $("#fx-notif"); box.replaceChildren(el("p", "rotulo-campo", "NOTIFICAÇÕES"));
  const its = itens.filter((x) => x.k !== "clima");
  if (!its.length) box.append(el("p", "dica", "Nada novo agora."));
  for (const it of its) {
    const b = el("button", "fx-item " + (it.cls || "")); b.append(el("span", null, it.t), el("em", null, "›"));
    b.onclick = () => { fecharLista(); it.acao?.(); };
    box.append(b);
  }
  // clima e GPS com mais detalhe
  const cl = $("#fx-clima"); cl.replaceChildren(el("p", "rotulo-campo", "CLIMA E GPS"));
  const c = G.clima?.current, d = G.clima?.daily, linha = (a, b) => { const x = el("div", "fx-linha"); x.append(el("span", null, a), el("b", null, b)); cl.append(x); };
  if (c) {
    linha(`${ICONE(c.weather_code)} Agora`, `${Math.round(c.temperature_2m)}°`);
    if (d?.temperature_2m_max?.[0] != null && d?.temperature_2m_min?.[0] != null) linha("Hoje", `mín. ${Math.round(d.temperature_2m_min[0])}° · máx. ${Math.round(d.temperature_2m_max[0])}°`);
    linha("Umidade", `${Math.round(c.relative_humidity_2m)}%`);
    linha("Vento", `${Math.round(c.wind_speed_10m)} km/h`);
    if (d?.precipitation_probability_max?.[0] != null) linha("Chance de chuva hoje", `${d.precipitation_probability_max[0]}%`);
  } else linha("Clima", "sem dados agora");
  linha("GPS", G.pos ? `±${Math.round(G.pos.acc || G.pos.precisao || 0)} m` : "desligado");
  if (G.pos?.speed > 0.5) linha("Velocidade", `${Math.round(G.pos.speed * 3.6)} km/h`);
  if (pref.eco) linha("Modo econômico", "ligado");
  const bc = el("button", "link-mini", "Previsão completa ›"); bc.onclick = () => { fecharLista(); $("#b-clima")?.click(); }; cl.append(bc);
}
// resumo do que está no mapa (o filtro ativo vale): o que o tier tiver de dado aparece
function estatisticas() {
  const perm = G.filtroPermitidos, t = temaColheita, leg = t?.legenda || [];
  const iE = G.rotIdx?.["Estágio"], iV = G.rotIdx?.["Variedade"], iT = G.rotIdx?.["TCH real"], iTe = G.rotIdx?.["TCH est."];
  const meses = new Set(leg.map((x, i) => (x.m ? i : -1)).filter((i) => i >= 0)), iNao = leg.findIndex((x) => !x.m && /não colhid/i.test(x.t || ""));
  const s = { n: 0, area: 0, tw: 0, ta: 0, ew: 0, rw: 0, eleg: 0, colh: 0, faz: new Map(), est: new Map(), vari: new Map(), mes: new Map() };
  const soma = (m, k, a) => m.set(k, (m.get(k) || 0) + a);
  for (const f of G.feicoes || []) {
    const L = f.layer; if (perm && !perm.has(L)) continue;
    const a = G.areas?.[L] || 0; s.n++; s.area += a; soma(s.faz, +String(L).slice(2, 8), a);
    const lin = G.atr?.l?.[L];
    if (lin) {
      if (iE != null) soma(s.est, lin[iE] || "—", a);
      if (iV != null) soma(s.vari, lin[iV] || "—", a);
      const r = iT != null ? G.paraNum(lin[iT]) : null, e = iTe != null ? G.paraNum(lin[iTe]) : null;
      if (r > 0) { s.tw += r * a; s.ta += a; if (e > 0) { s.ew += e * a; s.rw += r * a; } }
    }
    if (t) { const k = t.layers[L]; if (meses.has(k)) { s.colh += a; s.eleg += a; soma(s.mes, k, a); } else if (k === iNao) s.eleg += a; }
  }
  return s;
}
function montarResumo() {
  const box = $("#fx-resumo"); box.replaceChildren();
  if (!G.feicoes?.length) return;
  const s = estatisticas(), perm = G.filtroPermitidos;
  box.append(el("p", "rotulo-campo", "RESUMO DO MAPA" + (perm ? `  ·  filtro: ${G.num(s.n)} de ${G.num(G.feicoes.length)} talhões` : "")));
  const kpis = el("div", "fx-kpis"), kpi = (v, r) => { const d = el("div", "fx-kpi"); d.append(el("b", null, v), el("small", null, r)); kpis.append(d); };
  kpi(G.num(s.n), "talhões"); kpi(G.num(s.faz.size), "fazendas"); kpi(G.num(s.area, 0), "ha");
  if (s.ta) kpi(G.num(s.tw / s.ta, 1), "TCH real");
  if (s.ew) { const dlt = (s.rw / s.ew - 1) * 100; kpi((dlt > 0 ? "+" : "") + G.num(dlt, 1) + "%", "real vs est."); }
  if (s.eleg) kpi(G.num((100 * s.colh) / s.eleg, 0) + "%", `colhido · ${G.num(s.colh, 0)} ha`);
  box.append(kpis);
  const barras = (titulo, pares) => {
    if (!pares.length) return;
    const sec = el("div", "fx-sec"); sec.append(el("p", "fx-sub", titulo));
    const max = Math.max(...pares.map((p) => p[1])) || 1;
    for (const [rot, a, cor] of pares) {
      const row = el("div", "fx-barra"), b = el("i");
      b.style.width = Math.max(2, (100 * a) / max) + "%"; if (cor) b.style.background = cor;
      row.append(el("span", null, rot), el("b", null, G.num(a, 0) + " ha"), b); sec.append(row);
    }
    box.append(sec);
  };
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  if (temaColheita && s.mes.size) {
    const leg = temaColheita.legenda;
    barras("Colhido por mês", [...s.mes.entries()].sort((a, b) => a[0] - b[0]).map(([k, a]) => [`${(leg[k].m || "").slice(0, 3)}/${String(leg[k].g || "").slice(2)}`, a, leg[k].c]));
  }
  barras("Estágio", top(s.est, 6).map(([k, a]) => [k, a]));
  barras("Variedades", top(s.vari, 6).map(([k, a]) => [k, a]));
  const nomes = new Map((G.fazendas || []).map((f) => [+f.id, f.nome]));
  barras("Maiores fazendas", top(s.faz, 5).map(([k, a]) => [nomes.get(k) ? `${k} · ${nomes.get(k)}` : `Fazenda ${k}`, a]));
}
faixa.onclick = (e) => {
  if (e.target.closest("#faixa-ctl") || legenda) return;
  aberta() ? fecharLista() : abrirLista();
};
document.addEventListener("pointerdown", (e) => { if (aberta() && !e.target.closest("#faixa, #faixa-lista")) fecharLista(); }, true);
setInterval(atualizarFaixa, 1000);

// ---------------------------------------------------------------- Meus lugares (medições + desenhos num botão só)
$("#b-lugares").onclick = () => { G.fecharLista?.(); G.fecharAba?.(); G.listarLugares(); };

// ---------------------------------------------------------------- Configurações (abas)
G.$$("#p-config .aba-cfg").forEach((b) => (b.onclick = () => {
  G.$$("#p-config .aba-cfg").forEach((x) => x.classList.toggle("sel", x === b));
  G.$$("#p-config .cfg").forEach((c) => (c.hidden = c.dataset.cfg !== b.dataset.cfg));
}));
function seg(id, chave, aplicar) {
  const bs = G.$$(`#${id} .segmento`);
  const marcar = () => bs.forEach((b) => b.classList.toggle("sel", String(pref[chave] ?? b.parentElement.dataset.padrao) === b.dataset.v));
  bs.forEach((b) => (b.onclick = () => { pref[chave] = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v; G.salvarPref(); marcar(); aplicar?.(); }));
  return marcar;
}
const marcadores = [
  seg("cfg-escala", "escala", G.aplicarEscala),
  seg("cfg-texto", "texto", G.aplicarEscala),
  seg("cfg-modo", "modo", () => G.aplicarModo()),
  seg("cfg-vel", "tourVel"),
  seg("cfg-auto", "tourAuto"),
  seg("cfg-fonte", "fonte", () => G.sincronizarOpcoesRota?.()),
];
function chk(id, chave, aplicar) { const c = $("#" + id); c.onchange = () => { pref[chave] = c.checked; G.salvarPref(); aplicar?.(); }; return () => (c.checked = pref[chave] !== false && pref[chave] != null ? !!pref[chave] : false); }
const checks = [
  chk("cfg-eco", "eco", () => G.aplicarEconomia?.(true)),
  chk("cfg-clima", "faixaClima", atualizarFaixa),
  chk("cfg-voz", "tourVoz", () => { pref.tourMudo = !pref.tourVoz; G.salvarPref(); }),
  chk("cfg-navvoz", "navVoz", () => G.botaoVozNav?.()),
];
$("#b-config").onclick = () => {
  G.fecharLista?.(); G.fecharAba?.();
  if (pref.faixaClima == null) pref.faixaClima = true;
  if (pref.tourVoz == null) pref.tourVoz = !pref.tourMudo;
  if (pref.navVoz == null) pref.navVoz = true;
  marcadores.forEach((f) => f()); checks.forEach((f) => f());
  G.sincronizarOpcoesRota?.(); G.sincronizarChaves?.();
  $("#cfg-perfil").value = pref.perfil; $("#cfg-evitar").checked = !!pref.evitar; $("#cfg-pedagio").checked = !!pref.pedagio; $("#cfg-folga").value = pref.folga;
  G.abrirPainel("#p-config");
};
$("#cfg-perfil").onchange = () => { pref.perfil = $("#cfg-perfil").value; G.salvarPref(); G.sincronizarOpcoesRota?.(); };
$("#cfg-evitar").onchange = () => { pref.evitar = $("#cfg-evitar").checked; G.salvarPref(); G.sincronizarOpcoesRota?.(); };
$("#cfg-pedagio").onchange = () => { pref.pedagio = $("#cfg-pedagio").checked; G.salvarPref(); G.sincronizarOpcoesRota?.(); };
$("#cfg-folga").onchange = () => { pref.folga = Math.max(0, +$("#cfg-folga").value || 0); G.salvarPref(); G.sincronizarOpcoesRota?.(); };
$("#cfg-fundo").onclick = () => { G.fecharPainel(true); setTimeout(() => $("#b-camadas").click(), 320); };
$("#cfg-camadas").onclick = () => { G.fecharPainel(true); setTimeout(() => $("#b-ctrl").click(), 320); };
$("#cfg-tour-abrir").onclick = () => { G.fecharPainel(true); setTimeout(() => G.iniciarTour?.(), 300); };
})();
