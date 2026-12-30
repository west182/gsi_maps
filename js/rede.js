// GSI Maps — GSI Messenger (Supabase): quem está online, chat de 24 h e alertas de 7 dias.
// Presença: a cada 60 s (5 min no econômico) o app manda nome + posição CIFRADOS (ECDH P-256 + AES-GCM) para a chave
// pública do grupo: tiers 0-1 cifram para a chave "a" (privada nos pacotes t1..t4), tiers 2-4 para a "b" (privada só em
// t2..t4). Assim o tier 1 vê tiers 0 e 1, os tiers 2+ veem todos, o Visitante não vê ninguém, e o tier nunca aparece.
// O banco só guarda o resumo (sha256) do segredo de cada um: ninguém mexe no que é do outro. Nada passa de 24 h, exceto
// alertas (7 dias, renováveis) e o inbox que não foi lido a tempo (72 h). A conta "guest" não aparece e não envia nada (só lê).
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el, pref = G.pref;
const SB = "https://nrccqhflarbommfrdgxw.supabase.co/rest/v1/";
const KEY = "sb_publishable_vAZ9IDjnIS6dj2HSeugwDQ_dOU4Gzxc";        // chave pública do Supabase (feita para ficar no app)
const T_EMITIR = 60, T_EMITIR_ECO = 300, FOLGA = 30, H24 = 864e5, H72 = 2592e5, H12 = 432e5, MAX_ALERTAS = 5;
const EC = { name: "ECDH", namedCurve: "P-256" };
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 4096) s += String.fromCharCode(...u8.subarray(i, i + 4096)); return btoa(s); };
const de64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
const juntar = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

const R = { on: false, oculto: false, podeVer: false, segredo: "", autor: "", idP: "", pub: null, privs: [], off: 0, conectado: false,
  pessoas: [], msgs: [], ultimoId: 0, alertas: [], coment: [], aba: "chat", lidoAlertas: false, avisouAbertura: false };
G.rede = R;
const agora = () => Date.now() + R.off;
const acertar = (t) => { const v = Date.parse(t); if (!isNaN(v)) R.off = v - Date.now(); };

// ---------------------------------------------------------------- Supabase (REST)
async function rpc(fn, corpo, keepalive) {
  const r = await fetch(SB + "rpc/" + fn, { method: "POST", keepalive: !!keepalive, cache: "no-store",
    headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error((j && j.message) || "erro " + r.status);
  return j;
}
async function ler(q) {
  const r = await fetch(SB + q, { headers: { apikey: KEY }, cache: "no-store" });
  if (!r.ok) throw new Error("erro " + r.status);
  return r.json();
}
const falhou = (e) => G.aviso(navigator.onLine === false ? "Sem internet agora." : "Não deu: " + e.message, 5000);

// ---------------------------------------------------------------- cifra da presença
async function chaveAES(bits) {
  const d = await crypto.subtle.digest("SHA-256", juntar(new Uint8Array(bits), enc.encode("gsi-net/v1")));
  return crypto.subtle.importKey("raw", d, "AES-GCM", false, ["encrypt", "decrypt"]);
}
let minha = null;   // chave efêmera desta abertura do app
async function cifrar(obj) {
  if (!minha) {
    const eph = await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: R.pub }, eph.privateKey, 256);
    minha = { epk: new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey)), k: await chaveAES(bits) };
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, minha.k, enc.encode(JSON.stringify(obj))));
  return b64(juntar(minha.epk, iv, ct));
}
const cacheK = new Map();
async function decifrar(s) {
  try {
    const u = de64(s); if (u.length < 65 + 12 + 17) return null;
    const epk = u.subarray(0, 65), iv = u.subarray(65, 77), ct = u.subarray(77), id = b64(epk);
    if (!cacheK.has(id)) {
      if (cacheK.size > 400) cacheK.clear();
      let achou = null;
      const pub = await crypto.subtle.importKey("raw", epk, EC, false, []);
      for (const priv of R.privs) {
        const k = await chaveAES(await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256));
        try { await crypto.subtle.decrypt({ name: "AES-GCM", iv }, k, ct); achou = k; break; } catch {}
      }
      cacheK.set(id, achou);
    }
    const k = cacheK.get(id); if (!k) return null;
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, k, ct)));
  } catch { return null; }
}

