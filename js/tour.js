// GSI Maps — "Como usar esse app?" (botão ? do rodapé ou Configurações > Tutorial).
// Menu: Resumido · Completo · Básico · Avançado · Funções (recolhido) · Painéis (recolhido) · voz e velocidade. Visitante: guia enxuto.
// Cada tópico mexe no app de verdade (pesquisa digitando, rota calculada, medição medida, desenho desenhado, radar
// e clima ligados) e desfaz tudo no fim. A fala aparece na faixa de status, uma linha por vez; o botão citado pisca.
// Controles na faixa: ◀ ▶ 🔊/🔇 X. Velocidade 1.0x/1.5x (voz e esperas). Sem voz: avança sozinho após N s ou manual.
// O que o tier da conta não tem (atributos, temas, filtros, malhadores, KM) fica de fora do roteiro.
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el, pref = G.pref;
const PARAR = Symbol("parar");
const espera0 = (ms) => new Promise((r) => setTimeout(r, ms));
const vel = () => (+pref.tourVel === 1.5 ? 1.5 : 1);

let ativo = false, idx = 0, passos = [], tAuto = null, ex = null, estado = null, token = {};
let alvoPisca = null, alvoFoco = null;
const caixa = el("div", "tour"), foco = el("div", "tour-foco sem"), pisca = el("div", "tour-pisca"), dedo = el("div", "tour-dedo");
pisca.hidden = true; caixa.append(foco, pisca, dedo); caixa.hidden = true; document.body.append(caixa);

// ---------------------------------------------------------------- o que esta conta tem (tier)
const tem = {
  atr: () => (G.atr?.r?.length || 0) > 0,
  temas: () => (G.indice?.temas?.length || 0) > 1 && !!achar(".aba[data-aba=temas]"),
  filtros: () => (G.indice?.temas || []).some((t) => t.tipo === "cat" || t.tipo === "quadra"),
  km: () => (G.kms?.length || 0) > 0,
  malhadores: () => !G.semCamada?.has("malhadores"),
  conta: () => !!G.sessao?.chave,
  online: () => !!G.rede?.podeVer,
  inbox: () => !!G.rede?.cx,
  colheita: () => (G.indice?.temas || []).some((t) => t.id === "colheita"),
};
const visitante = () => !G.sessao?.chave;   // Visitante (tier 0): guia enxuto, só o que funciona sem conta

// ---------------------------------------------------------------- voz
let voz = null, falando = null;
function escolherVoz() {
  const vs = speechSynthesis.getVoices().filter((v) => /^pt/i.test(v.lang));
  voz = vs.find((v) => /pt[-_]BR/i.test(v.lang) && /google|natural|online|neural|luciana|felipe/i.test(v.name)) || vs.find((v) => /pt[-_]BR/i.test(v.lang)) || vs[0] || null;
}
if ("speechSynthesis" in window) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }
const comVoz = () => "speechSynthesis" in window && (pref.tourVoz != null ? !!pref.tourVoz : !pref.tourMudo);
function calar() { try { speechSynthesis.cancel(); } catch {} }
const tempoLeitura = (txt) => (1100 + txt.length * 58) / vel();
// códigos de fazenda falados como o pessoal fala: 30010 = "trinta zero dez", 40970 = "quarenta nove sete zero",
// 50476 = "cinquenta quatro sete meia" (a legenda continua com os números)
const UNID = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const DEZ = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const DIG = ["zero", "um", "dois", "três", "quatro", "cinco", "meia", "sete", "oito", "nove"];
const ate99 = (n) => (n < 20 ? UNID[n] : DEZ[Math.floor(n / 10)] + (n % 10 ? " e " + UNID[n % 10] : ""));
function codigoFalado(c) {
  const r = c.slice(2);
  const fim = r[0] !== "0" ? [...r].map((d) => DIG[+d]).join(" ") : r[1] === "0" ? "zero zero " + DIG[+r[2]] : "zero " + ate99(+r.slice(1));
  return ate99(+c.slice(0, 2)) + " " + fim;
}
G.codigoFalado = codigoFalado; G.paraFala = (t) => paraFala(t); G.vozPt = () => voz;
const paraFala = (t) => String(t).replace(/\b([1-9]\d{4})\b/g, (m) => codigoFalado(m)).replace(/\bQD\s?(\d+)/g, "quadra $1").replace(/\bTA\s?(\d+)/g, "talhão $1");
// a frase inteira vai numa fala só (sem pausa no meio nem frase cortada); a legenda troca de linha acompanhando a voz
function falarTudo(txt, vivo) {
  const ls = linhas(txt);
  return new Promise((ok) => {
    let i = 0;
    const mostrar = (k) => { if (k > i && k < ls.length) { i = k; if (vivo()) G.legenda(ls[i]); } };
    G.legenda(ls[0]);
    if (!comVoz()) {
      const passo = () => setTimeout(() => { if (!vivo() || i >= ls.length - 1) return ok(); mostrar(i + 1); passo(); }, tempoLeitura(ls[i]));
      return passo();
    }
    calar();
    const falado = paraFala(txt), tot = ls.reduce((a, l) => a + l.length + 1, 0), inicio = [];
    let acc = 0; for (const l of ls) { inicio.push(acc / tot); acc += l.length + 1; }
    const linhaDe = (f) => { let k = 0; while (k + 1 < inicio.length && inicio[k + 1] <= f) k++; return k; };
    const t0 = Date.now(), dur = (700 + falado.length * 62) / vel(), minimo = tempoLeitura(txt) * 0.6;
    let porPalavra = false, feito = false;
    const tmr = setInterval(() => { if (!vivo()) return clearInterval(tmr); if (!porPalavra) mostrar(linhaDe(Math.min(0.98, (Date.now() - t0) / dur))); }, 150);
    const u = new SpeechSynthesisUtterance(falado); u.lang = "pt-BR"; if (voz) u.voice = voz; u.rate = vel();
    u.onboundary = (e) => { if (e.charIndex > 0) { porPalavra = true; mostrar(linhaDe(e.charIndex / falado.length)); } };
    const fim = () => {
      if (feito) return; feito = true; clearInterval(tmr); mostrar(ls.length - 1);
      setTimeout(ok, Math.max(0, minimo - (Date.now() - t0)) + 250 / vel());   // voz que falha na hora não pode "piscar" a legenda
    };
    u.onend = fim; u.onerror = fim; setTimeout(fim, (4000 + falado.length * 120) / vel());   // alguns aparelhos não avisam o fim
    falando = u; speechSynthesis.speak(u);
  });
}

// ---------------------------------------------------------------- legenda: linhas que cabem na faixa
const cv = document.createElement("canvas").getContext("2d");
function linhas(txt) {
  const larg = Math.max(120, ($("#faixa-txt").clientWidth || innerWidth - 160) - 2);
  cv.font = `800 ${15 * (G.ui || 1)}px "Segoe UI", system-ui, sans-serif`;
  const cabe = (s) => cv.measureText(s).width <= larg;
  const out = []; let cur = "";
  for (const p of txt.split(/(?<=[.!?;:,])\s+/)) {
    const junto = cur ? cur + " " + p : p;
    if (cur && !/[.!?]$/.test(cur) && cabe(junto)) { cur = junto; continue; }
    if (cur) out.push(cur);
    if (cabe(p)) { cur = p; continue; }
    // trecho maior que a faixa: menor número de linhas, de tamanho parecido (sem palavra sozinha)
    const ws = p.split(/\s+/), tot = cv.measureText(p).width, k = Math.ceil(tot / larg);
    const partir = (lim) => { const o = []; let c = ""; for (const w of ws) { const t = c ? c + " " + w : w; if (c && cv.measureText(t).width > lim) { o.push(c); c = w; } else c = t; } if (c) o.push(c); return o; };
    let lim = tot / k, r = partir(lim);
    while (r.length > k && lim < larg) { lim = Math.min(larg, lim * 1.05); r = partir(lim); }
    out.push(...r.slice(0, -1)); cur = r[r.length - 1] || "";
  }
  if (cur) out.push(cur);
  return out;
}

