// GSI Maps — abas do cabeçalho (Pesquisar, Temas, Filtros; Rota fica em rotas.js), cartão do talhão, Atributos no
// formato do KMZ com o histórico TCH/ATR/TAH em barras (iguais ao GSI Earth: lista_kmz.py e histograma.py) e usuário.
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el, pref = G.pref;
G.atr = { r: [], l: {} }; G.rotIdx = {}; G.fazendas = []; G.areas = {};

// ================================================================ abas
G.abaAberta = null;
G.abrirAba = (nome) => {
  if (G.abaAberta === nome) return G.fecharAba();
  G.fecharLista?.();
  if (G.painelAberto && G.painelAberto !== "#p-talhao") G.fecharPainel(true);
  G.abaAberta = nome;
  G.$$(".aba").forEach((a) => a.classList.toggle("sel", a.dataset.aba === nome));
  G.$$(".conteudo-aba").forEach((c) => c.classList.toggle("sel", c.dataset.aba === nome));
  const p = $("#painel-aba"); p.hidden = false; p.style.animation = "none"; p.offsetHeight; p.style.animation = "";
  p.scrollTop = 0;
  document.dispatchEvent(new CustomEvent("gsi-aba", { detail: nome }));
};
G.fecharAba = () => {
  if (!G.abaAberta) return;
  G.abaAberta = null;
  G.$$(".aba").forEach((a) => a.classList.remove("sel"));
  $("#painel-aba").hidden = true;
  document.activeElement?.blur?.();
};
G.$$(".aba").forEach((a) => (a.onclick = () => G.abrirAba(a.dataset.aba)));
$("#fechar-aba").onclick = G.fecharAba; $("#x-aba").onclick = G.fecharAba;

