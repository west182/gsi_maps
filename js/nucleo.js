// GSI Maps — núcleo: dados (pub/ sem cifra, t<tier>/ AES-GCM), login com a senha do GSI Earth, preferências,
// claro/escuro, painéis de baixo e avisos. Os outros arquivos usam tudo por window.G.
"use strict";
window.G = (() => {
const G = {};
G.CONTATO = "o administrador do GSI (ramal 9028)";   // o site é público: sem e-mail aqui
const PIMENTA = "gsi-maps/u1";                       // igual a publicar.PIMENTA_USUARIO
const CHAVE_SESSAO = "gsimaps.sessao", CHAVE_PREF = "gsimaps.pref";
G.$ = (s) => document.querySelector(s);
G.$$ = (s) => [...document.querySelectorAll(s)];
G.el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const $ = G.$, el = G.el;
G.lerJSON = (s) => { try { return JSON.parse(s); } catch { return null; } };
G.pref = Object.assign({ fundo: "claro", sat: false, talhoes: true, tema: null, opac: 45, ref: false, cidades: true, malhadores: true, km: true, radares: true, eco: false, rotulos: true, safra: true, reforma: true, quadras_100: true, desenhos: true, medicoes: true, estradasOff: true,
  modo: "claro", perfil: "fast", evitar: false, folga: 1.5, pedagio: true, fonte: "offline", raioBloq: 500 }, G.lerJSON(localStorage.getItem(CHAVE_PREF)) || {});
if ((G.pref.pv || 0) < 6) { G.pref.pedagio = true; G.pref.pv = 6; localStorage.setItem(CHAVE_PREF, JSON.stringify(G.pref)); }   // v6: evitar pedágios ligado no começo
if (G.pref.pv < 19) { G.pref.estradasOff = !G.pref.transp; G.pref.pv = 19; localStorage.setItem(CHAVE_PREF, JSON.stringify(G.pref)); }   // v19: offline ligado de padrão

// Lei do app: ao expandir algo, o que estava expandido recolhe (organiza e não polui a tela)
const expandidos = new Map();   // chave -> função que recolhe
G.expandiu = (chave, recolher) => {
  for (const [k, f] of [...expandidos]) if (k !== chave) { expandidos.delete(k); try { f(); } catch {} }
  if (recolher) expandidos.set(chave, recolher);
};
G.recolheu = (chave) => expandidos.delete(chave);
G.recolhivel = (cab, corpo) => {   // cabeçalho que abre/fecha um bloco seguindo a lei; devolve a função que recolhe
  const recolher = () => { corpo.hidden = true; cab.classList.remove("aberto"); G.recolheu(cab); };
  cab.onclick = () => { if (!corpo.hidden) return recolher(); G.expandiu(cab, recolher); corpo.hidden = false; cab.classList.add("aberto"); };
  return recolher;
};
document.addEventListener("toggle", (e) => {
  const d = e.target; if (d.tagName !== "DETAILS") return;
  if (d.open) G.expandiu(d, () => (d.open = false)); else G.recolheu(d);
}, true);
G.salvarPref = () => localStorage.setItem(CHAVE_PREF, JSON.stringify(G.pref));
G.sessao = null; G.versao = "";

// ---------------------------------------------------------------- números e textos
G.num = (v, d = 0) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: d, minimumFractionDigits: d });
G.km = (m) => m < 950 ? G.num(Math.round(m / 10) * 10) + " m" : G.num(m / 1000, 1) + " km";        // = osrm.km do Earth
G.minutos = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + " min" : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
G.semAcento = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
G.paraNum = (t) => { const v = parseFloat(String(t).replace(/\./g, "").replace(",", ".")); return isNaN(v) ? null : v; };

// ---------------------------------------------------------------- geometria (metros, aproximação local)
const R = 6371008.8;
G.dist = (a, b) => { const la = ((a[1] + b[1]) / 2) * Math.PI / 180;
  return Math.hypot((b[0] - a[0]) * Math.PI / 180 * Math.cos(la), (b[1] - a[1]) * Math.PI / 180) * R; };