// ---------------------------------------------------------------- destaque, foco e dedo
function achar(a) {
  const e = typeof a === "function" ? a() : typeof a === "string" ? document.querySelector(a) : a;
  if (!e || !e.getBoundingClientRect) return null;
  const r = e.getBoundingClientRect(); return r.width || r.height ? e : null;
}
function caixaDe(div, e, m) { const r = e.getBoundingClientRect(); div.style.left = r.left - m + "px"; div.style.top = r.top - m + "px"; div.style.width = r.width + 2 * m + "px"; div.style.height = r.height + 2 * m + "px"; }
function destacar(sel) { alvoPisca = sel; const e = achar(sel); pisca.hidden = !e; if (e) caixaDe(pisca, e, 4); }
function focar(sel) { alvoFoco = sel; const e = achar(sel); foco.classList.toggle("sem", !e); if (e) caixaDe(foco, e, 6); }
setInterval(() => { if (ativo) { if (alvoPisca) destacar(alvoPisca); if (alvoFoco) focar(alvoFoco); } }, 300);

// contexto preso à "rodada" do passo: ao avançar/voltar/encerrar, a rodada antiga para no próximo await
function contexto(tk) {
  const vivo = () => { if (!ativo || tk.fim) throw PARAR; };
  const espera = async (ms) => { await espera0(ms / vel()); vivo(); };
  const ate = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 200) { vivo(); try { if (fn()) return true; } catch {} await espera0(200); } vivo(); return false; };
  async function fala(txt, sel) {
    vivo(); if (sel !== undefined) destacar(sel);
    await falarTudo(txt, () => ativo && !tk.fim);
    vivo();
  }
  async function moverDedo(x, y) {   // o dedo aparece no meio da tela e vai até o botão antes de tocar
    if (!dedo.classList.contains("mostra")) {
      dedo.style.transition = "none"; dedo.style.left = innerWidth / 2 + "px"; dedo.style.top = innerHeight * 0.6 + "px";
      void dedo.offsetWidth; dedo.style.transition = ""; dedo.classList.add("mostra"); await espera(300);
    }
    dedo.style.left = x + "px"; dedo.style.top = y + "px"; await espera(750);
    dedo.classList.add("toca"); await espera(260); dedo.classList.remove("toca");
  }
  async function tocar(sel, clicar = true) {
    vivo(); const e = achar(sel); if (!e) return null;
    const r = e.getBoundingClientRect(); await moverDedo(r.left + r.width / 2, r.top + r.height / 2);
    if (clicar) e.click();
    await espera(280); dedo.classList.remove("mostra"); return e;
  }
  async function tocarMapa(ll) {
    vivo(); const c = G.mapa.getContainer().getBoundingClientRect(), p = G.mapa.project(ll);
    await moverDedo(c.left + p.x, c.top + p.y); G.modoClique?.({ lng: ll[0], lat: ll[1] }); await espera(220);
  }
  async function digitar(sel, txt) {   // sem focar (não abre o teclado do celular)
    const i = achar(sel); if (!i) return; i.value = ""; i.dispatchEvent(new Event("input"));
    for (const ch of txt) { vivo(); i.value += ch; i.dispatchEvent(new Event("input")); await espera(150); }
  }
  return { vivo, espera, ate, fala, tocar, tocarMapa, digitar };
}

// ---------------------------------------------------------------- controles na faixa e navegação
let btProx = null;
function atualizarCtl() {
  const b = (t, tit, fn) => { const x = el("button", null, t); x.title = tit; x.setAttribute("aria-label", tit); x.onclick = (e) => { e.stopPropagation(); fn(x); }; return x; };
  const ant = b("◀", "Anterior", () => ir(idx - 1));
  btProx = b("▶", "Próximo", () => ir(idx + 1));
  const som = b(comVoz() ? "🔊" : "🔇", "Com voz / sem voz", (x) => {
    pref.tourVoz = !comVoz(); pref.tourMudo = !pref.tourVoz; G.salvarPref();
    x.textContent = pref.tourVoz ? "🔊" : "🔇"; if (!pref.tourVoz) calar();
  });
  const fim = b("X", "Encerrar o tutorial", encerrar);
  ant.disabled = idx === 0;
  G.controlesTour([ant, btProx, som, fim]);
}
async function ir(i) {
  clearTimeout(tAuto); calar(); token.fim = true;
  if (!ativo || i < 0) return;
  if (i >= passos.length) return encerrar();
  const tk = (token = {}); idx = i; atualizarCtl();
  destacar(null); focar(null); dedo.classList.remove("mostra", "toca");
  try { await passos[i](contexto(tk)); } catch (e) { if (e !== PARAR) console.warn("tour", e); }
  if (tk.fim || !ativo) return;
  if (comVoz()) tAuto = setTimeout(() => ir(idx + 1), 800 / vel());
  else {   // sem voz: avança sozinho após N s (ou espera a pessoa tocar em ▶, que pisca)
    const s = +pref.tourAuto;
    btProx?.classList.add("pulsa");
    if (s > 0) tAuto = setTimeout(() => ir(idx + 1), (s * 1000) / vel());
  }
}