// ================================================================ Pesquisar
document.addEventListener("gsi-aba", (e) => { if (e.detail === "pesquisar") { buscar(); setTimeout(() => $("#busca").focus(), 120); } });
$("#busca").oninput = () => buscar();
$("#busca").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); buscar(true); } };
function itemResultado(ul, titulo, sub, acao) { const li = el("li"); li.append(el("b", null, titulo)); if (sub) li.append(el("small", null, sub)); li.onclick = acao; ul.append(li); return li; }
G.coordDe = (q) => {
  const m = String(q).trim().match(/^(-?\d{1,2}(?:[.,]\d+)?)[\s;,]+(-?\d{1,3}(?:[.,]\d+)?)$/);
  if (!m) return null;
  const lat = +m[1].replace(",", "."), lng = +m[2].replace(",", ".");
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null;
};
G.buscarFazendas = (q, max = 40) => {
  const n = G.semAcento(q), achadas = [];
  for (const f of G.fazendas) {
    const nome = G.semAcento(f.nome || ""), id = String(f.id);
    const pontos = id === q ? 0 : id.startsWith(q) ? 1 : nome.startsWith(n) ? 2 : nome.includes(n) ? 3 : -1;
    if (pontos >= 0) achadas.push([pontos, f]);
  }
  achadas.sort((a, b) => a[0] - b[0] || String(a[1].id).length - String(b[1].id).length);
  return achadas.slice(0, max).map((x) => x[1]);
};
G.buscarCidades = (q, max = 5) => {   // cidades da região (offline), começo do nome primeiro
  const n = G.semAcento(q).trim(); if (n.length < 2) return [];
  const ps = (c) => { const t = G.semAcento(c.t); return t.startsWith(n) ? 0 : t.includes(" " + n) ? 1 : t.includes(n) ? 2 : -1; };
  return (G.cidades || []).map((c) => [ps(c), c]).filter(([p]) => p >= 0).sort((a, b) => a[0] - b[0]).slice(0, max).map(([, c]) => c);
};
G.nomeFazenda = (f) => f.nome ? `${f.id} · ${f.nome}` : `Fazenda ${f.id}`;
G.buscarLugares = async (q) => {   // Nominatim só ao confirmar (a política dele proíbe autocompletar)
  const u = `https://nominatim.openstreetmap.org/search?format=json&limit=6&countrycodes=br&accept-language=pt-BR&q=${encodeURIComponent(q)}`;
  const r = await fetch(u); if (!r.ok) throw new Error(r.status);
  return (await r.json()).map((x) => ({ nome: x.display_name, x: +x.lon, y: +x.lat, bb: x.boundingbox && [+x.boundingbox[2], +x.boundingbox[0], +x.boundingbox[3], +x.boundingbox[1]] }));
};
async function buscar(lugares) {
  const q = $("#busca").value.trim(), ul = $("#resultados"); ul.replaceChildren();
  const c = G.coordDe(q);
  if (c) itemResultado(ul, `${c[1]}, ${c[0]}`, "Ir para a coordenada", () => { G.fecharAba(); G.pararSeguir(); G.mapa.flyTo({ center: c, zoom: 16 }); G.destacarPonto?.(c);
    setTimeout(() => { const f = G.talhaoEm(c[0], c[1]); if (f) G.mostrarTalhao(f, false); }, 900); });
  if (!q) { itemResultado(ul, "Minha localização", "Mostrar onde estou", () => { G.fecharAba(); G.iniciarGPS(false); }); return; }
  for (const ci of G.buscarCidades(q))
    itemResultado(ul, ci.t, "Cidade", () => { G.fecharAba(); G.pararSeguir(); G.mapa.flyTo({ center: [ci.x, ci.y], zoom: 13 }); G.destacarPonto?.([ci.x, ci.y]); });
  for (const l of G.buscarMeusLugares?.(q) || [])
    itemResultado(ul, l.nome, l.tipo === "medida" ? "Minha medição" : "Meu desenho", () => { G.fecharAba(); G.pararSeguir(); G.mapa.flyTo({ center: l.c, zoom: 16 }); G.destacarPonto?.(l.c); });
  for (const f of G.buscarFazendas(q))
    itemResultado(ul, G.nomeFazenda(f), "Fazenda", () => { G.fecharAba(); G.pararSeguir(); G.mapa.fitBounds([[f.bbox[0], f.bbox[1]], [f.bbox[2], f.bbox[3]]], { padding: 50, maxZoom: 16 }); G.destacarFazenda?.(f); });
  for (const k of G.buscarKm?.(q) || [])
    itemResultado(ul, "KM " + k.n, "Marco de quilômetro da estrada", () => { G.fecharAba(); G.pararSeguir(); G.mapa.flyTo({ center: [k.x, k.y], zoom: 16 }); G.destacarPonto?.([k.x, k.y]); });
  if (lugares && !c) {
    const li = itemResultado(ul, "Procurando lugares…", "", null);
    try {
      const ls = await G.buscarLugares(q); li.remove();
      for (const l of ls) itemResultado(ul, l.nome.split(",").slice(0, 2).join(","), l.nome.split(",").slice(2, 5).join(",").trim(), () => {
        G.fecharAba(); G.pararSeguir(); if (l.bb) G.mapa.fitBounds([[l.bb[0], l.bb[1]], [l.bb[2], l.bb[3]]], { padding: 40, maxZoom: 16 }); else G.mapa.flyTo({ center: [l.x, l.y], zoom: 14 }); G.destacarPonto?.([l.x, l.y]); });
      if (!ls.length) itemResultado(ul, "Nenhum lugar encontrado.", "", null);
    } catch { li.querySelector("b").textContent = "Sem internet para buscar lugares."; }
  } else if (!c && q.length >= 3) itemResultado(ul, `🔎 Procurar “${q}” em endereços e lugares`, "cidades de todo o Brasil, ruas, lugares (precisa de internet)", () => buscar(true));
  else if (!ul.children.length) itemResultado(ul, "Nada encontrado.", "", null);
}

// ================================================================ Temas
G.montarTemas = () => {
  const caixa = $("#lista-temas"); caixa.replaceChildren();
  const grupos = {};
  for (const t of G.indice.temas) (grupos[t.grupo] ||= []).push(t);
  for (const [g, ts] of Object.entries(grupos)) {
    const d = el("div", "grupo-temas"); d.append(el("p", null, g));
    const fx = el("div", "fichas");
    for (const t of ts) { const b = el("button", "ficha", t.titulo); b.dataset.tema = t.id; b.onclick = () => G.aplicarTema(t.id); fx.append(b); }
    d.append(fx); caixa.append(d);
  }
  $("#opacidade").value = pref.opac;
  $("#opacidade").oninput = (e) => G.definirOpacidade(+e.target.value);
  G.$$('.aba[data-aba="temas"]')[0].hidden = G.indice.temas.length === 0;
};
document.addEventListener("gsi-tema", () => {
  const t = G.temaAtual;
  G.$$("#lista-temas .ficha").forEach((b) => b.classList.toggle("sel", b.dataset.tema === t.id));
  $("#leg-titulo").textContent = "Legenda · " + t.titulo;
  const leg = $("#legenda"); leg.replaceChildren();
  for (const l of t.legenda) {
    if (!l.n || G.transparente(l.c)) continue;
    const li = el("li"), i = el("i"); i.style.background = l.c;
    li.append(i, el("span", null, l.t), el("small", null, l.a != null ? G.num(l.a, 0) + " ha" : String(l.n)));
    leg.append(li);
  }
});