// ---------------------------------------------------------------- nome
const CHAVE_NOME_CONTA = () => "gsimaps.nomeRede." + G.sessao.login;
function nomeRede() {
  if (!G.sessao.chave) { const v = G.nomeVisitante(); return v ? `${v.nome} ${v.sobrenome}` : "Visitante"; }
  const g = localStorage.getItem(CHAVE_NOME_CONTA()); if (g) return g;
  return String(G.sessao.login).split(/[._\-\s]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ") || "Usuário";
}
async function alterarNome() {
  if (!G.sessao.chave) { const v = await G.pedirNomeVisitante(false); if (v) { G.montarUsuario?.(); render(); emitir(); } return; }
  const n = await G.pedirTexto("Seu nome no GSI Messenger", nomeRede());
  if (n == null) return;
  const t = n.trim().replace(/\s+/g, " ");
  if (t.length < 2) return G.aviso("Nome muito curto.");
  localStorage.setItem(CHAVE_NOME_CONTA(), t.slice(0, 60)); render(); emitir();
}
const iniciais = (n) => n.split(" ").filter((w) => w.length > 2 || /^[A-ZÀ-Ú]/.test(w)).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || n[0]?.toUpperCase() || "?";

// ---------------------------------------------------------------- presença: emitir
let tEmit = null, falhas = 0, ecoUlt = null;
function posicaoAtual() {
  if (G.pos && pref.redePonto !== "obs") return { x: G.pos.x, y: G.pos.y, a: Math.round(G.pos.acc || 0), o: 0 };
  const c = G.mapa.getCenter(); return { x: c.lng, y: c.lat, a: 0, o: 1 };   // sem GPS (ou escolhido): ponto de observação
}
const telaEmUso = () => document.visibilityState === "visible" && !fechado;
let fechado = false;
async function emitir() {
  clearTimeout(tEmit);
  if (!R.on || R.oculto || !telaEmUso()) return;          // localização só com a tela aberta e em uso, nunca em segundo plano
  const iv = pref.eco ? T_EMITIR_ECO : T_EMITIR; ecoUlt = !!pref.eco;
  try {
    const p = posicaoAtual();
    const dados = await cifrar({ n: nomeRede(), x: +p.x.toFixed(6), y: +p.y.toFixed(6), a: p.a, o: p.o, i: iv, ...(R.cx ? { c: R.cx.end, k: R.cx.pub } : {}) });
    if (!telaEmUso()) return;
    acertar(await rpc("emitir", { p_segredo: R.segredo + ":" + G.dispositivo, p_dados: dados }));
    falhas = 0; R.conectado = true;
    if (!telaEmUso()) { sair(); return; }                   // fechou enquanto enviava: tira na hora
    tEmit = setTimeout(emitir, iv * 1000);
  } catch {
    falhas++; R.conectado = false;
    if (!telaEmUso()) return;                     // tenta de novo no mesmo intervalo (nada abaixo de 60 s)
    tEmit = setTimeout(emitir, iv * 1000);
  }
}
function sair() { if (R.on && !R.oculto) rpc("sair", { p_segredo: R.segredo + ":" + G.dispositivo }, true).catch(() => {}); }

// ---------------------------------------------------------------- presença: quem está online
const marcPessoas = new Map();
async function lerPessoas() {
  const desde = new Date(agora() - (T_EMITIR_ECO + FOLGA) * 1000).toISOString();
  // só dados e hora (sem o id, ~25% menos tráfego): o começo dos dados (chave efêmera) já identifica cada aparelho
  const linhas = await ler("presenca?select=dados,em&em=gt." + encodeURIComponent(desde));
  const eu = minha ? b64(minha.epk).slice(0, 86) : "";
  const lista = [];
  for (const r of linhas) {
    r.id = String(r.dados).slice(0, 86);
    if (r.id === eu) continue;
    const d = await decifrar(r.dados);
    if (!d || !isFinite(d.x) || !isFinite(d.y)) continue;
    const em = Date.parse(r.em), iv = +d.i || T_EMITIR;
    if (agora() - em > (iv + FOLGA) * 1000) continue;               // sem sinal no prazo: offline
    lista.push({ id: r.id, nome: String(d.n || "?").slice(0, 60), x: +d.x, y: +d.y, a: +d.a || 0, o: !!d.o, eco: iv > 60, em,
      c: typeof d.c === "string" ? d.c : null, k: typeof d.k === "string" ? d.k : null });
    if (d.c && d.k) R.contatos[d.c] = { nome: String(d.n || "?").slice(0, 60), k: d.k };
  }
  lista.sort((p, q) => p.nome.localeCompare(q.nome, "pt-BR", { sensitivity: "base" }));
  R.pessoas = lista; desenharPessoas();
  if (aberta() && R.aba === "online") render();
}
function desenharPessoas() {
  const mostrar = R.podeVer && !pref.eco && pref.redeMapa !== false ? R.pessoas : [];
  const ids = new Set(mostrar.map((p) => p.id));
  for (const [id, m] of marcPessoas) if (!ids.has(id)) { m.remove(); marcPessoas.delete(id); }
  for (const p of mostrar) {
    let m = marcPessoas.get(p.id);
    if (!m) {
      const d = el("div", "pessoa-mk"); d.append(el("i", null, iniciais(p.nome)), el("span", null, p.nome.split(" ")[0]));
      d.onclick = (e) => { e.stopPropagation(); popPessoa(p.id); };
      m = new maplibregl.Marker({ element: d, anchor: "center" }).setLngLat([p.x, p.y]).addTo(G.mapa); marcPessoas.set(p.id, m);
    }
    m.setLngLat([p.x, p.y]); m.getElement().classList.toggle("obs", p.o);
    m.getElement().querySelector("span").textContent = p.nome.split(" ")[0];
  }
}
let pop = null;
function popPessoa(id) {
  const p = R.pessoas.find((x) => x.id === id); if (!p) return;
  pop?.remove();
  pop = new maplibregl.Popup({ closeButton: false, offset: 16, className: "pop-ponto" }).setLngLat([p.x, p.y])
    .setText(`${p.nome} · ${detalhe(p)}`).addTo(G.mapa);
  setTimeout(() => pop?.remove(), 5000);
}
const haQuanto = (ms) => { const s = Math.max(0, Math.round((agora() - ms) / 1000)); return s < 60 ? "agora" : s < 3600 ? `há ${Math.round(s / 60)} min` : `há ${Math.floor(s / 3600)} h`; };
const detalhe = (p) => [p.o ? "ponto de observação" : "GPS", p.eco ? "econômico" : null, haQuanto(p.em),
  G.pos ? G.km(G.dist([G.pos.x, G.pos.y], [p.x, p.y])) + " de você" : null].filter(Boolean).join(" · ");

// ---------------------------------------------------------------- chat (24 h)
const CHAVE_LIDO = "gsimaps.rede.lido";
async function lerChat() {
  const cols = "select=id,autor,nome,texto,lon,lat,em";
  const novas = await ler(`chat?${cols}&order=id` + (R.ultimoId ? `&id=gt.${R.ultimoId}` : ""));
  if (novas.length) { R.msgs.push(...novas); R.ultimoId = novas[novas.length - 1].id; }
  R.msgs = R.msgs.filter((m) => agora() - Date.parse(m.em) < H24);
  if (aberta() && R.aba === "chat") { marcarLido(); if (novas.length) render(); }
  atualizarSelo();
}
const lido = () => +localStorage.getItem(CHAVE_LIDO) || 0;
function marcarLido() { if (R.ultimoId > lido()) localStorage.setItem(CHAVE_LIDO, String(R.ultimoId)); atualizarSelo(); }
const naoLidas = () => R.msgs.filter((m) => m.id > lido() && m.autor !== R.autor).length;
async function enviarMsg(texto, ponto) {
  if (R.oculto) return G.aviso("A conta guest só lê o GSI Messenger.");
  try {
    await rpc("enviar_msg", { p_segredo: R.segredo, p_nome: nomeRede(), p_texto: texto || "", p_lon: ponto ? +ponto[0].toFixed(6) : null, p_lat: ponto ? +ponto[1].toFixed(6) : null });
    await lerChat(); render(); return true;
  } catch (e) { falhou(e); return false; }
}

// ---------------------------------------------------------------- alertas (7 dias)
const CHAVE_DISP = "gsimaps.rede.dispensados";
const dispensados = () => G.lerJSON(localStorage.getItem(CHAVE_DISP)) || {};
async function lerAlertas() {
  const [a, c] = await Promise.all([
    ler("alertas?select=id,autor,nome,titulo,texto,lon,lat,criado,expira&order=criado.desc"),
    ler("comentarios?select=id,alerta,autor,nome,texto,em&order=id")]);
  R.alertas = a.filter((x) => Date.parse(x.expira) > agora()); R.coment = c; R.lidoAlertas = true;
  const d = dispensados(), vivos = new Set(R.alertas.map((x) => x.id));
  for (const k of Object.keys(d)) if (!vivos.has(k)) delete d[k];
  localStorage.setItem(CHAVE_DISP, JSON.stringify(d));
  desenharAlertas();
  if (aberta() && R.aba === "alertas") render();
  const card = $("#p-alerta"); if (G.painelAberto === "#p-alerta" && card.dataset.id) { if (vivos.has(card.dataset.id)) montarCartao(card.dataset.id); else G.fecharPainel(); }
  atualizarSelo(); G.atualizarFaixa?.();
  if (!R.avisouAbertura) { R.avisouAbertura = true; avisarExpirando(); }
}
const comentariosDe = (id) => R.coment.filter((c) => c.alerta === id);
const souCriador = (a) => a.autor === R.autor;
const envolvido = (a) => souCriador(a) || comentariosDe(a.id).some((c) => c.autor === R.autor);
const podeModerar = (a) => souCriador(a) || !!R.mod;          // tier 2+ renova e exclui qualquer alerta (o banco confere)
const resta = (a) => {
  const m = Math.max(0, Math.round((Date.parse(a.expira) - agora()) / 60000));
  return m >= 1440 ? `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h` : m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
};
const expirando = () => { const d = dispensados(); return R.alertas.filter((a) => souCriador(a) && Date.parse(a.expira) - agora() < H12 && d[a.id] !== a.expira); };
// faixa de status: inbox, pessoas e chat, alertas expirando (cada um com o que abrir ao tocar)
G.itensRede = () => {
  if (!R.on) return [];
  const out = [], ni = naoLidasInbox(), nc = naoLidas(), nm = R.msgs.length, np = R.podeVer && !pref.eco ? R.pessoas.length : null;
  if (ni) out.push({ k: "inbox", t: `✉ Inbox: ${ni} mensage${ni > 1 ? "ns" : "m"} não lida${ni > 1 ? "s" : ""}`, cls: "fx-novo", acao: () => abrirGaveta("inbox") });
  if (nm || np) {
    const partes = [];
    if (np != null) partes.push(np ? `👥 ${np} pessoa${np === 1 ? "" : "s"} online` : "👥 ninguém mais online");
    if (nm) partes.push(`💬 ${nm} mensage${nm > 1 ? "ns" : "m"} no chat` + (nc ? ` (${nc} nova${nc > 1 ? "s" : ""})` : ""));
    out.push({ k: "chat", t: partes.join("  ·  "), cls: nc ? "fx-novo" : "", acao: () => abrirGaveta(nc || np == null ? "chat" : "online") });
  }
  for (const a of expirando()) out.push({ k: "al:" + a.id, t: `⚠ Alerta “${a.titulo}” expira em ${resta(a)}`, cls: "fx-alerta", acao: () => abrirAlerta(a.id) });
  return out;
};
function dispensar(a) { const d = dispensados(); d[a.id] = a.expira; localStorage.setItem(CHAVE_DISP, JSON.stringify(d)); atualizarSelo(); G.atualizarFaixa?.(); }

function iconeAlerta() {   // placa de advertência: losango amarelo, borda preta, "!" preto
  const n = 64, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d");
  g.translate(32, 32); g.rotate(Math.PI / 4);
  g.fillStyle = "#111"; g.beginPath(); g.roundRect(-21, -21, 42, 42, 5); g.fill();
  g.fillStyle = "#ffd400"; g.beginPath(); g.roundRect(-18, -18, 36, 36, 3.5); g.fill();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = "#111"; g.beginPath(); g.roundRect(29, 15, 6, 22, 3); g.fill(); g.beginPath(); g.arc(32, 44, 3.6, 0, 7); g.fill();
  return g.getImageData(0, 0, n, n);
}
const zAlertas = () => (G.regioes?.length ? 13 : 11.5);   // igual aos códigos das fazendas (mapa.js: Z_FAZENDA / Z_REGIAO)
function camadaAlertas() {
  const m = G.mapa; if (!m || m.getSource("alertas-rede")) return;
  m.addSource("alertas-rede", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  if (!m.hasImage("alerta-rede")) m.addImage("alerta-rede", iconeAlerta(), { pixelRatio: 2 });
  m.addLayer({ id: "alertas-rede", type: "symbol", source: "alertas-rede", minzoom: zAlertas(),
    layout: { "icon-image": "alerta-rede", "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.6, 16, 0.95] } });
}
function desenharAlertas() {
  camadaAlertas();
  const m = G.mapa; if (!m?.getLayer("alertas-rede")) return;
  m.setLayerZoomRange("alertas-rede", zAlertas(), 24);
  m.getSource("alertas-rede").setData({ type: "FeatureCollection", features: R.alertas.map((a) => ({ type: "Feature", geometry: { type: "Point", coordinates: [a.lon, a.lat] }, properties: { id: a.id } })) });
}
G.toqueAlerta = (e) => {
  if (!R.on || !G.mapa.getLayer("alertas-rede")) return false;
  const p = e.point, f = G.mapa.queryRenderedFeatures([[p.x - 14, p.y - 14], [p.x + 14, p.y + 14]], { layers: ["alertas-rede"] })[0];
  if (!f) return false;
  abrirAlerta(f.properties.id, true); return true;
};
function abrirAlerta(id, semVoar) {
  const a = R.alertas.find((x) => x.id === id); if (!a) return;
  fecharGaveta();
  if (!semVoar) G.pararSeguir(), G.mapa.flyTo({ center: [a.lon, a.lat], zoom: Math.max(G.mapa.getZoom(), zAlertas() + 2), duration: 900 });
  montarCartao(id); G.abrirPainel("#p-alerta", true);
}
function montarCartao(id) {
  const a = R.alertas.find((x) => x.id === id), box = $("#alerta-conteudo"); if (!a) return;
  $("#p-alerta").dataset.id = id;
  const cab = el("div", "alerta-cab"); cab.append(el("i", "placa"), el("b", null, a.titulo));
  const meta = el("small", "suave", `por ${a.nome} · expira em ${resta(a)}`);
  const partes = [cab, meta];
  if (a.texto) partes.push(el("p", "alerta-txt", a.texto));
  const cs = comentariosDe(id);
  if (cs.length) {
    partes.push(el("p", "rotulo-campo", `COMENTÁRIOS (${cs.length})`));
    for (const c of cs) { const d = el("div", "coment"); d.append(el("b", null, c.nome + " "), el("span", null, c.texto), el("small", "suave", " · " + hora(c.em))); partes.push(d); }
  }
  const bts = el("div", "alerta-bts");
  const bt = (t, cls, fn) => { const b = el("button", "botao mini " + (cls || ""), t); b.onclick = fn; bts.append(b); return b; };
  if (!R.oculto) bt("Comentar", "", () => comentar(a));
  if (!R.oculto && podeModerar(a)) bt("Renovar", "amarelo", () => renovar(a));
  if (podeModerar(a)) bt("Excluir", "perigo", () => excluir(a));
  bt("Salvar", "", () => { G.fecharPainel(true); G.criarPonto([a.lon, a.lat], a.titulo); });
  partes.push(bts);
  if (!podeModerar(a) && !R.oculto) partes.push(el("p", "dica", "Só quem criou pode renovar (mais 7 dias) ou excluir. “Salvar” guarda o local em Minhas medições e desenhos (o alerta continua valendo para todos até expirar)."));
  box.replaceChildren(...partes);
}
async function comentar(a) {
  const t = await G.pedirTexto("Comentar no alerta");
  if (!t) return;
  try { await rpc("comentar", { p_segredo: R.segredo, p_nome: nomeRede(), p_id: a.id, p_texto: t }); await lerAlertas(); G.aviso("Comentário enviado."); } catch (e) { falhou(e); }
}
async function renovar(a) {
  try { await rpc("renovar_alerta", { p_segredo: R.segredo, p_id: a.id, p_mod: R.mod || null }); await lerAlertas(); G.aviso(`Alerta “${a.titulo}” renovado por mais 7 dias.`); } catch (e) { falhou(e); }
}
async function excluir(a, semPerguntar) {
  if (!semPerguntar && !(await G.confirmar("Excluir alerta", `Excluir “${a.titulo}” para todos?`, "Excluir"))) return;
  try { await rpc("excluir_alerta", { p_segredo: R.segredo, p_id: a.id, p_mod: R.mod || null }); if (G.painelAberto === "#p-alerta") G.fecharPainel(); await lerAlertas(); G.aviso("Alerta excluído."); } catch (e) { falhou(e); }
}
// ao abrir o app: janela para cada alerta seu (ou que você comentou) com menos de 12 h
async function avisarExpirando() {
  for (const a of expirando()) {
    const r = await escolha("Alerta vai expirar", `O alerta “${a.titulo}” vai expirar em ${resta(a)}. Se não for renovado, ele some para todos.`,
      [["Concluir", "concluir", "verde"], ["Renovar", "renovar", "amarelo"]]);
    if (r === "renovar") await renovar(a);
    else if (r === "concluir") { if (souCriador(a)) await excluir(a, true); else dispensar(a); }
  }
}
function escolha(titulo, texto, botoes) {
  return new Promise((ok) => {
    const fundo = el("div", "dlg-fundo"), caixa = el("div", "dlg"), linha = el("div", "dlg-bts");
    caixa.append(el("b", "dlg-tit", titulo), el("p", "dlg-txt", texto));
    const fim = (v) => { fundo.remove(); ok(v); };
    for (const [t, v, cls] of botoes) { const b = el("button", "botao " + (cls || ""), t); b.onclick = () => fim(v); linha.append(b); }
    caixa.append(linha); fundo.append(caixa); document.body.append(fundo);
    fundo.onclick = (e) => { if (e.target === fundo) fim(null); };
  });
}
async function novoAlerta() {
  if (R.oculto) return G.aviso("A conta guest só lê o GSI Messenger.");
  if (R.alertas.filter(souCriador).length >= MAX_ALERTAS) return G.aviso(`Você já tem ${MAX_ALERTAS} alertas ativos. Exclua um ou espere expirar.`, 6000);
  const onde = await escolha("Novo alerta", "Onde fica o alerta?", [["Cancelar", null], ["Marcar no mapa", "mapa"], ["Minha localização", "gps", "primario"]]);
  if (!onde) return;
  let p;
  if (onde === "gps") { if (!G.pos) { G.iniciarGPS(false); return G.aviso("Sem GPS ainda. Tente de novo em instantes ou marque no mapa."); } p = [G.pos.x, G.pos.y]; }
  else { p = await escolherNoMapa("Toque no mapa onde fica o alerta"); if (!p) return; }
  const v = await formAlerta(); if (!v) return;
  try {
    const id = await rpc("criar_alerta", { p_segredo: R.segredo, p_nome: nomeRede(), p_titulo: v.titulo, p_texto: v.texto, p_lon: +p[0].toFixed(6), p_lat: +p[1].toFixed(6) });
    await lerAlertas(); G.aviso("Alerta criado: vale 7 dias."); abrirAlerta(id);
  } catch (e) { falhou(e); }
}
function formAlerta() {
  return new Promise((ok) => {
    const fundo = el("div", "dlg-fundo"), caixa = el("div", "dlg");
    caixa.append(el("b", "dlg-tit", "Novo alerta"));
    const t = el("input", "campo-txt"); t.placeholder = "Título (ex.: Ponte interditada)"; t.maxLength = 80;
    const x = el("textarea", "campo-txt area-txt"); x.placeholder = "Detalhes (opcional)"; x.maxLength = 1000; x.rows = 4;
    const erro = el("p", "erro"), linha = el("div", "dlg-bts"), c = el("button", "botao", "Cancelar"), b = el("button", "botao primario", "Criar");
    const fim = (v) => { fundo.remove(); ok(v); };
    c.onclick = () => fim(null);
    b.onclick = () => { const titulo = t.value.trim(); if (!titulo) { erro.textContent = "Escreva um título."; return; } fim({ titulo, texto: x.value.trim() }); };
    linha.append(c, b); caixa.append(t, x, erro, linha); fundo.append(caixa); document.body.append(fundo);
    setTimeout(() => t.focus(), 50);
  });
}
// escolher um ponto no mapa (alerta ou localização no chat), com barra de cancelar
function escolherNoMapa(msg) {
  return new Promise((ok) => {
    fecharGaveta(); if (G.painelAberto) G.fecharPainel(true);
    const barra = el("div", "barra-escolha"), c = el("button", "botao mini", "Cancelar");
    barra.append(el("span", null, msg), c); document.body.append(barra);
    const fim = (v) => { G.modoClique = null; barra.remove(); ok(v); };
    c.onclick = () => fim(null);
    G.modoClique = (ll) => fim([ll.lng, ll.lat]);
  });
}

// ---------------------------------------------------------------- mostrar um ponto (chat) no mapa
let marcVer = null, tVer = null;
function verNoMapa(lon, lat, nome) {
  fecharGaveta(); if (G.painelAberto) G.fecharPainel(true);
  marcVer?.remove(); clearTimeout(tVer);
  const d = el("div", "pin-rede"); d.append(el("span", null, nome));
  marcVer = new maplibregl.Marker({ element: d, anchor: "bottom" }).setLngLat([lon, lat]).addTo(G.mapa);
  d.onclick = (e) => { e.stopPropagation(); marcVer?.remove(); marcVer = null; };
  tVer = setTimeout(() => { marcVer?.remove(); marcVer = null; }, 120000);
  G.pararSeguir();
  G.mapa.flyTo({ center: [lon, lat], zoom: Math.max(G.mapa.getZoom(), 16), duration: 900 });
}

// ---------------------------------------------------------------- inbox (mensagem particular entre contas)
// Some em 24 h se foi lida nesse prazo; se não foi, fica até completar 72 h do envio (mesma regra no banco: gsi_inbox.sql).
// Cada aparelho de conta tem um endereço aleatório e um par de chaves (guardados no aparelho). A chave pública vai na
// presença (cifrada); a mensagem vai cifrada só para quem recebe, com o nome e a chave de quem mandou (para responder).
// A cópia do que você mandou fica só no seu aparelho. Visitante e guest não têm inbox.
R.contatos = {}; R.inbox = []; R.ultInbox = 0; R.conversa = null; R.cx = null;
const CH_CX = () => "gsimaps.inbox." + G.sessao.login, CH_ENV = () => "gsimaps.inbox.env." + G.sessao.login, CH_LIDO_IB = () => "gsimaps.inbox.lido." + G.sessao.login;
async function caixaPostal() {
  const g = G.lerJSON(localStorage.getItem(CH_CX()));
  if (g && g.end && g.priv && g.pub) return { end: g.end, pub: g.pub, priv: await crypto.subtle.importKey("jwk", g.priv, EC, false, ["deriveBits"]) };
  const par = await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
  const v = { end: hex(crypto.getRandomValues(new Uint8Array(16))), pub: b64(new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey))),
    priv: await crypto.subtle.exportKey("jwk", par.privateKey) };
  localStorage.setItem(CH_CX(), JSON.stringify(v));
  return { end: v.end, pub: v.pub, priv: par.privateKey };
}
async function cifrarPara(pubB64, obj) {
  const pub = await crypto.subtle.importKey("raw", de64(pubB64), EC, false, []);
  const eph = await crypto.subtle.generateKey(EC, true, ["deriveBits"]);
  const k = await chaveAES(await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, eph.privateKey, 256));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(obj))));
  return b64(juntar(new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey)), iv, ct));
}
async function abrirInbox(s) {
  try {
    const u = de64(s), pub = await crypto.subtle.importKey("raw", u.subarray(0, 65), EC, false, []);
    const k = await chaveAES(await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, R.cx.priv, 256));
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(65, 77) }, k, u.subarray(77))));
  } catch { return null; }
}
const enviadas = () => (G.lerJSON(localStorage.getItem(CH_ENV())) || []).filter((m) => agora() - Date.parse(m.em) < H72);
const valeInbox = (m) => { const em = Date.parse(m.em), t = agora() - em; return t < H24 || (t < H72 && !(m.lido && Date.parse(m.lido) - em <= H24)); };
// avisa o banco do que já foi lido (é o que decide 24 ou 72 h); sem internet, tenta de novo na próxima leitura do inbox
async function avisarLidas() {
  const l = lidosInbox(), ate = new Map();
  for (const m of R.inbox) if (!m.avisada && !novaInbox(m, l)) { if (!m.lido) m.lido = new Date(agora()).toISOString(); ate.set(m.de, Math.max(ate.get(m.de) || 0, m.id)); }
  for (const [de, id] of ate) {
    const ms = R.inbox.filter((m) => m.de === de && m.id <= id && !m.avisada); ms.forEach((m) => (m.avisada = true));
    try { await rpc("inbox_lido", { p_para: R.cx.end, p_de: de, p_ate: id }); } catch { if (navigator.onLine === false) ms.forEach((m) => (m.avisada = false)); }
  }
}
async function lerInbox() {
  const novas = await ler(`inbox?select=*&para=eq.${R.cx.end}&order=id` + (R.ultInbox ? `&id=gt.${R.ultInbox}` : ""));
  for (const m of novas) {
    R.ultInbox = Math.max(R.ultInbox, m.id);
    const d = await abrirInbox(m.dados); if (!d || typeof d.t !== "string") continue;
    const nome = String(d.n || "?").slice(0, 60);
    R.inbox.push({ id: m.id, de: m.de, nome, t: d.t.slice(0, 1000), em: m.em, lido: m.lido || null, avisada: !!m.lido });
    if (typeof d.k === "string") R.contatos[m.de] = { nome, k: d.k };
  }
  avisarLidas();
  R.inbox = R.inbox.filter(valeInbox);
  if (novas.length && aberta() && R.aba === "inbox") render();
  atualizarSelo();
}
const lidosInbox = () => { const v = G.lerJSON(localStorage.getItem(CH_LIDO_IB())); return v && typeof v === "object" ? v : {}; };   // por conversa: último id lido
const novaInbox = (m, l = lidosInbox()) => m.id > (l[m.de] || 0);
const naoLidasInbox = () => { if (!R.cx) return 0; const l = lidosInbox(); return R.inbox.filter((m) => novaInbox(m, l)).length; };
function marcarLidoInbox() {
  const l = lidosInbox(), max = Math.max(0, ...R.inbox.filter((m) => m.de === R.conversa).map((m) => m.id));
  if (max > (l[R.conversa] || 0)) { l[R.conversa] = max; localStorage.setItem(CH_LIDO_IB(), JSON.stringify(l)); avisarLidas(); }
  atualizarSelo();
}
async function enviarInbox(para, texto) {
  const c = R.contatos[para]; if (!c?.k) { G.aviso("Essa pessoa não está mais disponível para mensagem particular."); return false; }
  try {
    const dados = await cifrarPara(c.k, { n: nomeRede(), k: R.cx.pub, t: texto });
    await rpc("enviar_inbox", { p_segredo: R.segredo, p_para: para, p_de: R.cx.end, p_dados: dados });
    const ls = enviadas(); ls.push({ para, nome: c.nome, t: texto, em: new Date(agora()).toISOString() });
    localStorage.setItem(CH_ENV(), JSON.stringify(ls.slice(-300)));
    return true;
  } catch (e) { falhou(e); return false; }
}
function conversas() {
  const mapa = new Map(), por = (end, nome, em, nova) => { const c = mapa.get(end) || { end, nome, ult: 0, n: 0 }; c.ult = Math.max(c.ult, Date.parse(em)); if (nome) c.nome = nome; if (nova) c.n++; mapa.set(end, c); };
  for (const m of enviadas()) por(m.para, R.contatos[m.para]?.nome || m.nome, m.em, false);
  const l = lidosInbox(); for (const m of R.inbox) por(m.de, m.nome, m.em, novaInbox(m, l));
  return [...mapa.values()].sort((a, b) => b.ult - a.ult);
}
function renderInbox(pe) {
  const out = [];
  if (!R.conversa) {
    out.push(el("p", "dica", "Mensagens particulares entre usuários com conta. Somem em 24 horas; se não forem lidas nesse prazo, ficam até 72 horas. Para começar, toque em ✉ ao lado de alguém na lista Online."));
    const cs = conversas();
    if (!cs.length) out.push(el("p", "dica", "Nenhuma mensagem particular."));
    for (const c of cs) {
      const it = el("button", "item-lista item-rede"), tx = el("div");
      tx.append(el("b", null, c.nome || "?"), el("small", c.n ? "expira" : null, c.n ? `${c.n} nova${c.n > 1 ? "s" : ""}` : haQuanto(c.ult)));
      it.append(el("i", "av-rede", iniciais(c.nome || "?")), tx); it.onclick = () => { R.conversa = c.end; render(); };
      out.push(it);
    }
    return out;
  }
  const c = R.contatos[R.conversa] || {}, nome = c.nome || conversas().find((x) => x.end === R.conversa)?.nome || "?";
  const topo = el("div", "conv-topo"), v = el("button", "link-mini", "‹ Conversas");
  v.onclick = () => { R.conversa = null; render(); };
  topo.append(v, el("b", null, nome)); out.push(topo);
  const msgs = [...R.inbox.filter((m) => m.de === R.conversa).map((m) => ({ eu: false, t: m.t, em: m.em })),
    ...enviadas().filter((m) => m.para === R.conversa).map((m) => ({ eu: true, t: m.t, em: m.em }))].sort((a, b) => Date.parse(a.em) - Date.parse(b.em));
  if (!msgs.length) out.push(el("p", "dica", "Escreva a primeira mensagem. Só essa pessoa consegue ler."));
  for (const m of msgs) { const d = el("div", "msg" + (m.eu ? " minha" : "")); d.append(el("p", null, m.t), el("small", null, hora(m.em))); out.push(d); }
  pe.hidden = false;
  if (!c.k) { pe.append(el("p", "dica", "Essa pessoa não está online agora: dá para mandar quando ela aparecer na lista Online ou te escrever.")); return out; }
  const i = el("input", "campo-txt"); i.placeholder = "Mensagem particular"; i.maxLength = 1000; i.enterKeyHint = "send";
  const env = el("button", "botao mini primario", "Enviar");
  const enviar = async () => { const t = i.value.trim(); if (!t) return; env.disabled = true; if (await enviarInbox(R.conversa, t)) { i.value = ""; render(); } env.disabled = false; };
  env.onclick = enviar; i.onkeydown = (e) => { if (e.key === "Enter") enviar(); };
  pe.append(i, env);
  return out;
}