// ---------------------------------------------------------------- exemplo, ajudantes e limpeza
const CHAVE_PEND = "gsimaps.pendentes";
function exemplo() {
  const porFaz = new Map();
  for (const t of G.feicoes || []) { const id = +String(t.layer).slice(2, 8); (porFaz.get(id) || porFaz.set(id, []).get(id)).push(t); }
  const fs = (G.fazendas || []).filter((f) => f.bbox && porFaz.has(+f.id));
  if (!fs.length) return null;
  const sorteia = (l) => l[Math.floor(Math.random() * l.length)];
  let a = fs.find((f) => +f.id === 30010), b = fs.find((f) => +f.id === 50044);
  if (!a) a = sorteia(fs);
  if (!b || b === a) b = sorteia(fs.filter((f) => f !== a)) || a;
  return { a, b, tal: sorteia(porFaz.get(+a.id)) };
}
const centro = (f) => [(f.bbox[0] + f.bbox[2]) / 2, (f.bbox[1] + f.bbox[3]) / 2];
const naFaz = (f, fx, fy) => [f.bbox[0] + (f.bbox[2] - f.bbox[0]) * fx, f.bbox[1] + (f.bbox[3] - f.bbox[1]) * fy];
const item = (txt) => () => [...G.$$("#lista-ferr button")].find((b) => b.textContent.includes(txt));
const dlgBt = (txt) => () => [...G.$$(".dlg-fundo .dlg-bts .botao")].find((b) => b.textContent.includes(txt));
const xPainel = () => (G.painelAberto && $(G.painelAberto)?.querySelector(".x-fechar")) || null;
const campoRota = (i) => () => G.$$("#r-pontos .ponto-rota input")[i];
const ehRota = () => G.temRota?.() && !document.body.classList.contains("calculando-rota");
function fecharDialogos() { G.$$(".dlg-fundo").forEach((f) => f.querySelector(".dlg-bts .botao")?.click()); }   // 1º botão = Descartar/Cancelar
function limparTudo() {
  G.fecharRede?.(); fecharDialogos(); G.sairEditor?.(); G.fecharLista?.(); G.fecharAba?.(); if (G.painelAberto) G.fecharPainel(true);
  G.limparRota?.(); G.marcarSelecao?.(null); G.destacar?.(null); G.dados?.("rascunho");
  if ($("#b-radar")?.classList.contains("sel")) G.radarDesligar?.();
}
async function irPara(t, f, zoom) { G.mapa.fitBounds([[f.bbox[0], f.bbox[1]], [f.bbox[2], f.bbox[3]]], { padding: 70, maxZoom: zoom || 15, duration: 700 }); await t.espera(900); }
async function abrirAba(t, nome) {
  const s = `.aba[data-aba=${nome}]`;
  if (G.abaAberta !== nome) await t.tocar(s); else destacar(s);
  if (G.abaAberta !== nome) G.abrirAba(nome);
  await t.espera(350);
}
async function fecharComX(t, txt = "Para fechar, toque no X.") {
  if (!G.abaAberta && !G.painelAberto) return;
  const x = G.abaAberta ? "#x-aba" : xPainel;
  await t.fala(txt, x); await t.tocar(x);
  if (G.abaAberta) G.fecharAba();
  if (G.painelAberto) G.fecharPainel(true);
  destacar(null); await t.espera(250);
}
async function abrirGrupo(t, g) { G.fecharLista(); await t.tocar(`.ferr-grupo[data-grupo=${g}]`); await t.espera(350); }
async function esperarRota(t) { G.legenda("Calculando a rota…"); destacar(null); await t.espera(500); await t.ate(ehRota, 45000); await t.espera(600); return ehRota(); }
async function escolherFazenda(t, i, f, txt) {   // digita no campo A ou B da aba Rota e toca na sugestão
  const sug = () => [...G.$$("#r-sugestoes li")].find((li) => li.textContent.includes(G.nomeFazenda(f)));
  await t.fala(txt, campoRota(i));
  await t.tocar(campoRota(i), false);
  await t.digitar(campoRota(i), String(f.id));
  await t.ate(() => achar(sug), 3000);
  await t.fala("E escolha a fazenda na lista.", sug);
  if (!(await t.tocar(sug))) {   // sem sugestão (não deveria): preenche direto para o tutorial seguir
    if (i === 0) G.rotaDemo(centro(f), G.nomeFazenda(f), centro(ex.b), G.nomeFazenda(ex.b));
    else G.rotaDemo(centro(ex.a), G.nomeFazenda(ex.a), centro(f), G.nomeFazenda(f));
  }
  await t.espera(300);
}
async function rotaPronta(t, evitar) {   // garante uma rota A → B na tela
  if (ehRota()) return true;
  G.rotaDemo(centro(ex.a), G.nomeFazenda(ex.a), centro(ex.b), G.nomeFazenda(ex.b));
  if (G.abaAberta !== "rota") G.abrirAba("rota");
  await t.espera(300);
  if ($("#r-evitar").checked !== !!evitar) $("#r-evitar").click();
  $("#r-calc").click(); return esperarRota(t);
}