// ================================================================ Filtros (como o Earth: fichas com contagem, "ou" no grupo, "e" entre grupos)
const LIMITE_FICHAS = 36;
let facetas = null, marcados = {}, faixas = {}, verTodos = new Set(), abertos = new Set();
async function prepararFiltros() {
  if (facetas) return;
  $("#f-grupos").replaceChildren(el("p", "suave", "Carregando…"));
  const cats = G.indice.temas.filter((t) => t.tipo === "cat" || t.tipo === "quadra");
  const lidos = await Promise.all(cats.map((t) => G.lerTema(t.id).catch(() => null)));
  facetas = cats.map((t, i) => lidos[i] && { id: t.id, titulo: t.titulo, legenda: lidos[i].legenda, layers: lidos[i].layers }).filter(Boolean);
  // faixas mín/máx: área (pública) e TCH real (se o tier vê)
  G.faixasDef = [];
  if (Object.keys(G.areas).length) G.faixasDef.push({ id: "area", titulo: "Área do talhão (ha)", valor: (L) => G.areas[L] });
  if (G.rotIdx["TCH real"] != null) G.faixasDef.push({ id: "tch", titulo: "TCH real", valor: (L) => G.paraNum(G.valor(L, "TCH real")) });
  desenharFiltros();
}
document.addEventListener("gsi-aba", (e) => { if (e.detail === "filtros") prepararFiltros(); });
function calcular() {
  const universo = G.feicoes.map((f) => f.layer);
  const ativas = facetas.filter((f) => marcados[f.id]?.size).map((f) => ({ id: f.id, ok: new Set(universo.filter((L) => marcados[f.id].has(f.layers[L]))) }));
  const restr = (G.faixasDef || []).filter((d) => faixas[d.id] && (faixas[d.id].min != null || faixas[d.id].max != null)).map((d) => {
    const { min, max } = faixas[d.id];
    return new Set(universo.filter((L) => { const v = d.valor(L); return v != null && (min == null || v >= min) && (max == null || v <= max); }));
  });
  const dentroDe = (L, exceto) => ativas.every((a) => a.id === exceto || a.ok.has(L)) && restr.every((s) => s.has(L));
  const perm = ativas.length || restr.length ? new Set(universo.filter((L) => dentroDe(L, null))) : null;
  const contagem = {};
  for (const f of facetas) {
    const c = contagem[f.id] = {};
    for (const L of universo) { if (!dentroDe(L, f.id)) continue; const k = f.layers[L]; if (k != null) c[k] = (c[k] || 0) + 1; }
  }
  // Reforma e Quadras 100 seguem o mesmo filtro no mapa, sem entrar nas contagens
  const passa = (L) => ativas.every((a) => marcados[a.id].has(facetas.find((f) => f.id === a.id).layers[L]))
    && (G.faixasDef || []).every((d) => { const x = faixas[d.id]; if (!x || (x.min == null && x.max == null)) return true;
      const v = d.valor(L); return v != null && (x.min == null || v >= x.min) && (x.max == null || v <= x.max); });
  const permCont = perm ? new Set(G.layersContornos().filter(passa)) : null;
  return { perm, permCont, contagem, universo };
}
function desenharFiltros() {
  const { perm, permCont, contagem, universo } = calcular();
  G.aplicarFiltroMapa(perm, permCont);
  const lista = perm ? [...perm] : universo;
  const ha = lista.reduce((s, L) => s + (G.areas[L] || 0), 0);
  let somaT = 0, pesoT = 0;
  if (G.rotIdx["TCH real"] != null) for (const L of lista) { const t = G.paraNum(G.valor(L, "TCH real")), a = G.areas[L] || 0; if (t && a) { somaT += t * a; pesoT += a; } }
  $("#k-n").textContent = G.num(lista.length); $("#k-a").textContent = G.num(ha, 0); $("#k-t").textContent = pesoT ? G.num(somaT / pesoT, 1) : "—";
  const nAtivos = Object.values(marcados).filter((s) => s.size).length + Object.values(faixas).filter((f) => f.min != null || f.max != null).length;
  $("#f-limpar").hidden = !nAtivos; $("#selo-filtro").hidden = !nAtivos; $("#selo-filtro").textContent = nAtivos;
  $("#f-contador").textContent = perm ? `${G.num(perm.size)} de ${G.num(universo.length)}` : "";
  const caixa = $("#f-grupos"); caixa.replaceChildren();
  for (const f of facetas) {
    const sel = marcados[f.id] || new Set();
    const g = el("div", "grupo-filtro" + (sel.size ? " ativo" : ""));
    const cab = el("button"); cab.append(el("span", null, f.titulo)); if (sel.size) cab.append(el("em", null, sel.size));
    cab.append(el("small", "suave", abertos.has(f.id) ? "▴" : "▾"));
    cab.onclick = () => { abertos.has(f.id) ? abertos.delete(f.id) : abertos.add(f.id); desenharFiltros(); };
    g.append(cab);
    if (abertos.has(f.id)) {
      const corpo = el("div", "corpo"), fx = el("div", "fichas");
      const itens = f.legenda.map((l, k) => ({ l, k, n: contagem[f.id][k] || 0 })).filter((x) => x.l.n);
      itens.forEach((x, i) => {
        if (i >= LIMITE_FICHAS && !verTodos.has(f.id)) return;
        const b = el("button", "ficha" + (sel.has(x.k) ? " sel" : "") + (x.n ? "" : " zero"), x.l.t); b.append(el("i", null, G.num(x.n)));
        b.onclick = () => { const s = marcados[f.id] ||= new Set(); s.has(x.k) ? s.delete(x.k) : s.add(x.k); desenharFiltros(); };
        fx.append(b);
      });
      if (itens.length > LIMITE_FICHAS && !verTodos.has(f.id)) { const b = el("button", "ficha", `+${itens.length - LIMITE_FICHAS} outros · ver todos`); b.onclick = () => { verTodos.add(f.id); desenharFiltros(); }; fx.append(b); }
      corpo.append(fx); g.append(corpo);
    }
    caixa.append(g);
  }
  for (const d of G.faixasDef || []) {
    const fx = faixas[d.id] || {}, ativo = fx.min != null || fx.max != null;
    const g = el("div", "grupo-filtro" + (ativo ? " ativo" : ""));
    const cab = el("button"); cab.append(el("span", null, d.titulo)); if (ativo) cab.append(el("em", null, "1")); cab.append(el("small", "suave", abertos.has(d.id) ? "▴" : "▾"));
    cab.onclick = () => { abertos.has(d.id) ? abertos.delete(d.id) : abertos.add(d.id); desenharFiltros(); };
    g.append(cab);
    if (abertos.has(d.id)) {
      const corpo = el("div", "corpo faixa");
      const ent = (k, ph) => { const i = el("input", "campo-txt"); i.type = "number"; i.inputMode = "decimal"; i.placeholder = ph; i.value = fx[k] ?? "";
        i.onchange = () => { const v = i.value === "" ? null : +i.value; (faixas[d.id] ||= {})[k] = v; desenharFiltros(); }; return i; };
      corpo.append(ent("min", "mín."), el("span", "suave", "até"), ent("max", "máx."));
      g.append(corpo);
    }
    caixa.append(g);
  }
}
$("#f-limpar").onclick = () => { marcados = {}; faixas = {}; desenharFiltros(); };