// ---------------------------------------------------------------- gaveta (painel da esquerda)
const gaveta = $("#p-rede");
const aberta = () => !gaveta.hidden && !gaveta.classList.contains("recolhido");   // recolhida = fora da tela, só a aba na lateral
const hora = (t) => { const d = new Date(t), hoje = new Date(agora()).toDateString() === d.toDateString();
  return (hoje ? "" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " ") + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
function abrirGaveta(aba) {
  G.fecharLista?.(); G.fecharAba?.(); if (G.painelAberto) G.fecharPainel(true);
  // o chat só abre quando a pessoa toca nele: aberto, ele consulta o servidor a cada 15 s
  if (aba) R.aba = aba; else if (R.aba === "chat") R.aba = "online";
  if (R.aba === "inbox" && !R.cx) R.aba = "online";
  if (R.aba === "online" && !R.podeVer) R.aba = "alertas";
  G.expandiu("rede", () => aberta() && recolher());
  gaveta.classList.remove("recolhido"); $("#rede-recolher").setAttribute("aria-label", "Recolher"); gaveta.hidden = false; requestAnimationFrame(() => gaveta.classList.add("aberto"));
  $("#b-rede").classList.add("sel");
  render(); tick(true);
}
function fecharGaveta() {
  if (gaveta.hidden) return;
  G.recolheu("rede"); gaveta.classList.remove("aberto", "recolhido"); $("#b-rede").classList.remove("sel");
  setTimeout(() => { if (!gaveta.classList.contains("aberto")) gaveta.hidden = true; }, 250);
}
G.fecharRede = fecharGaveta;
G.recolherRede = () => {
  gaveta.hidden = false; gaveta.classList.add("recolhido"); $("#rede-recolher").setAttribute("aria-label", "Abrir GSI Messenger");
  requestAnimationFrame(() => gaveta.classList.add("aberto"));
};
$("#b-rede").onclick = () => (aberta() ? fecharGaveta() : abrirGaveta());
$("#rede-x").onclick = fecharGaveta;
function recolher() { G.recolheu("rede"); gaveta.classList.add("recolhido"); $("#rede-recolher").setAttribute("aria-label", "Abrir GSI Messenger"); }
$("#rede-recolher").onclick = () => (gaveta.classList.contains("recolhido") ? abrirGaveta() : recolher());
G.$$("#rede-abas .aba-cfg").forEach((b) => (b.onclick = () => { R.aba = b.dataset.aba; render(); tick(true); }));

function render() {
  if (!aberta()) return;
  G.$$("#rede-abas .aba-cfg").forEach((b) => { b.classList.toggle("sel", b.dataset.aba === R.aba); if (b.dataset.aba === "online") b.hidden = !R.podeVer; if (b.dataset.aba === "inbox") b.hidden = !R.cx; });
  const nIb = naoLidasInbox(), si = $("#rede-n-inbox"); si.hidden = !nIb || R.aba === "inbox"; si.textContent = nIb > 9 ? "9+" : nIb;
  const nAl = expirando().length, nCh = naoLidas();
  const sc = $("#rede-n-chat"), sa = $("#rede-n-alertas");
  sc.hidden = !nCh || R.aba === "chat"; sc.textContent = nCh > 9 ? "9+" : nCh; sa.hidden = !nAl; sa.textContent = nAl;
  const corpo = $("#rede-corpo"), pe = $("#rede-pe");
  pe.replaceChildren(); pe.hidden = true;
  if (R.aba === "online") corpo.replaceChildren(...renderOnline());
  else if (R.aba === "alertas") corpo.replaceChildren(...renderAlertas());
  else if (R.aba === "inbox" && R.cx) { corpo.replaceChildren(...renderInbox(pe)); if (R.conversa) { marcarLidoInbox(); requestAnimationFrame(() => (corpo.scrollTop = corpo.scrollHeight)); } }
  else { corpo.replaceChildren(...renderChat()); renderPeChat(pe); marcarLido(); requestAnimationFrame(() => (corpo.scrollTop = corpo.scrollHeight)); }
}
function linhaEu() {
  const d = el("div", "rede-eu"), b = el("button", "link-mini", "alterar");
  b.onclick = alterarNome;
  d.append(el("span", null, "Você: "), el("b", null, nomeRede()), b);
  if (R.oculto) d.append(el("small", "suave", " · conta guest: você não aparece e não envia nada"));
  else d.append(el("small", R.conectado ? "on" : "off", R.conectado ? " · conectado" : " · reconectando…"));
  return d;
}
function renderOnline() {
  const out = [linhaEu()];
  if (!R.oculto) {
    const seg = el("div", "segmentos mini");
    for (const [v, t] of [["gps", "Enviar meu GPS"], ["obs", "Ponto de observação"]]) {
      const b = el("button", "segmento" + ((pref.redePonto || "gps") === v ? " sel" : ""), t);
      b.onclick = () => { pref.redePonto = v; G.salvarPref(); render(); emitir(); };
      seg.append(b);
    }
    out.push(seg, el("p", "dica", pref.redePonto === "obs" ? "Os outros veem o centro do seu mapa, não o seu GPS." : "Sem GPS ligado, vai o centro do seu mapa (ponto de observação)."));
  }
  if (pref.eco) { out.push(el("p", "aviso-txt", "Modo econômico: a lista de quem está online fica desligada. Você continua aparecendo para os outros (sinal a cada 5 min).")); return out; }
  const lab = el("label", "alternar"), chk = el("input"); chk.type = "checkbox"; chk.checked = pref.redeMapa !== false;
  chk.onchange = () => { pref.redeMapa = chk.checked; G.salvarPref(); desenharPessoas(); };
  lab.append(el("span", null, "Mostrar no mapa"), chk, el("i")); out.push(lab);
  out.push(el("p", "rotulo-campo", `ONLINE AGORA (${R.pessoas.length})`));
  if (!R.pessoas.length) out.push(el("p", "dica", "Ninguém mais online agora."));
  for (const p of R.pessoas) {
    const it = el("button", "item-lista item-rede"), tx = el("div");
    tx.append(el("b", null, p.nome), el("small", null, detalhe(p)));
    it.append(el("i", "av-rede" + (p.o ? " obs" : ""), iniciais(p.nome)), tx);
    it.onclick = () => { fecharGaveta(); G.seguir = false; G.estadoGPS?.(); G.mapa.flyTo({ center: [p.x, p.y], zoom: Math.max(G.mapa.getZoom(), 16), duration: 900 }); setTimeout(() => popPessoa(p.id), 950); };
    if (R.cx && p.c && p.k && p.c !== R.cx.end) {   // inbox: só entre contas (visitante não manda nem recebe)
      const ib = el("span", "bt-inbox", "✉"); ib.setAttribute("role", "button"); ib.setAttribute("aria-label", "Mensagem particular");
      ib.onclick = (e) => { e.stopPropagation(); R.conversa = p.c; R.aba = "inbox"; render(); };
      it.append(ib);
    }
    out.push(it);
  }
  return out;
}
function renderChat() {
  const out = [];
  if (!R.msgs.length) out.push(el("p", "dica", "Nenhuma mensagem nas últimas 24 horas. Cada mensagem some 24 h depois de enviada."));
  for (const m of R.msgs) {
    const eu = m.autor === R.autor, d = el("div", "msg" + (eu ? " minha" : ""));
    if (!eu) d.append(el("b", null, m.nome));
    if (m.texto) d.append(el("p", null, m.texto));
    if (m.lon != null && m.lat != null) { const b = el("button", "ver-loc", "📍 Ver no mapa"); b.onclick = () => verNoMapa(m.lon, m.lat, eu ? "Você" : m.nome); d.append(b); }
    d.append(el("small", null, hora(m.em)));
    out.push(d);
  }
  return out;
}
function renderPeChat(pe) {
  pe.hidden = false;
  if (R.oculto) { pe.append(el("p", "dica", "A conta guest só lê o chat.")); return; }
  const i = el("input", "campo-txt"); i.placeholder = "Mensagem"; i.maxLength = 500; i.enterKeyHint = "send";
  const loc = el("button", "botao mini", "📍"); loc.setAttribute("aria-label", "Enviar localização");
  const env = el("button", "botao mini primario", "Enviar");
  const enviar = async () => { const t = i.value.trim(); if (!t) return; env.disabled = true; if (await enviarMsg(t)) i.value = ""; env.disabled = false; };
  env.onclick = enviar; i.onkeydown = (e) => { if (e.key === "Enter") enviar(); };
  loc.onclick = async () => {
    const r = await escolha("Enviar localização", "Qual localização enviar no chat?", [["Cancelar", null], ["Marcar no mapa", "mapa"], ["Minha localização", "gps", "primario"]]);
    if (!r) return;
    let p;
    if (r === "gps") { if (!G.pos) { G.iniciarGPS(false); return G.aviso("Sem GPS ainda. Tente de novo em instantes ou marque no mapa."); } p = [G.pos.x, G.pos.y]; }
    else { p = await escolherNoMapa("Toque no mapa no local que quer enviar"); if (!p) return abrirGaveta("chat"); }
    if (await enviarMsg(i.value.trim() || (r === "gps" ? "📍 Minha localização" : "📍 Localização"), p)) { i.value = ""; abrirGaveta("chat"); }
  };
  pe.append(i, loc, env);
}
function renderAlertas() {
  const out = [];
  const novo = el("button", "botao primario", "＋ Novo alerta"); novo.onclick = novoAlerta; novo.disabled = R.oculto; out.push(novo);
  out.push(el("p", "dica", `Alertas valem 7 dias e aparecem no mapa como placa ⚠ (a partir do zoom dos códigos das fazendas). Cada pessoa pode ter até ${MAX_ALERTAS} ativos.`));
  if (!R.alertas.length) out.push(el("p", "dica", R.lidoAlertas ? "Nenhum alerta ativo." : "Carregando…"));
  for (const a of R.alertas) {
    const it = el("button", "item-lista item-rede"), tx = el("div"), nc = comentariosDe(a.id).length;
    const exp = expirando().includes(a);
    tx.append(el("b", null, a.titulo), el("small", exp ? "expira" : null, [`por ${a.nome}`, `expira em ${resta(a)}`, nc ? `${nc} coment.` : null,
      G.pos ? G.km(G.dist([G.pos.x, G.pos.y], [a.lon, a.lat])) : null].filter(Boolean).join(" · ")));
    it.append(el("i", "placa"), tx); it.onclick = () => abrirAlerta(a.id);
    out.push(it);
  }
  return out;
}
function atualizarSelo() {
  const n = naoLidas() + naoLidasInbox() + expirando().length, s = $("#selo-rede");
  s.hidden = !n; s.textContent = n > 9 ? "9+" : n;
  $("#rede-ponto").hidden = !n;   // bolinha vermelha também na aba da gaveta recolhida
  if (aberta()) { const sc = $("#rede-n-chat"); sc.hidden = !naoLidas() || R.aba === "chat"; sc.textContent = naoLidas();
    const si = $("#rede-n-inbox"), ni = naoLidasInbox(); si.hidden = !ni || R.aba === "inbox"; si.textContent = ni > 9 ? "9+" : ni; }
}

// ---------------------------------------------------------------- ciclo
const ultimo = { p: 0, c: 0, a: 0 };
function tick(forcar) {
  if (!R.on || document.hidden) return;
  if (ecoUlt !== null && ecoUlt !== !!pref.eco) emitir();          // trocou o econômico: muda o intervalo já
  const t = Date.now(), ab = aberta();
  if (R.podeVer && !pref.eco) { if (forcar || t - ultimo.p >= (ab && R.aba === "online" ? T_EMITIR : 4 * T_EMITIR) * 1000) { ultimo.p = t; lerPessoas().catch(() => {}); } }
  else if (R.pessoas.length) { R.pessoas = []; desenharPessoas(); }
  const ic = ab && R.aba === "chat" ? 15e3 : pref.eco && !ab ? 6e5 : 60e3;   // chat na tela: 15 s; o resto, nunca abaixo de 60 s
  if (forcar || t - ultimo.c >= ic) { ultimo.c = t; lerChat().catch(() => {}); }
  const ii = pref.eco && !ab ? 6e5 : 60e3;
  if (R.cx && (forcar || t - (ultimo.i || 0) >= ii)) { ultimo.i = t; lerInbox().catch(() => {}); }
  if (forcar || t - ultimo.a >= (pref.eco ? 6e5 : ab && R.aba === "alertas" ? 6e4 : 18e4)) { ultimo.a = t; lerAlertas().catch(() => {}); }
  if (ab && R.aba === "online" && t % 15e3 < 5e3) render();         // "há x min" andando
}
// ---------------------------------------------------------------- uma sessão por conta (supabase/gsi_sessao.sql, só do GSI Maps)
// Entrar com usuário e senha registra uma sessão nova; o outro celular com a mesma conta volta para o login na próxima
// conferência (a cada 60 s com o app na tela). Guest, admin e viewer ficam de fora. Sem internet ou sem a tabela, não
// barra ninguém. O segredo vem de "m" (da senha) e é outro que o do chat: o banco guarda só o resumo dele.
// O GSI Earth tem o controle dele, separado (outra tabela): um não derruba o outro.
const SEM_LIMITE = new Set(["guest", "admin", "viewer"]);
let vigiando = false;
G.vigiarSessao = async () => {
  const s = G.sessao;
  if (vigiando || !s?.m || !s.sid || SEM_LIMITE.has(String(s.login).trim().toLowerCase())) return;
  vigiando = true;
  const corpo = { p_segredo: await sha("gsi-maps/sessao/" + s.m), p_sid: s.sid };
  let derrubado = false, ocupado = false;
  const conferir = async () => {
    if (derrubado || ocupado || document.hidden || navigator.onLine === false) return;
    ocupado = true;
    try {
      if (s.novoLogin) { await rpc("maps_sessao_entrar", corpo); s.novoLogin = false; }   // sem internet agora: tenta de novo depois
      if (await rpc("maps_sessao_ativa", corpo) === false) {
        derrubado = true;
        await G.escolher("Conta aberta em outro celular", "Alguém entrou com a sua conta em outro celular, então este foi desconectado. Se não foi você, entre de novo e troque a senha no GSI Earth.", [["Entendi", true, "primario"]]);
        G.sair();
      }
    } catch {} finally { ocupado = false; }
  };
  conferir(); setInterval(conferir, 60e3);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) conferir(); });
  addEventListener("online", conferir);
};
G.iniciarRede = async () => {
  try {
    const s = G.sessao, rede = G.indice?.rede;
    if (!rede || !window.crypto?.subtle || R.on) return;
    R.oculto = String(s.login).trim().toLowerCase() === "guest";
    if (s.chave && s.m) R.segredo = await sha("gsi-net/conta/" + s.m);        // conta: o mesmo em qualquer aparelho
    else {
      let v = localStorage.getItem("gsimaps.rede.segredo");
      if (!v || v.length < 64) { v = hex(crypto.getRandomValues(new Uint8Array(32))); localStorage.setItem("gsimaps.rede.segredo", v); }
      R.segredo = v;
    }
    R.autor = await sha(R.segredo);                                          // = public._autor(segredo) no banco
    R.idP = await sha(R.segredo + ":" + G.dispositivo + ":p");
    R.pub = await crypto.subtle.importKey("spki", de64(s.tier >= 2 ? rede.pb : rede.pa), EC, false, []);
    for (const k of [rede.a, rede.b, ...(s.redeExtra || [])].filter(Boolean)) { try { R.privs.push(await crypto.subtle.importKey("pkcs8", de64(k), EC, false, ["deriveBits"])); } catch (e) { console.warn("rede", e); } }
    R.podeVer = R.privs.length > 0;
    R.mod = typeof rede.mod === "string" ? rede.mod : null;
    // inbox só liga se a tabela existir no Supabase (gsi_inbox.sql) e para contas (não visitante, não guest)
    if (s.chave && !R.oculto && await ler("inbox?select=id&limit=1").then(() => true, () => false))
      R.cx = await caixaPostal().catch((e) => { console.warn("inbox", e); return null; });
    R.on = true; R.aba = R.podeVer ? "online" : "alertas";
    $("#b-rede").hidden = false;
    G.recolherRede();   // abre recolhida: só a aba na lateral, um toque mostra tudo
    camadaAlertas();
    emitir(); if (R.oculto) rpc("agora", {}).then(acertar).catch(() => {});
    tick(true); setInterval(tick, 5000);
    // saiu da tela (outro app, tela apagada, app fechado): para de enviar e some da lista na hora
    const parar = () => { clearTimeout(tEmit); R.conectado = false; sair(); };
    document.addEventListener("visibilitychange", () => { if (document.hidden) parar(); else { fechado = false; emitir(); tick(true); } });
    addEventListener("online", () => { emitir(); tick(true); });
    addEventListener("pagehide", () => { fechado = true; parar(); });
    document.addEventListener("freeze", () => { fechado = true; parar(); });
    addEventListener("pageshow", () => { if (!document.hidden) { fechado = false; emitir(); } });
    G.ouvintesPos.push(() => { if (!R.conectado && falhas === 0) emitir(); });   // 1º fix do GPS: manda logo
  } catch (e) { console.warn("GSI Messenger indisponível", e); }
};
})();