// ================================================================ tópicos (cada um = lista de passos)
const T = {};
T.pesquisar = () => [async (t) => {
  limparTudo();
  await t.fala(`Pesquisar. Vamos procurar a fazenda ${G.nomeFazenda(ex.a)}. Toque em Pesquisar, na aba de cima.`, ".aba[data-aba=pesquisar]");
  await abrirAba(t, "pesquisar");
  await t.fala("Digite o código ou o nome da fazenda.", "#busca");
  await t.digitar("#busca", String(ex.a.id)); await t.espera(400);
  await t.fala("Os resultados aparecem enquanto você digita. Toque no resultado.", "#resultados li");
  await t.tocar("#resultados li"); await t.espera(1300); destacar(null);
  await t.fala("O mapa vai até a fazenda, e ela pisca com contorno preto, por alguns segundos.");
  await t.fala(tem.km() ? "A pesquisa também aceita coordenadas, e marcos de estrada, como KM 105." : "A pesquisa também aceita coordenadas, e nomes de cidades e ruas.");
}];
T.talhao = () => [async (t) => {
  limparTudo();
  const tal = ex.tal;
  G.mapa.fitBounds([[tal.bb[0], tal.bb[1]], [tal.bb[2], tal.bb[3]]], { padding: 90, maxZoom: 16, duration: 600 }); await t.espera(800);
  await t.fala("Cartão do talhão. Toque num talhão do mapa.");
  let c; try { c = G.centroTalhao(tal); } catch { c = centro({ bbox: tal.bb }); }
  const r = G.mapa.getContainer().getBoundingClientRect(), p = G.mapa.project(c);
  dedo.style.left = r.left + p.x + "px"; dedo.style.top = r.top + p.y + "px"; dedo.classList.add("mostra"); await t.espera(500);
  dedo.classList.add("toca"); await t.espera(250); dedo.classList.remove("toca", "mostra");
  G.mostrarTalhao(tal, false); await t.espera(600);
  const tt = G.tituloTalhao(tal.layer), qt = String(tt.sub || "").replace(/^Fazenda \d+ · /, "").replace(" · ", ", ");
  await t.fala(`Abriu o cartão: ${tt.titulo}${qt ? ", " + qt : ""}. ${tem.atr() ? " Com a área, o estágio e outras informações." : ""}`, "#t-titulo");
  await t.fala("Como chegar: traça o caminho até ele.", "#t-rota");
  await t.fala("Compartilhar: manda a localização por mensagem.", "#t-compartilhar");
  if (tem.atr()) {
    await t.fala("Toque em Atributos, para ver todos os dados.", "#t-atributos");
    await t.tocar("#t-atributos"); await t.espera(700);
    destacar(null); focar(() => G.painelAberto && $(G.painelAberto));
    await t.fala("Aqui estão os dados do talhão, e o histórico de produção, em barras.");
    await t.fala("As setas trocam para o talhão vizinho.");
    focar(null);
  }
  await fecharComX(t);
}];
T.rota = () => [async (t) => {
  limparTudo();
  await t.fala("Rota. Vamos traçar o caminho de uma fazenda até outra. Toque em Rota, na aba de cima.", ".aba[data-aba=rota]");
  await abrirAba(t, "rota");
  if ($("#r-evitar").checked) $("#r-evitar").click();
  await escolherFazenda(t, 0, ex.a, "Toque no campo A, e digite a fazenda de saída.");
  await escolherFazenda(t, 1, ex.b, "Agora, no campo B, digite a fazenda de destino.");
  $("#r-calc").scrollIntoView({ block: "center" }); await t.espera(250);
  await t.fala("Toque em Calcular rota.", "#r-calc"); await t.tocar("#r-calc");
  if (!(await esperarRota(t))) return t.fala("Não consegui calcular a rota agora. Tente de novo mais tarde.");
  await t.fala("Pronto! A linha verde é o caminho. As opções aparecem neste painel.", "#rota-res");
  await t.fala("Iniciar navegação segue você no mapa, com instruções.", "#rr-navegar");
  await t.fala("A rota tem opções: a prioridade, como mais rápida, mais curta ou por rodovias, evitar cidades, evitar pedágios, e bloquear um trecho de estrada.", "#rota-res");
  await t.fala("Elas ficam aqui no painel e na aba Rota. O padrão de cada uma você escolhe em Configurações, na aba Rota.");
  await t.fala("Para apagar a rota, toque em Limpar.", "#b-limpar"); await t.tocar("#b-limpar"); G.limparRota?.();
  await t.fala("Pronto, o mapa ficou limpo.");
}];
T.rotaGps = () => [async (t) => {
  limparTudo();
  await t.fala("Rota da sua localização até uma fazenda.", ".aba[data-aba=rota]");
  await abrirAba(t, "rota");
  if ($("#r-evitar").checked) $("#r-evitar").click();
  const gpsA = () => G.$$("#r-pontos .ponto-rota")[0]?.querySelector('.b-icone[title="Minha localização"]');
  await t.fala("No campo A, toque no botão Minha localização.", gpsA);
  if (G.pos) {
    await t.tocar(gpsA); await t.espera(300);
    await escolherFazenda(t, 1, ex.a, "No campo B, digite a fazenda de destino.");
  } else {
    await t.tocar(gpsA, false);
    G.rotaDemo(centro(ex.b), "Minha localização", centro(ex.a), G.nomeFazenda(ex.a));
    await t.fala("Seu GPS está desligado agora, então vou usar um ponto de exemplo, e a fazenda no campo B.", "#r-pontos");
  }
  $("#r-calc").scrollIntoView({ block: "center" });
  await t.fala("Toque em Calcular rota.", "#r-calc"); await t.tocar("#r-calc");
  if (!(await esperarRota(t))) return t.fala("Não consegui calcular a rota agora.");
  await t.fala("Pronto! Dica: no cartão do talhão, o botão Como chegar faz isso direto.");
  G.limparRota?.();
}];
T.superior = () => [async (t) => {
  limparTudo();
  await t.fala("Painel superior: são as abas do alto da tela.", "#cab .abas");
  await abrirAba(t, "pesquisar"); await t.fala("Pesquisar: encontra fazendas e lugares.");
  if (achar(".aba[data-aba=temas]")) { await abrirAba(t, "temas"); await t.fala("Temas: pinta os talhões, por exemplo por variedade ou idade."); }
  if (tem.filtros()) { await abrirAba(t, "filtros"); await t.fala("Filtros: mostra só os talhões que interessam."); }
  await abrirAba(t, "rota"); await t.fala("Rota: traça o caminho de um ponto até outro.");
  await fecharComX(t, "Para fechar a aba, toque no X.");
  await t.fala(tem.conta() ? "No círculo do canto, fica o seu usuário: atualizar dados e sair." : "No círculo do canto, você entra com o mesmo usuário e senha do GSI Earth.", "#b-usuario");
}];
T.faixa = () => [async (t) => {
  await t.fala("Faixa de status: esta faixa, logo abaixo das abas.", "#faixa");
  await t.fala("É o lugar das notificações: cada uma fica cinco segundos e passa para a próxima.", "#faixa");
  const mostra = [tem.inbox() ? "mensagens do inbox" : null, tem.online() ? "quantas pessoas estão online" : null, G.rede?.on ? "as mensagens do chat" : null,
    G.rede?.on ? "os alertas" : null, tem.colheita() ? "a colheita da safra" : null, "o clima", "o GPS"].filter(Boolean);
  await t.fala(`Pendências de medição ou desenho aparecem em vermelho. Também mostra ${mostra.length > 1 ? mostra.slice(0, -1).join(", ") + " e " + mostra[mostra.length - 1] : mostra[0]}.`, "#faixa");
  await t.fala(tem.atr() ? "Toque na faixa para ver todas as notificações em lista, e o resumo do mapa: talhões, área, colheita, estágio e variedades." : "Toque na faixa para ver todas as notificações em lista, e o resumo do mapa.", "#faixa");
  await t.fala("Tocando de novo, ou fora dela, a lista recolhe.", "#faixa");
  await t.fala("No tutorial, ela mostra o que eu estou falando.", "#faixa-txt");
}];
T.lateral = () => [async (t) => {
  limparTudo();
  await t.fala("Painel lateral: os botões da direita.", ".lateral");
  await t.fala("Mapa: o que aparece e com quanta opacidade.", "#b-camadas"); await t.tocar("#b-camadas"); await t.espera(600); destacar(null);
  await t.fala("Temas padrões: Online liga o satélite, as estradas e os rótulos online. Offline usa o fundo claro, as estradas e os rótulos offline.", ".temas-mapa");
  await t.fala("Os grupos abrem com um toque. Online, com internet: satélite, que pode ser de outro ano, de 2016 até hoje, estradas e rótulos online.", "#cg-on");
  await t.fala("Offline: sem fundo claro ou escuro, rótulos e estradas offline, preenchimento e contornos de safra, reforma e quadras 100, códigos, malhadores, marcos de KM e radares.", "#cg-off");
  await t.fala("Estradas e rótulos ficam online ou offline, um de cada vez. Cada camada ligada tem uma barra de opacidade.");
  await fecharComX(t);
  await t.fala("Minhas medições e desenhos: tudo o que você salvou, e onde mostra ou esconde no mapa. Um número vermelho avisa quando tem algo pendente.", "#b-lugares");
  await t.fala("Claro e escuro. Veja.", "#b-modo"); await t.tocar("#b-modo"); await t.espera(900);
  await t.fala("Tocando de novo, volta.", "#b-modo"); await t.tocar("#b-modo"); await t.espera(300);
  await t.fala("A folhinha é o modo econômico: poupa a bateria.", "#b-eco");
  await t.fala("A engrenagem abre as Configurações.", "#b-config");
  if (achar("#b-tela")) await t.fala("Tela cheia: esconde as barras do navegador.", "#b-tela");
  G.mapa.rotateTo(35, { duration: 500 }); await t.espera(600);
  await t.fala("A bússola volta o mapa para o norte. Veja.", "#b-norte"); await t.tocar("#b-norte"); await t.espera(600);
  await t.fala("E o botão azul mostra onde você está, e passa a seguir você.", "#b-gps");
  await t.fala("O botão da seta, acima dele, liga o modo navegação: o mapa segue você sem satélite, com os nomes das fazendas e o velocímetro.", "#b-modo-nav");
}];
T.inferior = () => [async (t) => {
  limparTudo();
  await t.fala("Painel inferior: as ferramentas do rodapé.", "#rodape");
  await t.fala("Medir: distância, área e círculo.", ".ferr-grupo[data-grupo=medir]");
  await t.fala("Desenhar: pontos, linhas e áreas. Também importa e exporta arquivos.", ".ferr-grupo[data-grupo=desenhar]");
  await t.fala("Calcular: perfil de elevação, metragem de plantio e outros cálculos.", ".ferr-grupo[data-grupo=calcular]");
  await t.fala("Camadas: seus arquivos importados e a ordem do que fica por cima no mapa.", "#b-ctrl");
  await t.fala("Legenda: as cores do tema.", "#b-legenda");
  await t.fala("Interrogação: este tutorial.", "#b-ajuda");
  await t.fala("Radar de chuva.", "#b-radar");
  await t.fala("E clima: a previsão do tempo.", "#b-clima");
}];
// ---- avançadas
T.temas = () => [async (t) => {
  limparTudo();
  await t.fala("Temas. Toque em Temas, na aba de cima.", ".aba[data-aba=temas]"); await abrirAba(t, "temas");
  const outra = () => G.$$("#lista-temas .ficha:not(.sel)")[0];
  await t.fala("Toque num tema, e os talhões mudam de cor.", outra); await t.tocar(outra); await t.espera(900);
  await t.fala("Transparência deixa ver o mapa por baixo.", () => $("#opacidade")?.closest("label"));
  await fecharComX(t, "Feche no X.");
  await irPara(t, ex.a, 14);
  await t.fala("A legenda das cores fica no rodapé. Toque em Legenda.", "#b-legenda");
  await t.tocar("#b-legenda"); await t.espera(700); destacar(null);
  await t.fala("Cada cor, com o seu significado.");
  await fecharComX(t);
  if (estado.tema && pref.tema !== estado.tema) G.aplicarTema(estado.tema);
}];
T.filtros = () => [async (t) => {
  limparTudo();
  await t.fala("Filtros. Toque em Filtros, na aba de cima.", ".aba[data-aba=filtros]"); await abrirAba(t, "filtros");
  await t.ate(() => G.$$("#f-grupos > *").length > 1, 5000);
  await t.fala("Escolha, por exemplo, uma variedade ou uma quadra. Só esses talhões ficam no mapa.", () => $("#f-grupos")?.firstElementChild || $("#f-grupos"));
  await t.fala("Os números em cima somam os talhões filtrados.", ".kpi-filtro");
  await t.fala("E Limpar tira o filtro.");
  await fecharComX(t, "Feche no X.");
}];
T.evitar = () => [async (t) => {
  limparTudo();
  await t.fala(`Rota evitando cidades: da ${G.nomeFazenda(ex.a)}, até a ${G.nomeFazenda(ex.b)}.`, ".aba[data-aba=rota]");
  G.rotaDemo(centro(ex.a), G.nomeFazenda(ex.a), centro(ex.b), G.nomeFazenda(ex.b)); await abrirAba(t, "rota");
  await t.fala("Os campos A e B já estão preenchidos.", "#r-pontos");
  if ($("#r-evitar").checked) { $("#r-evitar").click(); await t.espera(150); }
  const ev = () => $("#r-evitar")?.closest("label");
  await t.fala("Marque Evitar cidades: a rota contorna as áreas urbanas.", ev); await t.tocar(ev); await t.espera(300);
  await t.fala("Aqui também ficam a prioridade, evitar pedágios, e estradas offline ou online.", "#r-perfil");
  $("#r-calc").scrollIntoView({ block: "center" }); await t.espera(250);
  await t.fala("Toque em Calcular rota.", "#r-calc"); await t.tocar("#r-calc");
  if (!(await esperarRota(t))) return t.fala("Não consegui calcular a rota agora.");
  await t.fala("Pronto! O caminho desvia das cidades. Se não houver estrada por fora, o painel avisa.", "#rota-res");
}];
T.bloquear = () => [async (t) => {
  if (!ehRota()) await t.fala(`Bloquear caminho. Primeiro, uma rota de exemplo: da ${G.nomeFazenda(ex.a)} até a ${G.nomeFazenda(ex.b)}.`);
  if (!(await rotaPronta(t, !!$("#r-evitar")?.checked))) return t.fala("Não consegui calcular a rota agora.");
  await t.fala("Bloquear: estrada fechada? Toque no botão Bloquear.", "#b-bloqueio"); await t.tocar("#b-bloqueio", false);
  const r = G.rotaEscolhida?.(); if (r) G.bloqueioDemo(r.coords[Math.floor(r.coords.length / 2)]);
  destacar(null); await t.espera(500);
  await t.fala("Depois, toque no ponto da estrada. O círculo vermelho é a área proibida.");
  await t.fala("Repare: o botão ficou laranja. Atualizar rota.", "#rr-navegar");
  await t.fala("Toque nele, para calcular de novo.", "#rr-navegar"); await t.tocar("#rr-navegar");
  if (!(await esperarRota(t))) return t.fala("Não consegui calcular a rota agora.");
  await t.fala("Pronto. A nova rota passa longe do bloqueio.");
  await t.fala("Ver ou remover os bloqueios fica aqui. O raio fica nas Configurações. Cabem até quinze.", () => achar("#rr-bloq") || $("#b-config"));
  await t.fala("Para apagar tudo, toque em Limpar.", "#b-limpar"); await t.tocar("#b-limpar"); G.limparRota?.();
}];
T.medir = () => [async (t) => {
  limparTudo(); await irPara(t, ex.a, 15);
  await t.fala("Medir. Toque em Medir, no rodapé.", ".ferr-grupo[data-grupo=medir]"); await abrirGrupo(t, "medir");
  await t.fala("Escolha Medir distância.", item("Medir distância")); await t.tocar(item("Medir distância")); await t.espera(500); destacar(null);
  await t.fala("Toque no mapa, para marcar os pontos.");
  for (const p of [naFaz(ex.a, .25, .35), naFaz(ex.a, .5, .62), naFaz(ex.a, .75, .45)]) await t.tocarMapa(p);
  await t.fala("A barra mostra a distância total. Cada trecho aparece no mapa.", "#barra-modo");
  await t.fala("Para ajustar, arraste uma bolinha.", () => G.$$(".vtx:not(.mid)")[1]);
  await t.fala("Toque em Concluir.", "#bm-ok"); await t.tocar("#bm-ok");
  await t.ate(() => achar(dlgBt("Descartar")), 3000);
  await t.fala("Dê um nome, e toque em Salvar. Neste exemplo, vou tocar em Descartar.", dlgBt("Descartar"));
  await t.tocar(dlgBt("Descartar")); fecharDialogos(); destacar(null);
  await t.fala("Descartado. Nada foi salvo. Área e círculo funcionam do mesmo jeito.");
}];
T.desenhar = () => [async (t) => {
  limparTudo(); await irPara(t, ex.a, 15);
  await t.fala("Desenhar. Toque em Desenhar, no rodapé.", ".ferr-grupo[data-grupo=desenhar]"); await abrirGrupo(t, "desenhar");
  await t.fala("Escolha Desenhar um polígono.", item("polígono")); await t.tocar(item("polígono")); await t.espera(500); destacar(null);
  await t.fala("Toque nos cantos da área.");
  for (const p of [naFaz(ex.a, .3, .3), naFaz(ex.a, .7, .3), naFaz(ex.a, .7, .7), naFaz(ex.a, .3, .7)]) await t.tocarMapa(p);
  await t.fala("Toque em Concluir.", "#bm-ok"); await t.tocar("#bm-ok");
  await t.ate(() => achar(".dlg-fundo"), 3000);
  await t.fala("Se você fechar esta janela sem escolher, o desenho não se perde: fica pendente.", ".dlg");
  $(".dlg-fundo")?.click(); await t.espera(500);
  await t.fala("Repare no número vermelho, no botão Minhas medições e desenhos.", "#b-lugares");
  await t.fala("Toque nele, para ver o que está pendente.", "#b-lugares"); await t.tocar("#b-lugares"); await t.espera(700);
  const des = () => [...G.$$("#lista-conteudo .item-lista button")].find((x) => x.textContent === "Descartar");
  await t.fala("Aqui você salva com um nome, vê no mapa, ou descarta. Vou descartar.", des);
  await t.tocar(des); await t.espera(400); destacar(null);
  await t.fala("As abas separam medições e desenhos salvos.", ".abas-lugares");
  await fecharComX(t);
}];
T.exportar = () => [async (t) => {
  limparTudo();
  await t.fala("Exportar fica no menu Desenhar.", ".ferr-grupo[data-grupo=desenhar]"); await abrirGrupo(t, "desenhar");
  await t.fala("Exportar meus desenhos gera um arquivo KML ou KMZ, com suas medições e desenhos, para o Google Earth ou para mandar por mensagem.", item("Exportar"));
  G.fecharLista();
  await t.fala("Para trazer arquivos, como KMZ, KML, shapefile ou GeoJSON, use o botão Camadas, em Importações.", "#b-ctrl");
}];
T.calcular = () => [async (t) => {
  limparTudo(); await irPara(t, ex.a, 14);
  await t.fala("Calcular. Toque em Calcular, no rodapé.", ".ferr-grupo[data-grupo=calcular]"); await abrirGrupo(t, "calcular");
  await t.fala("Aqui ficam o perfil de elevação, a metragem de plantio, cerca, conversor de área e estimativa de produção.", "#lista-ferr");
  await t.fala("Vamos fazer um perfil de elevação.", item("Perfil de elevação")); await t.tocar(item("Perfil de elevação")); await t.espera(500); destacar(null);
  await t.fala("Desenhe uma linha no mapa.");
  for (const p of [naFaz(ex.a, .1, .2), naFaz(ex.a, .5, .55), naFaz(ex.a, .9, .85)]) await t.tocarMapa(p);
  await t.fala("Toque em Concluir.", "#bm-ok"); await t.tocar("#bm-ok");
  const ok = await t.ate(() => achar("#p-calc svg"), 20000);
  if (ok) { focar("#p-calc"); await t.fala("O gráfico mostra as subidas e descidas, com a declividade. Toque no gráfico para ver cada ponto."); focar(null); }
  else await t.fala("O perfil precisa de internet para buscar as altitudes.");
  await fecharComX(t, "Feche no X: a linha some junto.");
}];
T.radar = () => [async (t) => {
  limparTudo();
  await t.fala("Radar de chuva. Toque em Radar.", "#b-radar"); await t.tocar("#b-radar");
  G.legenda("Carregando o radar…");
  const ok = await t.ate(() => achar("#selo-radar"), 20000); destacar(null);
  if (ok) {
    await t.fala("O mapa mostra a chuva das últimas horas, em movimento. Aqui, a hora de cada quadro.", "#selo-radar");
    await t.fala("Toque de novo em Radar, para desligar.", "#b-radar"); await t.tocar("#b-radar");
  } else { G.radarDesligar?.(); await t.fala("O radar não carregou agora: ele precisa de internet."); }
  await t.fala("Clima. Toque no termômetro.", "#b-clima"); await t.tocar("#b-clima"); await t.espera(900); destacar(null);
  await t.ate(() => !/Carregando/.test($("#clima-conteudo")?.textContent || ""), 8000);
  focar(() => G.painelAberto && $(G.painelAberto));
  await t.fala("Aqui está a previsão do tempo onde você está: agora, as próximas horas e os próximos dias.");
  focar(null);
  await fecharComX(t);
}];
T.camadas = () => [async (t) => {
  limparTudo();
  await t.fala("Botão Camadas, no rodapé: aqui ficam os arquivos que você importa.", "#b-ctrl"); await t.tocar("#b-ctrl"); await t.espera(600); destacar(null);
  $("#ctrl-abas [data-aba=imp]")?.click(); await t.espera(300);
  await t.fala("Importações: KMZ, KML, shapefile, GeoJSON e TopoJSON. A importação padrão traz tudo igual ao original, com as pastas e as cores do arquivo.", "#c-importados");
  await t.fala("A avançada cria pastas por coluna, colore por categoria ou por faixas e escolhe o rótulo de cada feição.");
  await t.fala("Organizar: quem fica por cima no mapa.", "#ctrl-abas [data-aba=ordem]"); await t.tocar("#ctrl-abas [data-aba=ordem]"); await t.espera(600);
  await t.fala("Segure e arraste: desenhos, medições, importados, camadas offline e online. O primeiro cobre os de baixo.", "#c-ordem");
  $("#ctrl-abas [data-aba=imp]")?.click();
  await fecharComX(t);
  await t.fala("O que aparece no mapa, e a opacidade, fica no botão Mapa, no topo da lateral.", "#b-camadas");
}];
T.config = () => [async (t) => {
  limparTudo();
  await t.fala("Menu Configurações. Toque na engrenagem.", "#b-config"); await t.tocar("#b-config"); await t.espera(600);
  const aba = async (k, txt) => { const s = `#p-config .aba-cfg[data-cfg=${k}]`; await t.fala(txt, s); await t.tocar(s); await t.espera(300); };
  await aba("tela", "Tela: tamanho da interface, tamanho do texto, claro ou escuro.");
  await t.fala("Se os botões ficarem grandes ou pequenos no seu celular, ajuste aqui.", "#cfg-escala");
  await aba("mapa", "Mapa: o que aparece no mapa.");
  await aba("rota", "Rota: prioridade, evitar cidades, pedágios, e o raio do bloqueio.");
  await aba("bateria", "Bateria: o modo econômico.");
  await aba("tutorial", "Tutorial: com voz ou sem voz, velocidade, e o avanço automático.");
  $("#p-config .aba-cfg[data-cfg=tela]")?.click();
  await fecharComX(t);
}];
T.longo = () => [async (t) => {
  limparTudo(); await irPara(t, ex.a, 14);
  await t.fala("Toque longo: segure o dedo no mapa.");
  const c = centro(ex.a), p = G.mapa.project(c), r = G.mapa.getContainer().getBoundingClientRect();
  dedo.style.left = r.left + p.x + "px"; dedo.style.top = r.top + p.y + "px"; dedo.classList.add("mostra", "toca");
  await t.espera(900); dedo.classList.remove("toca", "mostra");
  G.menuPonto?.({ lng: c[0], lat: c[1] }); await t.espera(500);
  focar("#p-ponto");
  await t.fala("Você copia a coordenada, em graus ou UTM, cria um ponto, ou traça como chegar até ali.");
  focar(null); await fecharComX(t);
}];