G.comprimento = (cs) => { let t = 0; for (let i = 1; i < cs.length; i++) t += G.dist(cs[i - 1], cs[i]); return t; };
G.area = (anel) => {   // m² (projeção local equiretangular: ótima para talhões e fazendas)
  if (anel.length < 3) return 0;
  const lat0 = anel.reduce((s, p) => s + p[1], 0) / anel.length, k = Math.PI / 180 * R, kx = k * Math.cos(lat0 * Math.PI / 180);
  let s = 0;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) s += (anel[j][0] * kx) * (anel[i][1] * k) - (anel[i][0] * kx) * (anel[j][1] * k);
  return Math.abs(s / 2);
};
G.areaGeom = (g) => { const ps = g.type === "Polygon" ? [g.coordinates] : g.coordinates; let a = 0;
  for (const p of ps) { a += G.area(p[0]); for (const h of p.slice(1)) a -= G.area(h); } return a; };
G.perimetroGeom = (g) => { const ps = g.type === "Polygon" ? [g.coordinates] : g.coordinates; return ps.reduce((s, p) => s + G.comprimento(p[0]), 0); };
G.rumo = (a, b) => { const la1 = a[1] * Math.PI / 180, la2 = b[1] * Math.PI / 180, d = (b[0] - a[0]) * Math.PI / 180;
  return (Math.atan2(Math.sin(d) * Math.cos(la2), Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(d)) * 180 / Math.PI + 360) % 360; };
G.circulo = (x, y, r, n = 64) => { const pts = [], k = 111320, kx = k * Math.cos(y * Math.PI / 180);
  for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI; pts.push([x + (r * Math.cos(a)) / kx, y + (r * Math.sin(a)) / k]); }
  return pts; };

// ---------------------------------------------------------------- dados
const hex = (u8) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
const deHex = (s) => new Uint8Array(s.match(/../g).map((h) => parseInt(h, 16)));
const de64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const normalizar = (l) => String(l).trim().toLowerCase().split("\\").pop().split("@")[0].trim();
const texto = (u8) => new TextDecoder().decode(u8);
async function idUsuario(login) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(PIMENTA + normalizar(login)));
  return hex(new Uint8Array(d)).slice(0, 24);
}
async function baixar(caminho, semCache) {
  const url = "dados/" + caminho + (semCache ? "?t=" + Date.now() : "?v=" + G.versao);
  const r = await fetch(url, semCache ? { cache: "no-store" } : {});
  if (!r.ok) throw new Error(caminho + ": " + r.status);
  return new Uint8Array(await r.arrayBuffer());
}
async function gunzip(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function decifrar(chave, u8, aad) {
  const p = { name: "AES-GCM", iv: u8.slice(0, 12) };
  if (aad) p.additionalData = aad;
  return new Uint8Array(await crypto.subtle.decrypt(p, chave, u8.slice(12)));
}
G.arquivoTier = async (nome) => {   // pub/<nome>.gz (visitante) ou t<tier>/<nome>.bin
  if (!G.sessao.chave) return JSON.parse(texto(await gunzip(await baixar("pub/" + nome + ".gz"))));
  return JSON.parse(texto(await gunzip(await decifrar(G.sessao.chave, await baixar("t" + G.sessao.tier + "/" + nome + ".bin")))));
};
G.publico = async (nome) => JSON.parse(texto(await gunzip(await baixar("pub/" + nome + ".gz"))));
async function lerVersao() {
  try { G.versao = JSON.parse(texto(await baixar("versao.json", true))).v; localStorage.setItem("gsimaps.v", G.versao); }
  catch { G.versao = localStorage.getItem("gsimaps.v") || ""; }              // sem rede: a última baixada
}
async function lerContas() {
  try { const c = JSON.parse(texto(await baixar("contas.json", true))); localStorage.setItem("gsimaps.contas", JSON.stringify(c)); return c; }
  catch { return G.lerJSON(localStorage.getItem("gsimaps.contas")); }
}
async function abrirChave(contasJ, uid, mHex) {
  const u = contasJ && contasJ.u[uid];
  if (!u) return null;
  const km = await crypto.subtle.importKey("raw", deHex(mHex), "AES-GCM", false, ["decrypt"]);
  const bruta = await decifrar(km, de64(u.w), new TextEncoder().encode(uid));   // erro = senha errada/trocada
  let redeExtra = null;   // conta guest: chaves do GSI Messenger para ver todos (ninguém a vê)
  if (u.r) try { redeExtra = texto(await decifrar(km, de64(u.r), new TextEncoder().encode(uid + ":rede"))).split("|"); } catch {}
  return { tier: u.t, chave: await crypto.subtle.importKey("raw", bruta, "AES-GCM", false, ["decrypt"]), redeExtra };
}
async function derivar(senha, salHex, it) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: deHex(salHex), iterations: it }, base, 256);
  return hex(new Uint8Array(bits));
}

