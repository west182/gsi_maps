// GSI Maps — camadas offline de pontos (cidades com rótulo, malhadores, KM das estradas, radares do OpenStreetMap),
// destaque do resultado da pesquisa (contorno preto + pulso branco por 5 s) e modo econômico (bateria).
"use strict";
(() => {
const G = window.G, $ = G.$, el = G.el, pref = G.pref;
const VAZIO = { type: "FeatureCollection", features: [] };
const Z_MALHADOR = 13, Z_RADAR = 11;
G.cidades = []; G.kms = []; G.semCamada = new Set(["malhadores", "km"]);   // sem dado (Visitante): esconde a chave

// ---------------------------------------------------------------- camadas no mapa (chamado por mapa.js ao montar)
function iconeRadar() {   // placa de radar desenhada no canvas: o estilo não tem fontes nem sprite
  const n = 64, c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.strokeStyle = "#dc2626"; g.lineWidth = 7; g.beginPath(); g.arc(32, 32, 27, 0, 7); g.fill(); g.stroke();
  g.fillStyle = "#111"; g.fillRect(17, 25, 22, 15); g.beginPath(); g.moveTo(39, 29); g.lineTo(48, 24); g.lineTo(48, 41); g.lineTo(39, 36); g.fill();
  g.fillStyle = "#fff"; g.beginPath(); g.arc(26, 32.5, 4, 0, 7); g.fill();
  return g.getImageData(0, 0, n, n);
}
G.camadasExtras = (m) => {
  for (const id of ["malhadores", "radares", "destaque"]) m.addSource(id, { type: "geojson", data: VAZIO });
  m.addLayer({ id: "malhadores", type: "circle", source: "malhadores", minzoom: Z_MALHADOR, layout: { visibility: pref.malhadores === false ? "none" : "visible" },
    paint: { "circle-color": "#fff", "circle-stroke-color": "#000", "circle-stroke-width": 1.6, "circle-radius": ["interpolate", ["linear"], ["zoom"], 13, 3.5, 17, 6.5] } });
  m.addImage("radar", iconeRadar(), { pixelRatio: 2 });
  m.addLayer({ id: "radares", type: "symbol", source: "radares", minzoom: Z_RADAR, layout: { visibility: pref.radares === false ? "none" : "visible",
    "icon-image": "radar", "icon-allow-overlap": true, "icon-size": ["interpolate", ["linear"], ["zoom"], 11, 0.5, 16, 0.85] } });
  m.addLayer({ id: "destaque-ponto", type: "circle", source: "destaque", filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-color": "rgba(255,255,255,.25)", "circle-stroke-color": "#000", "circle-stroke-width": 3, "circle-radius": 14 } });
  m.addLayer({ id: "destaque", type: "line", source: "destaque", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": "#000", "line-width": 5 } });
  m.addLayer({ id: "destaque-pulso", type: "line", source: "destaque", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": "#fff", "line-width": 3, "line-opacity": 1 } });
};
const pontos = (id, fs) => G.mapa.getSource(id)?.setData({ type: "FeatureCollection", features: fs });
const ponto = (x, y, p = {}) => ({ type: "Feature", geometry: { type: "Point", coordinates: [x, y] }, properties: p });
G.carregarExtras = (ind) => {
  G.publico("cidades").then((c) => { G.cidades = (c || []).map(([t, x, y]) => ({ t, x, y })); G.atualizarRotulos(); }).catch(() => {});
  G.publico("radares").then((r) => pontos("radares", (r || []).map(([x, y, v]) => ponto(x, y, { v })))).catch(() => {});
  if (ind.malhadores) G.arquivoTier("malhadores").then((p) => { G.semCamada.delete("malhadores"); pontos("malhadores", p.map(([x, y]) => ponto(x, y))); }).catch(() => {});
  if (ind.km) G.arquivoTier("km").then((k) => { G.semCamada.delete("km"); G.kms = k.map(([n, x, y]) => ({ n, x, y })); G.atualizarRotulos(); }).catch(() => {});
};
// toque num malhador ou radar: só o nome (sem colunas, para o arquivo ficar pequeno)
let popup = null;
G.toquePonto = (e) => {
  const p = e.point, cam = ["malhadores", "radares"].filter((l) => G.mapa.getLayer(l) && G.mapa.getLayoutProperty(l, "visibility") !== "none");
  if (!cam.length) return false;
  const f = G.mapa.queryRenderedFeatures([[p.x - 12, p.y - 12], [p.x + 12, p.y + 12]], { layers: cam })[0];
  if (!f) return false;
  popup?.remove();
  const txt = f.layer.id === "malhadores" ? "Malhador" : "Radar" + (f.properties.v ? ` · ${f.properties.v} km/h` : "");
  popup = new maplibregl.Popup({ closeButton: false, offset: 12, className: "pop-ponto" }).setLngLat(f.geometry.coordinates).setText(txt).addTo(G.mapa);
  setTimeout(() => popup?.remove(), 4000);
  return true;
};
G.buscarKm = (q) => {   // "km 105", "KM105", "km: 10" → marcos que começam com o número
  const m = String(q).trim().match(/^km\s*:?\s*(\d+)$/i);
  if (!m) return [];
  return G.kms.filter((k) => String(k.n).startsWith(m[1])).sort((a, b) => String(a.n).length - String(b.n).length || a.n - b.n).slice(0, 20);
};

// ---------------------------------------------------------------- destaque da pesquisa: contorno preto + pulso branco, 5 s
let anim = null, tFim = null;
G.destacar = (geo) => {
  cancelAnimationFrame(anim); clearTimeout(tFim);
  G.dados("destaque", geo);
  if (!geo) return;
  const t0 = performance.now();
  if (!pref.eco) {
    const passo = () => {
      const t = (performance.now() - t0) / 1000, k = (Math.sin(t * 2 * Math.PI / 1.1) + 1) / 2;
      G.mapa.setPaintProperty("destaque-pulso", "line-opacity", 0.2 + 0.8 * k);
      G.mapa.setPaintProperty("destaque-pulso", "line-width", 2 + 5 * k);
      G.mapa.setPaintProperty("destaque-ponto", "circle-radius", 10 + 12 * k);
      if (t < 5) anim = requestAnimationFrame(passo);
    };
    passo();
  }
  tFim = setTimeout(() => { cancelAnimationFrame(anim); G.dados("destaque"); }, 5000);
};
G.destacarFazenda = (f) => {
  const fs = G.feicoes.filter((t) => +String(t.layer).slice(2, 8) === +f.id).map((t) => ({ type: "Feature", geometry: t.geom, properties: {} }));
  if (fs.length) G.destacar({ type: "FeatureCollection", features: fs });
  else { const b = f.bbox; G.destacar({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]] } }); }
};
G.destacarPonto = (c) => G.destacar({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: c } });

// ---------------------------------------------------------------- modo econômico
// Sem satélite e camadas online, mapa em 1x (menos pixels para desenhar), sem animações nem desfoque, GPS em
// precisão baixa (alta só navegando), sem radar de chuva e com menos rótulos de talhão.
G.aplicarEconomia = (avisar) => {
  const on = !!pref.eco;
  if (avisar) {   // ao ligar: fundo e tema escuros (menos brilho); ao desligar: volta como estava
    if (on) { pref.antesEco = { fundo: pref.fundo, modo: pref.modo }; pref.fundo = "escuro"; pref.modo = "escuro"; }
    else if (pref.antesEco) { pref.fundo = pref.antesEco.fundo; pref.modo = pref.antesEco.modo; delete pref.antesEco; }
    G.salvarPref(); G.aplicarModo();
  }
  document.body.classList.toggle("economia", on);
  $("#b-eco")?.classList.toggle("ativo", on);
  const m = G.mapa; if (!m) return;
  m.setPixelRatio?.(on ? 1 : devicePixelRatio || 1);
  m.setLayoutProperty("sat", "visibility", !on && pref.sat ? "visible" : "none");
  m.setLayoutProperty("ref", "visibility", G.refVisivel()); m.setLayoutProperty("transp", "visibility", G.estVisivel()); G.ajustarFundo?.();
  document.dispatchEvent(new CustomEvent("gsi-economia", { detail: on }));
  G.reiniciarGPS?.(); G.atualizarRotulos?.();
  if (avisar) G.aviso(on ? "Modo econômico ligado: tema escuro, sem satélite nem animações, GPS econômico, menos rótulos." : "Modo econômico desligado.", 4000);
};
$("#b-eco").onclick = () => { pref.eco = !pref.eco; G.salvarPref(); G.aplicarEconomia(true); };
})();