// ---- GSI Messenger (só mostra, não envia nada; nunca fala de tier)
T.rede = () => (!G.rede?.on ? [] : [async (t) => {
  limparTudo();
  const R = G.rede, aba = (k) => `#rede-abas .aba-cfg[data-aba=${k}]`;
  await t.fala(`GSI Messenger: ${tem.online() ? "quem está online, chat e alertas" : "chat e alertas"}. Toque no botão de pessoas, acima da bússola.`, "#b-rede");
  await t.tocar("#b-rede"); await t.espera(700);
  if (R.podeVer) {
    await t.fala("Online: as pessoas com o app aberto agora, em ordem alfabética.", aba("online")); await t.tocar(aba("online")); await t.espera(500);
    focar("#rede-corpo");
    await t.fala("Tocando num nome, o mapa vai até a pessoa. Elas também aparecem no mapa, com as iniciais.");
    focar(null);
    if (!R.oculto) await t.fala("Aqui você escolhe mandar o seu GPS ou um ponto de observação: o centro do seu mapa.", "#rede-corpo .segmentos");
    await t.fala("No modo econômico a lista desliga, mas você continua aparecendo para os outros.");
  }
  if (!R.oculto) {
    await t.fala("Importante: a sua localização só é enviada enquanto o app está aberto na tela.");
    await t.fala("Fechou o app, trocou de app ou apagou a tela: o envio para na hora e você sai da lista. Nada é enviado em segundo plano.");
  }
  await t.fala("Chat: a conversa de todos. Cada mensagem some 24 horas depois de enviada.", aba("chat")); await t.tocar(aba("chat")); await t.espera(600);
  if (!R.oculto) {
    await t.fala("Escreva aqui e toque em Enviar.", "#rede-pe .campo-txt");
    await t.fala("O alfinete manda a sua localização, ou um ponto que você marca no mapa.", () => $("#rede-pe .botao"));
    await t.fala("Quem recebe toca em Ver no mapa, e o mapa vai até o local.");
  }
  await t.fala("Alertas: avisos no mapa, com uma placa amarela. Valem 7 dias.", aba("alertas")); await t.tocar(aba("alertas")); await t.espera(600);
  if (!R.oculto) await t.fala("Em Novo alerta, você escolhe o local e escreve o título. Cada pessoa pode ter até 5 ativos.", "#rede-corpo .botao.primario");
  await t.fala("Tocando na placa, você comenta, ou salva o local nas suas medições e desenhos. Quem criou o alerta pode renovar ou excluir.");
  await t.fala("Faltando 12 horas para expirar, quem criou recebe um aviso para concluir ou renovar.", "#faixa");
  if (R.cx) {
    await t.fala("Inbox: mensagem particular, só entre usuários com conta. Só quem recebe consegue ler.", aba("inbox")); await t.tocar(aba("inbox")); await t.espera(600);
    await t.fala("Para começar uma conversa, toque no envelope ao lado do nome, na lista Online. As mensagens somem em 24 horas. Se não forem lidas nesse prazo, ficam até 72 horas.");
  }
  await t.fala("Para fechar, toque no X.", "#rede-x"); await t.tocar("#rede-x"); await t.espera(300);
}]);