// ================================================================ talhão
G.valor = (layer, rotulo) => { const l = G.atr.l[layer]; const i = G.rotIdx[rotulo]; return l && i != null ? l[i] || "" : ""; };
G.dicionario = (L) => { const d = {}; const l = G.atr.l[L] || []; G.atr.r.forEach((r, i) => (d[r] = l[i] || "")); return d; };
function titulos(L) {
  const d = G.dicionario(L);
  const id = d["ID fazenda"] || String(+L.slice(2, 8)), qd = d["Quadra"] || String(+L.slice(8, 11)), ta = d["Talhão"] || String(+L.slice(11, 14));
  const titulo = d["Fazenda"] ? `${id} · ${d["Fazenda"]}` : `Fazenda ${id}`;
  return { titulo, sub: `Fazenda ${id} · Quadra ${qd} · Talhão ${ta}` };
}
G.tituloTalhao = (L) => titulos(L);
G.mostrarTalhao = (f, peloGPS) => {
  G.marcarSelecao(f);
  const L = f.layer, { titulo, sub } = titulos(L);
  $("#t-titulo").textContent = titulo;
  $("#t-sub").textContent = (f.cam ? G.nomeCamada(f) + " · " : "") + sub.replace(/^Fazenda \d+ · /, "");
  $("#t-aqui").hidden = !peloGPS;
  const chips = $("#t-chips"); chips.replaceChildren();
  const k = G.temaAtual ? G.temaAtual.layers[L] : null;
  const corTema = k != null ? G.temaAtual.legenda[k] : null;
  const area = G.valor(L, "Área talhão (ha)") || (G.areas[L] != null ? G.num(G.areas[L], 2) : "");
  const itens = [["Área", area && area + " ha"], ["Estágio", G.valor(L, "Estágio")], ["Variedade", G.valor(L, "Variedade")], ["TCH real", G.valor(L, "TCH real")], ["Município", G.valor(L, "Município")]];
  if (corTema && G.temaAtual.id !== "quadra" && !itens.some((x) => x[1] === corTema.t)) itens.push([G.temaAtual.titulo, corTema.t]);
  for (const [r, v] of itens) if (v) { const c = el("div", "metrica"); c.append(el("b", null, v), el("small", null, r)); chips.append(c); }
  G.abrirPainel("#p-talhao", true);
};
$("#t-rota").onclick = () => { if (G.selecionado) G.comoChegar(G.centroTalhao(G.selecionado), titulos(G.selecionado.layer).titulo); };
// atributos chegam depois do mapa (inicio.js): atualiza o cartão aberto e refaz as faixas dos filtros
document.addEventListener("gsi-atr", () => {
  if (G.painelAberto === "#p-talhao" && G.selecionado) G.mostrarTalhao(G.selecionado, !$("#t-aqui").hidden);
  if (G.abaAberta !== "filtros") facetas = null;
});
G.centroTalhao = (f) => {   // ponto dentro do talhão mais perto do centro da caixa (a rota termina dentro dele)
  const c = G.centro(f);
  if (G.dentroAnel(c[0], c[1], (f.geom.type === "Polygon" ? f.geom.coordinates : f.geom.coordinates[0])[0])) return c;
  const anel = (f.geom.type === "Polygon" ? f.geom.coordinates : f.geom.coordinates[0])[0];
  return anel.reduce((m, p) => (G.dist(p, c) < G.dist(m, c) ? p : m), anel[0]);
};
$("#t-compartilhar").onclick = async () => {
  if (!G.selecionado) return;
  const [x, y] = G.centroTalhao(G.selecionado);
  const txt = `${$("#t-titulo").textContent} – ${$("#t-sub").textContent}\nhttps://www.google.com/maps?q=${y.toFixed(6)},${x.toFixed(6)}`;
  try { if (navigator.share) await navigator.share({ title: "GSI Maps", text: txt }); else { await navigator.clipboard.writeText(txt); G.aviso("Copiado."); } } catch {}
};
$("#t-atributos").onclick = () => { if (G.selecionado) mostrarAtributos(G.selecionado.layer); };