// ---------------------------------------------------------------- login
G.mostrarLogin = (msg) => {
  G.carregando("");
  $("#ui").hidden = true; $("#login").hidden = false;
  $("#erro-login").textContent = msg || "";
  const s = G.lerJSON(localStorage.getItem(CHAVE_SESSAO));
  if (s && s.login && !$("#usuario").value) $("#usuario").value = s.login;
};
async function entrar(ev) {
  ev.preventDefault();
  const login = normalizar($("#usuario").value), senha = $("#senha").value;
  const erro = (t) => { $("#erro-login").textContent = t; $("#b-entrar").disabled = false; $("#b-entrar").textContent = "Entrar"; };
  if (!login || !senha) return erro("Digite usuário e senha.");
  if (!window.crypto || !crypto.subtle || !window.DecompressionStream) return erro("Navegador antigo: atualize o Chrome/Safari para entrar.");
  $("#b-entrar").disabled = true; $("#b-entrar").textContent = "Entrando…";
  await lerVersao();
  const contasJ = await lerContas();
  if (!contasJ) return erro("Sem internet e sem dados guardados. Conecte-se para o primeiro acesso.");
  const uid = await idUsuario(login);
  const u = contasJ.u[uid];
  if (!u) return erro(`Usuário “${login}” ainda sem acesso no GSI Maps. Primeiro acesso: crie a senha no GSI Earth (passa a valer aqui no dia seguinte). Dúvidas: ${G.CONTATO}.`);
  let m, aberto;
  try { m = await derivar(senha, u.s, contasJ.it); aberto = await abrirChave(contasJ, uid, m); }
  catch { $("#senha").select(); return erro(`Senha incorreta (é a mesma do GSI Earth). Esqueceu? Peça o reset a ${G.CONTATO}.`); }
  const lembrar = $("#lembrar").checked, sid = novoSid();   // login novo = sessão nova (derruba a anterior da conta)
  localStorage.setItem(CHAVE_SESSAO, JSON.stringify(lembrar ? { login, uid, m, sid } : { login }));
  if (!lembrar) sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify({ login, uid, m, sid }));
  $("#senha").value = "";
  erro("");
  await G.iniciar({ login, tier: aberto.tier, chave: aberto.chave, m, redeExtra: aberto.redeExtra, sid, novoLogin: true });
}
// ---------------------------------------------------------------- identificação: nome do visitante e id do aparelho
const CHAVE_NOME = "gsimaps.nome", CHAVE_DISP = "gsimaps.dispositivo";
G.dispositivo = localStorage.getItem(CHAVE_DISP) || (() => { const v = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join(""); localStorage.setItem(CHAVE_DISP, v); return v; })();
G.nomeVisitante = () => G.lerJSON(localStorage.getItem(CHAVE_NOME));
const capitalizar = (s) => s.trim().replace(/\s+/g, " ").toLowerCase().split(" ")
  .map((w, i) => (i && /^(da|de|do|das|dos|e)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
G.pedirNomeVisitante = (obrigatorio = true, voltar = false) => new Promise((ok) => {   // voltar: botão para a tela de login
  const atual = G.nomeVisitante() || {};
  const fundo = el("div", "dlg-fundo"), caixa = el("div", "dlg");
  caixa.append(el("b", "dlg-tit", "Seu nome"), el("p", "dlg-txt", "Para entrar como visitante, informe nome e sobrenome."));
  const campo = (ph, v) => { const i = el("input", "campo-txt"); i.placeholder = ph; i.value = v || ""; i.autocomplete = "off"; i.autocapitalize = "words"; i.maxLength = 30; caixa.append(i); return i; };
  const n = campo("Nome", atual.nome), s = campo("Sobrenome", atual.sobrenome), erro = el("p", "erro");
  const linha = el("div", "dlg-bts"), okb = el("button", "botao primario", "Continuar");
  if (!obrigatorio || voltar) { const c = el("button", "botao", voltar ? "‹ Voltar" : "Cancelar"); c.onclick = () => { fundo.remove(); ok(null); }; linha.append(c); }
  const confirmar = () => {
    const nome = capitalizar(n.value), sobrenome = capitalizar(s.value);
    if (nome.length < 2 || sobrenome.length < 2) { erro.textContent = "Preencha nome e sobrenome."; return; }
    const v = { nome, sobrenome }; localStorage.setItem(CHAVE_NOME, JSON.stringify(v)); fundo.remove(); ok(v);
  };
  okb.onclick = confirmar; s.onkeydown = (e) => { if (e.key === "Enter") confirmar(); }; n.onkeydown = (e) => { if (e.key === "Enter") s.focus(); };
  linha.append(okb); caixa.append(erro, linha); fundo.append(caixa); document.body.append(fundo);
  setTimeout(() => n.focus(), 50);
});
async function entrarVisitante() {
  if (!G.nomeVisitante()) { G.carregando(""); if (!(await G.pedirNomeVisitante(true, true))) return G.mostrarLogin(); }
  localStorage.setItem(CHAVE_SESSAO, JSON.stringify({ visitante: true }));
  await lerVersao();
  await G.iniciar({ login: "Visitante", tier: 0, chave: null });
}
// uma sessão por conta (rede.js: G.vigiarSessao): id aleatório desta sessão, guardado junto do login
const novoSid = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
G.sessaoGuardada = async () => {
  const s = G.lerJSON(sessionStorage.getItem(CHAVE_SESSAO)) || G.lerJSON(localStorage.getItem(CHAVE_SESSAO));
  if (!s || (!s.visitante && !s.m)) return false;
  G.carregando("Abrindo…");
  await lerVersao();
  if (s.visitante) {   // "manter conectado" de antes do nome: pede uma vez
    if (!G.nomeVisitante()) {
      G.carregando("");
      if (!(await G.pedirNomeVisitante(true, true))) { localStorage.setItem(CHAVE_SESSAO, "{}"); G.mostrarLogin(); return true; }
      G.carregando("Abrindo…");
    }
    await G.iniciar({ login: "Visitante", tier: 0, chave: null }); return true;
  }
  try {
    const aberto = await abrirChave(await lerContas(), s.uid, s.m);
    if (!aberto) { G.mostrarLogin("Seu acesso ao GSI Maps foi removido ou mudou. Entre de novo."); return true; }
    let sid = s.sid, novoLogin = false;
    if (!sid) {   // login de antes da sessão única: registra agora
      sid = novoSid(); novoLogin = true;
      const st = sessionStorage.getItem(CHAVE_SESSAO) ? sessionStorage : localStorage;
      st.setItem(CHAVE_SESSAO, JSON.stringify({ ...s, sid }));
    }
    await G.iniciar({ login: s.login, tier: aberto.tier, chave: aberto.chave, m: s.m, redeExtra: aberto.redeExtra, sid, novoLogin });
  } catch {
    localStorage.setItem(CHAVE_SESSAO, JSON.stringify({ login: s.login }));
    sessionStorage.removeItem(CHAVE_SESSAO);
    G.mostrarLogin("Sua senha foi alterada. Entre com a senha nova.");
  }
  return true;
};
G.sair = () => {
  const s = G.lerJSON(localStorage.getItem(CHAVE_SESSAO)) || {};
  localStorage.setItem(CHAVE_SESSAO, JSON.stringify(s.login && !s.visitante ? { login: s.login } : {}));
  sessionStorage.removeItem(CHAVE_SESSAO);
  location.reload();
};

// ---------------------------------------------------------------- claro / escuro (automático segue o sistema)
const escuroSistema = matchMedia("(prefers-color-scheme: dark)");
G.aplicarModo = () => {
  const m = G.pref.modo || "auto";
  document.documentElement.dataset.tema = m === "auto" ? (escuroSistema.matches ? "escuro" : "claro") : m;
  G.$$("#u-modo .segmento").forEach((b) => b.classList.toggle("sel", b.dataset.modo === m));
  document.dispatchEvent(new Event("gsi-modo"));
};
escuroSistema.addEventListener?.("change", G.aplicarModo);
G.alternarModo = () => {   // botão do mapa: troca entre claro e escuro na hora
  G.pref.modo = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro";
  G.salvarPref(); G.aplicarModo();
};
G.escuro = () => document.documentElement.dataset.tema === "escuro";

// ---------------------------------------------------------------- avisos e carregando
G.carregando = (msg) => { $("#carregando").hidden = !msg; if (msg) $("#carregando-txt").textContent = msg; };
let tAviso = null;
G.aviso = (t, ms = 4500) => { const a = $("#aviso"); a.textContent = t; a.hidden = false; clearTimeout(tAviso); tAviso = setTimeout(() => (a.hidden = true), ms); };

// ---------------------------------------------------------------- painéis de baixo
G.painelAberto = null;
G.abrirPainel = (sel, semVeu) => {
  G.sairSelecao?.();
  if (G.painelAberto && G.painelAberto !== sel) G.fecharPainel(true);
  G.fecharLista?.();
  const p = $(sel); p.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => { p.classList.add("aberto"); G.ajustarFlutuantes(); }));
  G.painelAberto = sel;
  const veu = $("#veu"); veu.hidden = !!semVeu;
  if (!semVeu) requestAnimationFrame(() => veu.classList.add("mostra"));
};
G.fecharPainel = (rapido) => {
  if (!G.painelAberto) return;
  const sel = G.painelAberto, p = $(sel);
  p.classList.remove("aberto");
  if (rapido) p.hidden = true; else setTimeout(() => { if (!p.classList.contains("aberto")) p.hidden = true; }, 300);
  $("#veu").classList.remove("mostra"); setTimeout(() => { if (!$("#veu").classList.contains("mostra")) $("#veu").hidden = true; }, 250);
  G.painelAberto = null;
  document.dispatchEvent(new CustomEvent("gsi-fechou", { detail: sel }));
  G.ajustarFlutuantes();
};
G.ajustarFlutuantes = () => {   // GPS e selo do radar sobem junto com o cartão do talhão
  const p = $("#p-talhao");
  const h = G.painelAberto === "#p-talhao" ? Math.min(p.offsetHeight, innerHeight * 0.55) : 0;
  $("#b-gps").style.bottom = h ? `${h + 12}px` : ""; $("#b-modo-nav").style.bottom = h ? `${h + 80}px` : "";
  $("#b-limpar").style.bottom = h ? `${h + 20}px` : "";
};
function arrastarParaFechar(p) {
  let y0 = null, dy = 0;
  p.addEventListener("touchstart", (e) => { if (p.scrollTop <= 0) { y0 = e.touches[0].clientY; dy = 0; p.style.transition = "none"; } }, { passive: true });
  p.addEventListener("touchmove", (e) => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) p.style.transform = `translateY(${dy}px)`; }, { passive: true });
  p.addEventListener("touchend", () => { if (y0 == null) return; p.style.transition = ""; p.style.transform = ""; if (dy > 90) G.fecharPainel(); y0 = null; });
}
G.$$(".painel:not(.cheio)").forEach(arrastarParaFechar);
// X discreto em todo painel de arrastar (quem não arrasta também fecha); o do talhão já tem o seu
const X_SVG = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
G.$$(".painel:not(.cheio)").forEach((p) => {
  if (p.querySelector(".fechar")) return;
  const b = document.createElement("button"); b.className = "x-fechar"; b.setAttribute("aria-label", "Fechar"); b.setAttribute("data-fecha", ""); b.innerHTML = X_SVG;
  p.prepend(b);
});
G.$$("[data-fecha]").forEach((b) => (b.onclick = () => G.fecharPainel()));
$("#veu").onclick = () => G.fecharPainel();