// ---------------------------------------------------------------- grupos e tópicos do menu
// Conteúdo (o que fazer) separado dos painéis (onde fica cada botão)
const PAINEIS = [
  { id: "superior", ic: "⬆️", tit: "Painel superior", sub: "Pesquisar, Temas, Filtros e Rota" },
  { id: "inferior", ic: "⬇️", tit: "Painel inferior", sub: "ferramentas do rodapé" },
  { id: "lateral", ic: "➡️", tit: "Painel lateral", sub: "botões da direita" },
  { id: "faixa", ic: "ℹ️", tit: "Faixa de status", sub: "notificações e resumo" },
];
const BASICAS = [
  { id: "pesquisar", ic: "🔎", tit: "Pesquisar uma fazenda" },
  { id: "talhao", ic: "📋", tit: "Cartão do talhão e atributos", sub: () => (tem.atr() ? "" : "nesta conta: só o cartão") },
  { id: "rota", ic: "🧭", tit: "Rota de fazenda a fazenda", sub: "e as opções: pedágio, cidades, bloqueio" },
  { id: "rotaGps", ic: "📍", tit: "Rota da minha localização" },
  { id: "rede", ic: "🌐", tit: "GSI Messenger", sub: () => (tem.inbox() ? "online, chat, alertas e inbox" : tem.online() ? "online, chat e alertas" : "chat e alertas"), cond: () => !!G.rede?.on },
];
const AVANCADAS = [
  { id: "temas", ic: "🎨", tit: "Temas e legenda", cond: tem.temas },
  { id: "filtros", ic: "🔽", tit: "Filtros", cond: tem.filtros },
  { id: "evitar", ic: "🏙️", tit: "Rota evitando cidades" },
  { id: "bloquear", ic: "⛔", tit: "Bloquear caminho" },
  { id: "medir", ic: "📏", tit: "Medir" },
  { id: "desenhar", ic: "✏️", tit: "Desenhar e pendentes" },
  { id: "exportar", ic: "📤", tit: "Exportar desenhos" },
  { id: "calcular", ic: "🧮", tit: "Calcular: perfil de elevação" },
  { id: "radar", ic: "🌧️", tit: "Radar e clima" },
  { id: "camadas", ic: "🗂️", tit: "Menu Camadas" },
  { id: "config", ic: "⚙️", tit: "Menu Configurações" },
  { id: "longo", ic: "👆", tit: "Toque longo no mapa" },
];
const disponiveis = (l) => l.filter((x) => !x.cond || x.cond());
const RESUMIDO = ["pesquisar", "talhao", "rota", "rede"];   // T.rede volta vazio se o GSI Messenger não abriu
const COMPLETO = () => [...disponiveis(PAINEIS), ...disponiveis(BASICAS), ...disponiveis(AVANCADAS)].map((x) => x.id);
// do que se trata, em poucas palavras, antes de começar
const SOBRE_GRUPO = {
  resumido: "Este guia é resumido: o essencial em poucos minutos. Pesquisar uma fazenda, ver os dados do talhão, fazer uma rota e o GSI Messenger.",
  basicas: "Este guia é básico: o uso do dia a dia. Pesquisar, ver o cartão do talhão, traçar rotas com as opções, e o GSI Messenger.",
  avancadas: "Este guia é avançado: temas, filtros, rotas evitando cidades, bloqueios, medir, desenhar, arquivos, cálculos, radar e configurações.",
  paineis: "Este guia mostra os painéis do app: onde fica cada botão, sem entrar em detalhe de cada função.",
  completo: "Este guia é completo: todos os painéis e todas as funções, do básico ao avançado. Leva alguns minutos.",
};
const SOBRE = {
  superior: "o painel de cima, com as abas Pesquisar, Temas, Filtros e Rota.",
  inferior: "o painel de baixo: medir, desenhar, calcular, camadas, legenda, radar e clima.",
  lateral: "os botões da direita: camadas, medições, claro e escuro, economia, configurações, GSI Messenger e bússola.",
  faixa: "a faixa logo abaixo das abas: as notificações, uma de cada vez.",
  pesquisar: "como encontrar uma fazenda pelo código ou pelo nome.",
  get talhao() { return tem.atr() ? "o cartão do talhão: área, estágio e os atributos." : "o cartão do talhão: fazenda, quadra e talhão."; },
  rota: "como traçar o caminho de uma fazenda até outra, e as opções da rota.",
  rotaGps: "como traçar a rota saindo de onde você está.",
  get rede() { return tem.inbox() ? "quem está online, o chat, os alertas e as mensagens particulares." : tem.online() ? "quem está online, o chat e os alertas." : "o chat e os alertas, com quem também usa o app."; },
  temas: "como pintar os talhões por um dado, como variedade ou idade.",
  filtros: "como mostrar só os talhões que interessam.",
  evitar: "uma rota que desvia das cidades.",
  bloquear: "como bloquear um trecho de estrada, para a rota desviar.",
  medir: "como medir distância, área e círculo.",
  desenhar: "como desenhar pontos, linhas e áreas, e o que são os pendentes.",
  exportar: "como levar suas medições e desenhos num arquivo KML ou KMZ.",
  calcular: "o perfil de elevação de um caminho.",
  radar: "o radar de chuva e a previsão do tempo.",
  camadas: "importar arquivos e organizar o que fica por cima.",
  config: "as configurações do app.",
  longo: "o que acontece quando você segura o dedo no mapa.",
};
const TITULO = Object.fromEntries([...PAINEIS, ...BASICAS, ...AVANCADAS].map((x) => [x.id, x.tit]));