// ================================================================ Atributos: lista do KMZ (lista_kmz.py)
const CAMPOS = [["ORIGEM", ["Origem"]], ["FAZENDA", ["ID fazenda", "Fazenda"]], ["QD_TA", ["Quadra", "Talhão"]], ["ESTAGIO", ["Estágio"]],
  ["ANO_PLANTIO", ["Ano plantio"]], ["VARIEDADE", ["Variedade"]], ["AREA", ["Área fazenda (ha)", "Área quadra (ha)", "Área talhão (ha)"]],
  ["DATA_COLHEITA", ["Data colheita"]], ["DATA_PLANTIO", ["Plantio"]], ["DATA_ULT_CORTE", ["Último corte"]], ["TCH", ["TCH est.", "TCH real"]],
  ["DISTANCIA", ["Distâncias (km)"]], ["FAIXA", ["Faixa"]], ["CONTRATO", ["Contrato"]], ["CONTRATO_REFORMA", ["Contrato reforma"]],
  ["PROPRIETARIO", ["Proprietário"]], ["COD_FUNDO", ["Cód. fundo"]], ["CARACTERISTICA", ["Característica"]], ["AREA_CONTRATO", ["Área contrato (ha)"]],
  ["CUSTO_TON_Alq", ["Custo ton alq."]], ["DATA_VIGENCIA", ["Vigência"]], ["AMBIENTE", ["Ambiente"]], ["PREVISAO_COLHEITA", ["Previsão colheita"]], ["REGIAO", ["Região"]]];