// ---------------------------------------------------------------- UTM (SIRGAS 2000 ≈ WGS 84), série de Krüger como no Earth
G.UTM = (() => {
  const D = Math.PI / 180, a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, FE = 500000, FNs = 10000000;
  const n = f / (2 - f), A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64), sn = 2 * Math.sqrt(n) / (1 + n);
  const al = [0, n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
  const be = [0, n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480];
  const de = [0, 2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
  const zonaDe = (lon) => Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
  function fwd([lon, lat], zona = zonaDe(lon), sul = lat < 0) {
    const L0 = (zona * 6 - 183) * D, ph = lat * D, l = lon * D - L0, s = Math.sin(ph);
    const t = Math.sinh(Math.atanh(s) - sn * Math.atanh(sn * s));
    const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
    let E = eta, N = xi;
    for (let j = 1; j <= 3; j++) { E += al[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); N += al[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); }
    return [FE + k0 * A * E, (sul ? FNs : 0) + k0 * A * N];
  }
  function inv([E, N], zona, sul = true) {
    const L0 = (zona * 6 - 183) * D, xi = (N - (sul ? FNs : 0)) / (k0 * A), eta = (E - FE) / (k0 * A);
    let xp = xi, ep = eta;
    for (let j = 1; j <= 3; j++) { xp -= be[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); ep -= be[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
    const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
    let ph = chi;
    for (let j = 1; j <= 3; j++) ph += de[j] * Math.sin(2 * j * chi);
    return [(L0 + Math.atan2(Math.sinh(ep), Math.cos(xp))) / D, ph / D];
  }
  return { fwd, inv, zonaDe };
})();
G.Z0 = 22;                              // medidas planas em UTM 22S, como o Earth (EPSG:31982)
const u22 = (p) => G.UTM.fwd(p, G.Z0, true);
G.segs = (pts) => { const u = pts.map(u22), s = []; for (let i = 1; i < u.length; i++) s.push(Math.hypot(u[i][0] - u[i - 1][0], u[i][1] - u[i - 1][1])); return s; };
G.areaUTM = (pts) => { const u = pts.map(u22); let s = 0; for (let i = 0, j = u.length - 1; i < u.length; j = i++) s += (u[j][0] + u[i][0]) * (u[j][1] - u[i][1]); return Math.abs(s / 2); };
G.centroide = (pts) => {
  const u = pts.map(u22); let A = 0, x = 0, y = 0;
  for (let i = 0, j = u.length - 1; i < u.length; j = i++) { const k = u[j][0] * u[i][1] - u[i][0] * u[j][1]; A += k; x += (u[j][0] + u[i][0]) * k; y += (u[j][1] + u[i][1]) * k; }
  if (Math.abs(A) < 1e-9) { const m = u.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]); return G.UTM.inv([m[0] / u.length, m[1] / u.length], G.Z0); }
  return G.UTM.inv([x / (3 * A), y / (3 * A)], G.Z0);
};
G.fDist = (m) => m < 1000 ? `${G.num(m, m < 10 ? 2 : 1)} m` : `${G.num(m / 1000, 3)} km`;
G.fArea = (m2) => { const v = m2 / 1e4; return `${G.num(v, v < 0.01 ? 4 : 2)} ha`; };
G.coordTextos = (lon, lat) => {           // graus, GMS, UTM e CRS do ponto
  const z = G.UTM.zonaDe(lon), sul = lat < 0, [E, N] = G.UTM.fwd([lon, lat], z, sul);
  const gms = (v, pos, neg) => { const a = Math.abs(v), g = Math.floor(a), m = Math.floor((a - g) * 60), s = ((a - g) * 60 - m) * 60;
    return `${g}°${String(m).padStart(2, "0")}'${s.toFixed(2).padStart(5, "0").replace(".", ",")}" ${v < 0 ? neg : pos}`; };
  const epsg = sul ? (z >= 17 && z <= 25 ? 31960 + z : 32700 + z) : 32600 + z;
  return { graus: `${lat.toFixed(6)}, ${lon.toFixed(6)}`, gms: `${gms(lat, "N", "S")} ${gms(lon, "L", "O")}`,
    utm: `${Math.round(E)} E  ${Math.round(N)} N`, fuso: `${z}${sul ? "S" : "N"}`, crsUtm: `SIRGAS 2000 / UTM ${z}${sul ? "S" : "N"} (EPSG:${epsg})`, crsGeo: "SIRGAS 2000 / WGS 84 (EPSG:4326)" };
};
G.copiar = async (t) => {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = el("textarea"); a.value = t; document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); }
  G.aviso("Copiado: " + t, 2500);
};