function introducao(sobreGrupo) {
  return async (t) => {
    limparTudo();
    await t.fala("Olá! Vou mostrar mexendo no aplicativo de verdade.");
    await t.fala("Nesta faixa aparece o que eu estou falando. As setas voltam ou avançam, o alto-falante liga ou desliga a voz, e o X encerra.", "#faixa-ctl");
    if (visitante()) await t.fala("Este é o guia do Visitante: mostra só o que funciona sem conta. Entrando com o usuário do GSI Earth, aparecem mais funções.");
    if (sobreGrupo) await t.fala(sobreGrupo);
  };
}
const sobreTopico = (id) => async (t) => { limparTudo(); await t.fala(`Sobre ${TITULO[id] || id}: ${SOBRE[id]}`); };
function final(txt) {
  return async (t) => {
    limparTudo();
    await t.fala(txt);
    await t.fala("Para ver de novo, toque na interrogação, no rodapé.", "#b-ajuda");
  };
}
function rodar(ids, fim, grupo) {
  ex = exemplo();
  if (!ex) return G.aviso("Os talhões ainda estão carregando: tente daqui a pouco.");
  estado = { evitar: pref.evitar, tema: pref.tema, modo: pref.modo, talhoes: pref.talhoes, pend: new Set((G.pendentes?.() || []).map((x) => x.id)) };
  const topicos = ids.flatMap((id) => { const ps = T[id] ? T[id]() : []; return ps.length ? [SOBRE[id] ? sobreTopico(id) : null, ...ps].filter(Boolean) : []; });
  passos = [introducao(SOBRE_GRUPO[grupo]), ...topicos, final(fim)];
  ativo = true; caixa.hidden = false; document.body.classList.add("em-tour"); G.emTour = true;
  ir(0);
}