const EXTRAS = ["Município", "Maturação", "Destino colheita", "Tratos culturais"];
const v_ = (d, r) => { const v = d[r]; return v == null || v === "—" ? "" : String(v); };
function valorKmz(campo, d) {
  if (campo === "FAZENDA") return [v_(d, "ID fazenda"), v_(d, "Fazenda")].filter(Boolean).join(" ");
  if (campo === "QD_TA") return v_(d, "Quadra") ? `Quadra: ${v_(d, "Quadra")} \\ Talhão: ${v_(d, "Talhão")}` : "";
  if (campo === "AREA") return [["FA", "Área fazenda (ha)"], ["QD", "Área quadra (ha)"], ["TA", "Área talhão (ha)"]].map(([k, r]) => v_(d, r) && `${k}: ${v_(d, r)}`).filter(Boolean).join(" ");
  if (campo === "TCH") { const e = v_(d, "TCH est."), r = v_(d, "TCH real"); return e || r ? `Est: ${e || "-"} - Real: ${r || "-"}` : ""; }
  if (campo === "DISTANCIA") { const t = v_(d, "Distâncias (km)"), p = [...t.matchAll(/([A-Z]{2}):\s*(\d+)/g)]; return p.length ? p.map((x) => `${x[1]}: ${x[2]}`).join(" / ") : t; }
  if (campo === "REGIAO") return v_(d, "Região").split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
  return v_(d, CAMPOS.find((c) => c[0] === campo)[1][0]);
}
G.linhasKmz = (d, vistos) => {
  const saida = CAMPOS.filter(([, rots]) => rots.some((r) => vistos.has(r))).map(([c]) => [c + ":", valorKmz(c, d)]);
  for (const r of EXTRAS) if (v_(d, r)) saida.push([r.toUpperCase() + ":", v_(d, r)]);
  return saida;
};
let atrLayer = null;
function mostrarAtributos(L) {
  atrLayer = L;
  const d = G.dicionario(L), { titulo, sub } = titulos(L);
  $("#a-titulo").textContent = titulo; $("#a-sub").textContent = (G.selecionado?.cam ? G.nomeCamada(G.selecionado) + " · " : "") + sub;
  const lista = $("#a-lista"); lista.replaceChildren();
  const linhas = G.atr.l[L] ? G.linhasKmz(d, new Set(G.atr.r)) : [["CÓDIGO:", L]];
  linhas.forEach(([r, v], i) => {
    const longa = v.length > 40 || r.length > 24;
    const li = el("div", "linha-kmz" + (longa ? " longa" : "")); li.style.animationDelay = `${i * 10}ms`;
    li.append(el("span", "r", r), el("span", "p"), el("span", "v", v));
    lista.append(li);
  });
  if (!G.atr.l[L]) lista.append(el("p", "suave", "Sem dados no cadastro para este talhão."));
  const viz = vizinhos(L);
  $("#a-ant").hidden = $("#a-prox").hidden = viz.length < 2;
  G.histograma($("#a-hist"), G.seriesDe(d));
  if (G.painelAberto !== "#p-atributos") G.abrirPainel("#p-atributos", true);
  $("#p-atributos").scrollTop = 0;
}
function vizinhos(L) { const pre = L.slice(0, 8), daCamada = G.talhoesDaCamada(G.selecionado?.cam); return Object.keys(G.atr.l).filter((k) => k.startsWith(pre) && daCamada.has(k)).sort(); }
function navegar(passo) {
  const viz = vizinhos(atrLayer); if (viz.length < 2) return;
  const L = viz[(viz.indexOf(atrLayer) + passo + viz.length) % viz.length], f = G.talhoesDaCamada(G.selecionado?.cam).get(L);
  if (f) { G.marcarSelecao(f); G.pararSeguir(); G.mapa.fitBounds([[f.bb[0], f.bb[1]], [f.bb[2], f.bb[3]]], { padding: 60, maxZoom: 16, duration: 500 }); }
  mostrarAtributos(L);
}
$("#a-ant").onclick = () => navegar(-1);
$("#a-prox").onclick = () => navegar(1);
document.addEventListener("gsi-fechou", (e) => { if (e.detail === "#p-atributos" && G.selecionado) G.mostrarTalhao(G.selecionado, false); });