// ---------------------------------------------------------------- diálogos do app (sem o "site diz" do navegador)
function dialogo(titulo, texto, campo, botoes, classe = "") {
  return new Promise((ok) => {
    const fundo = el("div", "dlg-fundo"), caixa = el("div", "dlg " + classe);
    caixa.append(el("b", "dlg-tit", titulo));
    if (texto) caixa.append(el("p", "dlg-txt", texto));
    let i = null;
    if (campo != null) { i = el("input", "campo-txt"); i.value = campo; caixa.append(i); }
    const linha = el("div", "dlg-bts");
    const fim = (v) => { fundo.remove(); ok(v); };
    botoes.forEach(([t, v, cls]) => { const b = el("button", "botao " + (cls || ""), t); b.onclick = () => fim(v === "campo" ? i.value.trim() : v); linha.append(b); });
    caixa.append(linha); fundo.append(caixa); document.body.append(fundo);
    fundo.onclick = (e) => { if (e.target === fundo) fim(campo != null ? undefined : false); };   // fora = nem sim nem não
    if (i) { i.onkeydown = (e) => { if (e.key === "Enter") fim(i.value.trim()); }; setTimeout(() => { i.focus(); i.select(); }, 50); }
  });
}
G.pedirTexto = (titulo, valor = "") => dialogo(titulo, "", valor, [["Cancelar", null], ["OK", "campo", "primario"]]);
G.pedirNome = (titulo, valor, texto = "") => dialogo(titulo, texto, valor, [["Descartar", null], ["Salvar", "campo", "primario"]]);
// tela cheia por padrão: app instalado abre em fullscreen (manifest); no navegador, no 1º toque
G.telaCheia = () => {
  const d = document.documentElement;
  if (document.fullscreenElement || !d.requestFullscreen || matchMedia("(display-mode: fullscreen)").matches) return;
  d.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
};
// toque (pointerup/click) conta como gesto para o navegador; pointerdown de dedo não conta. Repete a cada toque
// enquanto não estiver em tela cheia (o app instalado já abre assim pelo manifest).
for (const ev of ["click", "touchend"]) document.addEventListener(ev, G.telaCheia, { passive: true });
G.confirmar = (titulo, texto = "", sim = "OK", nao = "Cancelar") => dialogo(titulo, texto, null, [[nao, false], [sim, true, "primario"]]);
G.escolher = (titulo, texto, botoes, classe) => dialogo(titulo, texto, null, botoes, classe);   // botoes: [[texto, valor, classe], ...]