function fecharMenu() { caixa.querySelector(".tour-menu")?.remove(); caixa.querySelector(".tour-menu-fundo")?.remove(); if (!ativo) caixa.hidden = true; }
function menu() {
  fecharMenu();
  const fundo = el("div", "tour-menu-fundo"), m = el("div", "tour-menu");
  fundo.onclick = fecharMenu;   // tocar fora fecha
  const x = el("button", "x-menu"); x.setAttribute("aria-label", "Fechar"); x.textContent = "X"; x.onclick = fecharMenu; m.append(x);
  const bt = (ic, tit, sub, fn, cls, destino = m) => {
    const b = el("button", "botao topico " + (cls || "")); const tx = el("span");
    tx.append(document.createTextNode(tit)); if (sub) tx.append(el("small", null, sub));
    b.append(el("i", null, ic), tx); b.onclick = () => { desbloquearVoz(); fecharMenu(); fn(); }; destino.append(b);
  };
  const grupo = (ic, tit, sub, itens) => {   // recolhido: um toque abre a lista de tópicos
    const cab = el("button", "botao topico grupo-cab"), tx = el("span"), corpo = el("div", "grupo-itens");
    tx.append(document.createTextNode(tit), el("small", null, sub)); cab.append(el("i", null, ic), tx, el("em", "seta-grupo", "▸"));
    corpo.hidden = true; G.recolhivel(cab, corpo);   // abrir um grupo recolhe o outro
    for (const it of itens) bt(...it, null, corpo);
    m.append(cab, corpo);
  };
  const ids = (l) => disponiveis(l).map((x) => x.id), sub = (x) => (typeof x.sub === "function" ? x.sub() : x.sub);
  const msg = G.rede?.on ? " e GSI Messenger" : "";
  m.append(el("b", null, "Como usar o GSI Maps"),
    el("p", null, visitante() ? "Guia do Visitante: só o que funciona sem conta. O tutorial mexe no app de verdade e desfaz tudo no fim."
      : "Escolha o que quer aprender. O tutorial mexe no app de verdade e desfaz tudo no fim."));
  bt("⚡", "Resumido", `o essencial: pesquisar, cartão do talhão, rota${msg}`, () => rodar(RESUMIDO, "Pronto! Esse é o essencial. Em Funções você escolhe um tópico de cada vez.", "resumido"), "primario");
  bt("📚", "Completo", "painéis e todas as funções, do básico ao avançado", () => rodar(COMPLETO(), "Pronto! Você viu todas as funções do GSI Maps.", "completo"));
  bt("📗", "Básico", `pesquisa, cartão do talhão, rotas e opções${msg}`, () => rodar(ids(BASICAS), "Pronto! Esse é o básico.", "basicas"));
  bt("📘", "Avançado", "temas, filtros, medir, desenhar, radar…", () => rodar(ids(AVANCADAS), "Pronto! Esse é o avançado.", "avancadas"));
  grupo("🧩", "Funções", "um tópico de cada vez", [...disponiveis(BASICAS), ...disponiveis(AVANCADAS)].map((x) => [x.ic, x.tit, sub(x), () => rodar([x.id], "Pronto! Terminamos este tópico.")]));
  grupo("🗂️", "Painéis", "onde fica cada botão", disponiveis(PAINEIS).map((x) => [x.ic, (x.id === "faixa" ? "Sobre a " : "Sobre o ") + x.tit.charAt(0).toLowerCase() + x.tit.slice(1), x.sub, () => rodar([x.id], "Pronto! Terminamos este painel.")]));
  // ajuste de voz e velocidade
  if (pref.tourVoz == null) pref.tourVoz = !pref.tourMudo;
  const g = el("div", "grupo-op"), blocoAuto = el("div");
  const seg = (destino, rot, chave, ops, padrao) => {
    destino.append(el("p", "rotulo-campo", rot));
    const sg = el("div", "segmentos");
    const marcar = () => sg.querySelectorAll(".segmento").forEach((b, k) => b.classList.toggle("sel", String(ops[k][0]) === String(pref[chave] ?? padrao)));
    for (const [v, t] of ops) {
      const b = el("button", "segmento", t);
      b.onclick = () => { pref[chave] = v; if (chave === "tourVoz") pref.tourMudo = !v; G.salvarPref(); marcar(); blocoAuto.hidden = comVoz(); };
      sg.append(b);
    }
    marcar(); destino.append(sg);
  };
  seg(g, "AJUSTE DE VOZ", "tourVoz", [[true, "🔊 Com voz"], [false, "🔇 Sem voz"]], true);
  seg(blocoAuto, "SEM VOZ: AVANÇAR SOZINHO APÓS", "tourAuto", [[5, "5 s"], [10, "10 s"], [20, "20 s"], [0, "Eu avanço"]], 10);
  blocoAuto.hidden = comVoz(); g.append(blocoAuto);
  seg(g, "VELOCIDADE (voz e tutorial)", "tourVel", [[1, "1.0x"], [1.5, "1.5x"]], 1);
  m.append(g);
  caixa.append(fundo, m); caixa.hidden = false;
}
function desbloquearVoz() {   // iPhone: a 1ª fala precisa sair de um toque
  if (!comVoz()) return;
  try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; u.lang = "pt-BR"; speechSynthesis.speak(u); } catch {}
}

// ---------------------------------------------------------------- iniciar / encerrar
G.iniciarTour = (modo) => {
  if (ativo) return;
  if (!G.feicoes?.length || !G.fazendas?.length) return G.aviso("Os talhões ainda estão carregando: tente daqui a pouco.");
  if (modo === "resumido") return rodar(RESUMIDO, "Pronto! Esse é o essencial.", "resumido");
  if (modo === "completo") return rodar(COMPLETO(), "Pronto! Você viu todas as funções.", "completo");
  if (modo && T[modo]) return rodar([modo], "Pronto! Terminamos este tópico.");
  menu(modo === "basicas" || modo === "avancadas" ? modo : "inicio");
};
function encerrar() {
  ativo = false; token.fim = true; clearTimeout(tAuto); calar();
  caixa.hidden = true; fecharMenu();
  pisca.hidden = true; alvoPisca = alvoFoco = null; foco.classList.add("sem"); dedo.classList.remove("mostra", "toca");
  document.body.classList.remove("em-tour"); G.emTour = false;
  G.legenda(null); G.controlesTour(null);
  limparTudo(); G.mapa?.rotateTo(0, { duration: 0 });
  if (!$("#b-rede").hidden) G.recolherRede?.();
  if (estado) {   // devolve o que o tutorial mudou
    pref.evitar = estado.evitar; pref.modo = estado.modo; G.salvarPref(); G.aplicarModo(); G.sincronizarOpcoesRota?.();
    if (estado.tema && pref.tema !== estado.tema) G.aplicarTema(estado.tema);
    if (estado.talhoes !== false && pref.talhoes === false) { pref.talhoes = true; G.salvarPref(); G.aplicarTalhoes?.(); }
    const p = G.pendentes?.() || []; if (p.some((x) => !estado.pend.has(x.id))) localStorage.setItem(CHAVE_PEND, JSON.stringify(p.filter((x) => estado.pend.has(x.id))));
    G.atualizarFaixa?.(); estado = null;
  }
  pref.tourVisto = true; G.salvarPref();
}
$("#b-ajuda").onclick = () => { G.fecharLista?.(); if (caixa.querySelector(".tour-menu")) return fecharMenu(); G.iniciarTour(); };
})();