// ---------------------------------------------------------------- histórico (histograma.py)
const numHist = (t) => { const v = parseFloat(String(t).replace(",", ".")); return isNaN(v) ? null : v; };
G.seriesDe = (d) => {
  let anos = (d["Hist. safras"] || "").split(/\s+/).filter(Boolean);
  if (!anos.length) return null;
  const tch = (d["Hist. TCH"] || "").split(/\s+/), atr = (d["Hist. ATR"] || "").split(/\s+/);
  let t = anos.map((_, i) => (i < tch.length ? numHist(tch[i]) : null)), a = anos.map((_, i) => (i < atr.length ? numHist(atr[i]) : null));
  let h = t.map((x, i) => (x && a[i] ? Math.round(x * a[i] / 10) / 100 : null));
  if (!t.concat(a).some((v) => v)) return null;
  const real = numHist(d["TCH real"] || ""); let atual = null;
  if (real && real > 0) {   // safra atual: TCH real do cadastro; o TAH usa o ATR da última safra que tem ATR
    const atl = [...a].reverse().find((x) => x); const ult = parseInt(anos[anos.length - 1], 10);
    anos = anos.concat(isNaN(ult) ? "atual" : String(ult + 1)); t = t.concat(real); a = a.concat(null);
    h = h.concat(atl ? Math.round(real * atl / 10) / 100 : null); atual = anos.length - 1;
  }
  return { anos, tch: t, atr: a, tah: h, atual };
};
const MET = [["tch", "TCH", 0, "t/ha", "#5cc84a"], ["atr", "ATR", 0, "kg/t", "#f5a623"], ["tah", "TAH", 1, "t ATR/ha", null]];
const NS = "http://www.w3.org/2000/svg";
G.histograma = (caixa, s) => {
  caixa.replaceChildren();
  if (!s) return;
  const cab = el("div", "hist-cab"); cab.append(el("p", null, "HISTÓRICO"));
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "hist-barras");
  const nota = el("p", "hist-nota");
  let de = [], anim = 0;
  const botoes = MET.map(([k, nome]) => { const b = el("button", null, nome); b.onclick = () => metrica(k); cab.append(b); return b; });
  caixa.append(cab, svg, nota);
  function metrica(k) {
    const [, , casas, un, cor0] = MET.find((m) => m[0] === k);
    botoes.forEach((b, i) => b.classList.toggle("sel", MET[i][0] === k));
    const vals = s[k], n = s.anos.length, W = caixa.clientWidth || 340, H = 130, topo = 18, base = H - 18;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const maior = Math.max(...vals.filter((v) => v), 1), rel = vals.map((v) => (v ? v / maior : 0));
    if (de.length !== n) de = rel.map(() => 0);
    const cor = cor0 || getComputedStyle(document.documentElement).getPropertyValue("--dest").trim();
    const larg = W / n, bw = Math.min(larg * 0.36, 13), ultimo = vals.reduce((m, v, i) => (v ? i : m), -1);
    svg.replaceChildren();
    const barras = [], numeros = [];
    s.anos.forEach((ano, i) => {
      const x0 = i * larg, t = document.createElementNS(NS, "text"); t.setAttribute("class", "ano"); t.setAttribute("x", x0 + larg / 2); t.setAttribute("y", H - 4); t.textContent = ano; svg.append(t);
      if (!vals[i]) { const l = document.createElementNS(NS, "line"); l.setAttribute("x1", x0 + larg * 0.35); l.setAttribute("x2", x0 + larg * 0.65); l.setAttribute("y1", base - 1); l.setAttribute("y2", base - 1);
        l.setAttribute("stroke", "currentColor"); l.setAttribute("opacity", ".4"); svg.append(l); barras.push(null); numeros.push(null); return; }
      const r = document.createElementNS(NS, "rect"); r.setAttribute("x", x0 + (larg - bw) / 2); r.setAttribute("width", bw); r.setAttribute("rx", bw / 2.4);
      r.setAttribute("fill", cor); r.setAttribute("opacity", i === ultimo ? 1 : 0.55); svg.append(r); barras.push(r);
      const tx = document.createElementNS(NS, "text"); tx.setAttribute("x", x0 + larg / 2); tx.textContent = vals[i].toFixed(casas).replace(".", ","); svg.append(tx); numeros.push(tx);
    });
    nota.textContent = s.atual != null && vals[s.atual] ? `Safra ${s.anos[s.atual]}: TCH real do cadastro${k === "tah" ? " × ATR da última safra" : ""}.` : "";
    // as barras crescem em cascata (1ª vez) ou se transformam ao trocar TCH/ATR/TAH, como no Earth
    const ini = de.slice(), t0 = performance.now(), dur = 1100, id = ++anim;
    const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
    (function quadro(agora) {
      if (id !== anim) return;
      const tt = (agora - t0) / dur;
      rel.forEach((rv, i) => {
        const p = ease(tt * (1 + 0.07 * n) - 0.07 * i), atual = ini[i] + (rv - ini[i]) * p;
        de[i] = atual;
        if (!barras[i]) return;
        const h = Math.max(2, (base - topo - 4) * atual);
        barras[i].setAttribute("y", base - h); barras[i].setAttribute("height", h);
        numeros[i].setAttribute("y", base - h - 4); numeros[i].setAttribute("opacity", Math.min(1, Math.max(0, (p - 0.45) / 0.55)));
      });
      if (tt < 1.6) requestAnimationFrame(quadro);
    })(t0);
  }
  metrica("tch");
};

