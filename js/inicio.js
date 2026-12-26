// GSI Maps — abre a sessão (depois do login ou da sessão guardada). O mapa aparece assim que chegam o índice e os
// talhões; atributos, áreas, rótulos e camadas extras chegam em seguida, sem travar a tela.
"use strict";
(() => {
const G = window.G, $ = G.$, pref = G.pref;

G.iniciar = async (s) => {
  G.sessao = s;
  $("#login").hidden = true;
  G.carregando("Carregando talhões…");
  try {
    G.criarMapa();
    const pAtr = G.arquivoTier("atr");                         // começa já, mas não segura o mapa
    const [ind, comp] = await Promise.all([G.arquivoTier("indice"), G.publico("talhoes")]);
    G.indice = ind; G.sessao.nomeTier = ind.nome_tier;
    const geo = G.talhoesDe(comp);
    G.indexar(geo);
    await G.mapaCarregado();
    if (!G.mapa.getSource("talhoes")) G.adicionarTalhoes(geo);
    G.montarUsuario();
    G.montarTemas();
    const t = ind.temas.find((x) => x.id === pref.tema) || ind.temas.find((x) => x.id === "quadra") || ind.temas[0];
    if (t) await G.aplicarTema(t.id);
    $("#ui").hidden = false;
    G.carregando("");
    G.ajustarFlutuantes?.();
    G.desenharLugares?.();
    G.carregarImportados?.();
    G.iniciarGPS(true);
    G.iniciarRede?.(); G.vigiarSessao?.();     // uma sessão por conta                         // GSI Messenger (online, chat, alertas)
    // o resto em segundo plano
    pAtr.then((a) => { G.atr = a; G.rotIdx = Object.fromEntries(a.r.map((r, i) => [r, i])); document.dispatchEvent(new Event("gsi-atr")); })
      .catch((e) => G.aviso("Atributos indisponíveis agora (" + e.message + ")."));
    G.publico("areas").then((a) => { G.areas = a || {}; document.dispatchEvent(new Event("gsi-atr")); }).catch(() => {});
    G.publico("fazendas").then((f) => (G.fazendas = f)).catch(() => {});
    Promise.all([G.publico("rotulos").catch(() => []), ind.regioes ? G.arquivoTier("regioes").catch(() => []) : []])
      .then(([r, reg]) => { G.rotulosFaz = r; G.regioes = reg; G.atualizarRotulos(); });
    for (const c of ["reforma", "quadras_100"])
      if ((ind.camadas || []).includes(c)) G.publico("geo_" + c).then((g) => G.adicionarContorno(c, g)).catch(() => {});
    G.carregarExtras?.(ind);
    if (ind.estradas) G.carregarEstradas?.().then(() => G.sincronizarOpcoesRota?.());
    G.limparCacheAntigo();
    setTimeout(G.atualizarClima, 2500);          // dá tempo do GPS responder: clima na sua posição
  } catch (e) {
    console.error(e);
    return G.mostrarLogin("Não consegui abrir os dados (" + e.message + "). Verifique a internet e tente de novo.");
  }
};

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  const tinha = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").catch(() => {});
  // versão nova publicada: o app abre do cache antigo; quando o novo assume, recarrega uma vez (se não estiver em uso)
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (tinha && !G.navegando && !G.editando?.()) location.reload(); });
}
G.sessaoGuardada().then((ok) => { if (!ok) G.mostrarLogin(); }).catch(() => G.mostrarLogin());
})();