// ---------------------------------------------------------------- instalar no celular
let pedidoInstalar = null;
const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const instalado = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const botoesInstalar = () => G.$$(".instalar-app");
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); pedidoInstalar = e; botoesInstalar().forEach((b) => (b.hidden = false)); });
if (!instalado) botoesInstalar().forEach((b) => (b.hidden = false));
botoesInstalar().forEach((b) => (b.onclick = async () => {
  if (pedidoInstalar) { pedidoInstalar.prompt(); await pedidoInstalar.userChoice; pedidoInstalar = null; botoesInstalar().forEach((x) => (x.hidden = true)); }
  else if (ehIOS) $("#dica-ios").hidden = false;
  else G.confirmar("Instalar o GSI Maps", "Abra o menu ⋮ do Chrome e toque em “Instalar app” (ou “Adicionar à tela inicial”).", "Entendi", "Fechar");
}));
$("#dica-ok").onclick = () => ($("#dica-ios").hidden = true);

// ---------------------------------------------------------------- tela de login
$("#contato").textContent = G.CONTATO;
$("#form-login").onsubmit = entrar;
$("#b-visitante").onclick = entrarVisitante;
$("#ver-senha").onclick = () => { const s = $("#senha"); s.type = s.type === "password" ? "text" : "password"; };

G.limparCacheAntigo = async () => {      // dados de versões anteriores guardados pelo app
  if (!("caches" in window) || !G.versao) return;
  try {
    const c = await caches.open("gsimaps-dados");
    for (const req of await c.keys()) { const v = new URL(req.url).searchParams.get("v"); if (v && v !== G.versao) c.delete(req); }
  } catch {}
};
return G;
})();