// ================================================================ usuário
G.montarUsuario = () => {
  const vis = !G.sessao.chave, ini = G.sessao.login.replace(/[^a-z]/gi, "").slice(0, 1);
  for (const a of [$("#b-usuario"), $("#u-avatar")]) { a.textContent = vis ? "" : ini; a.classList.toggle("visitante", vis); }
  if (vis) $("#b-usuario").innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.4 0-9 2.2-9 5v3h18v-3c0-2.8-4.6-5-9-5z"/></svg>';
  const nv = vis ? G.nomeVisitante?.() : null;
  $("#u-nome").textContent = vis ? (nv ? `${nv.nome} ${nv.sobrenome}` : "Visitante") : G.sessao.login;
  $("#u-tier").textContent = vis ? "Visitante · só quadras e áreas" : "Acesso: " + G.sessao.nomeTier;
  $("#u-nome-alterar").hidden = !vis;
  $("#u-sair-txt").textContent = vis ? "Entrar com usuário" : "Desconectar";
  $("#u-versao").textContent = "GSI Maps · dados " + (G.versao || "—");
  G.aplicarModo();
};
$("#b-usuario").onclick = () => { G.fecharAba(); G.abrirPainel("#p-usuario"); };
G.$$("#u-modo .segmento").forEach((b) => (b.onclick = () => { pref.modo = b.dataset.modo; G.salvarPref(); G.aplicarModo(); }));
$("#u-sair").onclick = G.sair;
// Fechar app: fecha a janela do app instalado quando o sistema deixa; senão vai para uma tela parada (sem mapa, GPS
// nem internet). Sair da página já tira a pessoa da lista de online do GSI Messenger (pagehide).
$("#u-fechar").onclick = async () => {
  const pend = (G.pendentes?.() || []).length || G.editando?.();
  if (pend && !await G.confirmar("Fechar o app?", "Você tem medições ou desenhos pendentes para salvar.", "Fechar mesmo")) return;
  G.fecharPainel(true);
  try { window.close(); } catch {}
  setTimeout(() => location.replace("fechado.html"), 300);
};
$("#u-nome-alterar").onclick = async () => { if (await G.pedirNomeVisitante(false)) G.montarUsuario(); };
$("#u-atualizar").onclick = async () => {
  G.carregando("Atualizando…");
  try { const r = await navigator.serviceWorker?.getRegistration(); if (r) await r.update(); } catch {}
  location.reload();
};
})();
