// W1-B — relatório HTML autocontido da comparação (BENCHMARK §4.4: a diferença visual é
// obrigatória em todo gate de imagem — lado a lado, heat map ΔE, histogramas sobrepostos,
// 3 piores janelas 64×64 e veredito do revisor).
//
// Tudo embutido: imagens em `data:` URI, gráficos em SVG inline, CSS inline. Nada de
// arquivo externo, nada de data/hora (o mesmo par de imagens gera o mesmo HTML byte a byte).

import { encodePng } from './png.mjs';
import { histogramLog2 } from './metrics.mjs';

// Escala FIXA do heat map (BENCHMARK §4.1 M6): ΔE2000 de 0 a 10.
const ESCALA_HEATMAP = 10;
// Paradas de cor (t, [r, g, b]): preto -> azul -> ciano -> amarelo -> branco.
const PARADAS_HEATMAP = [
  [0, [0, 0, 0]],
  [0.25, [0, 0, 255]],
  [0.5, [0, 255, 255]],
  [0.75, [255, 255, 0]],
  [1, [255, 255, 255]],
];

const JANELA_WORST = 64; // M6: piores janelas 64×64
const PASSO_WORST = 32; // M6: varredura com passo 32
const QUANTAS_WORST = 3; // M6: exatamente 3

function corHeatmap(deltaE) {
  const v = Number.isFinite(deltaE) ? deltaE : ESCALA_HEATMAP; // NaN/∞ pinta no topo, não some
  const t = Math.min(1, Math.max(0, v / ESCALA_HEATMAP));
  const trecho = Math.min(PARADAS_HEATMAP.length - 2, Math.floor(t * (PARADAS_HEATMAP.length - 1)));
  const local = t * (PARADAS_HEATMAP.length - 1) - trecho;
  const [, c0] = PARADAS_HEATMAP[trecho];
  const [, c1] = PARADAS_HEATMAP[trecho + 1];
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * local),
    Math.round(c0[1] + (c1[1] - c0[1]) * local),
    Math.round(c0[2] + (c1[2] - c0[2]) * local),
    255,
  ];
}

// Heat map RGBA do Float32 de ΔE2000 (mesmo mapa do report e do deltaE-heatmap.png).
export function pintarHeatmap(mapa, width, height) {
  if (!mapa || mapa.length !== width * height) {
    throw new Error(`pintarHeatmap: mapa com ${mapa?.length ?? 0} elementos (esperado ${width * height})`);
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < mapa.length; i++) {
    const [r, g, b, a] = corHeatmap(mapa[i]);
    const o = i * 4;
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = a;
  }
  return { width, height, data };
}

// Varredura das piores janelas por ΔE médio, com desempate determinístico em (y, x).
export function pioresJanelas(mapa, width, height, { tamanho = JANELA_WORST, passo = PASSO_WORST, quantas = QUANTAS_WORST } = {}) {
  if (!mapa || mapa.length !== width * height) {
    throw new Error(`pioresJanelas: mapa com ${mapa?.length ?? 0} elementos (esperado ${width * height})`);
  }
  if (width < tamanho || height < tamanho) return [];
  const candidatas = [];
  for (let y = 0; y + tamanho <= height; y += passo) {
    for (let x = 0; x + tamanho <= width; x += passo) {
      let soma = 0;
      for (let j = 0; j < tamanho; j++) {
        const linha = (y + j) * width + x;
        for (let i = 0; i < tamanho; i++) soma += mapa[linha + i];
      }
      candidatas.push({ x, y, media: soma / (tamanho * tamanho) });
    }
  }
  candidatas.sort((p, q) => q.media - p.media || p.y - q.y || p.x - q.x);
  return candidatas.slice(0, quantas);
}

function recortar(img, x, y, larg, alt) {
  const data = new Uint8Array(larg * alt * 4);
  for (let j = 0; j < alt; j++) {
    const origem = ((y + j) * img.width + x) * 4;
    data.set(img.data.subarray(origem, origem + larg * 4), j * larg * 4);
  }
  return { width: larg, height: alt, data };
}

function dataUri(img) {
  return `data:image/png;base64,${encodePng(img).toString('base64')}`;
}

function esc(texto) {
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const num = (v, casas = 4) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(casas) : '—');

// ---------------------------------------------------------------------------
// Histogramas sobrepostos (SVG inline)
// ---------------------------------------------------------------------------

function svgHistogramas(h1, h2) {
  const larg = 640;
  const alt = 260;
  const x0 = 52;
  const x1 = 624;
  const y0 = 16;
  const y1 = 216;
  const n = h1.length;
  const passoX = (x1 - x0) / n;
  let maximo = 0;
  for (let i = 0; i < n; i++) maximo = Math.max(maximo, h1[i], h2[i]);
  if (maximo <= 0) maximo = 1;

  const pontos = (h) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const x = x0 + (i + 0.5) * passoX;
      const y = y1 - (h[i] / maximo) * (y1 - y0);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  // Eixo x: caixas de log2(L) de -12 a 4 (BENCHMARK §4.1 M3).
  const ticks = [];
  for (let log = -12; log <= 4; log += 4) {
    const i = ((log + 12) / 16) * n;
    const x = x0 + i * passoX;
    ticks.push(
      `<line x1="${x.toFixed(1)}" y1="${y1}" x2="${x.toFixed(1)}" y2="${y1 + 5}" class="eixo"/>` +
        `<text x="${x.toFixed(1)}" y="${y1 + 18}" class="rotulo" text-anchor="middle">${log}</text>`,
    );
  }
  const grades = [];
  for (let g = 0; g <= 2; g++) {
    const y = y1 - (g / 2) * (y1 - y0);
    const valor = ((g / 2) * maximo).toFixed(3);
    grades.push(
      `<line x1="${x0}" y1="${y.toFixed(1)}" x2="${x1}" y2="${y.toFixed(1)}" class="grade"/>` +
        `<text x="${x0 - 6}" y="${(y + 4).toFixed(1)}" class="rotulo" text-anchor="end">${valor}</text>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${larg} ${alt}" width="100%" role="img"
  aria-label="Histogramas de luminância log2 sobrepostos">
${grades.join('\n')}
  <line x1="${x0}" y1="${y1}" x2="${x1}" y2="${y1}" class="eixo"/>
  ${ticks.join('\n  ')}
  <polyline class="curva a" points="${pontos(h1)}"/>
  <polyline class="curva b" points="${pontos(h2)}"/>
  <text x="${(x0 + x1) / 2}" y="${alt - 6}" class="rotulo" text-anchor="middle">log2(L) — luminância linear, caixas de -12 a 4 stops</text>
  <g transform="translate(${x1 - 190}, ${y0 + 6})">
    <rect x="0" y="0" width="14" height="10" class="amostra a"/>
    <text x="20" y="9" class="rotulo">A</text>
    <rect x="46" y="0" width="14" height="10" class="amostra b"/>
    <text x="66" y="9" class="rotulo">B</text>
    <text x="96" y="9" class="rotulo">frequência normalizada</text>
  </g>
</svg>`;
}

// ---------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------

function linhaMetrica(rotulo, valor) {
  return `      <tr><th scope="row">${esc(rotulo)}</th><td>${valor}</td></tr>`;
}

export function montarRelatorio({ a, b, metricas = {}, mapa }) {
  if (!a || !a.data || !b || !b.data) throw new Error('montarRelatorio: imagens a e b são obrigatórias');
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(
      `montarRelatorio: as imagens têm tamanhos diferentes (${a.width}x${a.height} × ${b.width}x${b.height})`,
    );
  }
  const { width, height } = a;
  if (!mapa || mapa.length !== width * height) {
    throw new Error(`montarRelatorio: mapa com ${mapa?.length ?? 0} elementos (esperado ${width * height})`);
  }

  const h1 = histogramLog2(a);
  const h2 = histogramLog2(b);
  const piores = pioresJanelas(mapa, width, height);

  const deltaE = metricas.deltaE ?? {};
  const percentis = metricas.histograma?.percentis ?? {};
  const percentisA = percentis.a ?? {};
  const percentisB = percentis.b ?? {};
  const diferencaStops = metricas.histograma?.diferencaStops ?? {};
  const trio = (p) => `${num(p.p1, 3)} / ${num(p.p50, 3)} / ${num(p.p99, 3)}`;
  const arquivos = metricas.arquivos ?? {};

  const janelasHtml = piores
    .map((j, i) => {
      const recorteA = dataUri(recortar(a, j.x, j.y, JANELA_WORST, JANELA_WORST));
      const recorteB = dataUri(recortar(b, j.x, j.y, JANELA_WORST, JANELA_WORST));
      return `      <div class="janela" data-janela="${i + 1}">
        <h4>Janela ${i + 1} — ΔE médio ${num(j.media)} em (${j.x}, ${j.y})</h4>
        <div class="par">
          <figure><img src="${recorteA}" alt="Recorte ${i + 1} da imagem A" width="${JANELA_WORST}" height="${JANELA_WORST}"/><figcaption>A</figcaption></figure>
          <figure><img src="${recorteB}" alt="Recorte ${i + 1} da imagem B" width="${JANELA_WORST}" height="${JANELA_WORST}"/><figcaption>B</figcaption></figure>
        </div>
      </div>`;
    })
    .join('\n');

  const semJanelas = `<p class="aviso">Imagem com menos de ${JANELA_WORST} px em algum lado: nenhuma janela ${JANELA_WORST}×${JANELA_WORST} cabe no enquadramento.</p>`;

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>render-compare — ${width}×${height}</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, sans-serif; margin: 0 auto; padding: 1.5rem; max-width: 1100px; line-height: 1.45; }
  h1 { font-size: 1.35rem; } h2 { font-size: 1.1rem; margin-top: 2rem; border-bottom: 1px solid #8884; padding-bottom: .25rem; }
  h4 { font-size: .95rem; margin: .6rem 0 .3rem; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #8884; padding: .3rem .55rem; text-align: left; font-variant-numeric: tabular-nums; }
  thead th { background: #8881; }
  .par { display: flex; gap: 1rem; flex-wrap: wrap; }
  figure { margin: 0; text-align: center; }
  figcaption { font-size: .8rem; opacity: .8; }
  img.pixel { image-rendering: pixelated; max-width: 100%; height: auto; border: 1px solid #8884; }
  .janela { border: 1px solid #8884; padding: .4rem .6rem; margin: .6rem 0; }
  .eixo { stroke: currentColor; stroke-width: 1; }
  .grade { stroke: currentColor; stroke-width: 1; opacity: .25; stroke-dasharray: 3 3; }
  .rotulo { font-size: 11px; fill: currentColor; }
  .curva { fill: none; stroke-width: 1.8; }
  .curva.a { stroke: #4c9be8; } .curva.b { stroke: #e8743c; }
  .amostra.a { fill: #4c9be8; } .amostra.b { fill: #e8743c; }
  .legenda { display: flex; gap: .5rem; align-items: center; font-size: .85rem; }
  .barra { height: 16px; flex: 1; border: 1px solid #8884; background: linear-gradient(to right, #000000, #0000ff, #00ffff, #ffff00, #ffffff); }
  .veredito { border: 2px dashed #8886; padding: .8rem 1rem; margin-top: 2rem; font-size: 1.05rem; }
  .aviso { opacity: .8; font-size: .9rem; }
</style>
</head>
<body>
<h1>render-compare — ${width}×${height}</h1>
<p>A = <strong>${esc(arquivos.a ?? 'A')}</strong> · B = <strong>${esc(arquivos.b ?? 'B')}</strong></p>

<h2>Números (M1–M3)</h2>
<table>
  <thead><tr><th>Métrica</th><th>Valor</th></tr></thead>
  <tbody>
${linhaMetrica('SSIM (M1, canal Y 11×11 σ=1,5)', num(metricas.ssim, 6))}
${linhaMetrica('ΔE2000 média (M2)', num(deltaE.mean))}
${linhaMetrica('ΔE2000 P95 nearest-rank (M2)', num(deltaE.p95))}
${linhaMetrica('ΔE2000 máximo (M2)', num(deltaE.max))}
${linhaMetrica('Bhattacharyya dos histogramas (M3)', num(metricas.histograma?.bhattacharyya, 6))}
${linhaMetrica('Percentis A: P1 / P50 / P99 em stops (M3)', trio(percentisA))}
${linhaMetrica('Percentis B: P1 / P50 / P99 em stops (M3)', trio(percentisB))}
${linhaMetrica('Diferença B − A: P1 / P50 / P99 em stops (M3)', trio(diferencaStops))}
  </tbody>
</table>

<h2>Lado a lado (M6)</h2>
<div class="par">
  <figure><img class="pixel" src="${dataUri(a)}" alt="Imagem A"/><figcaption>A</figcaption></figure>
  <figure><img class="pixel" src="${dataUri(b)}" alt="Imagem B"/><figcaption>B</figcaption></figure>
</div>

<h2>Mapa de calor ΔE2000 — escala fixa 0–10 (M6)</h2>
<figure>
  <img class="pixel" src="${dataUri(pintarHeatmap(mapa, width, height))}" alt="Mapa de calor de ΔE2000"/>
  <figcaption>ΔE2000 por pixel; acima de 10 a cor satura em branco.</figcaption>
</figure>
<div class="legenda"><span>0</span><div class="barra"></div><span>${ESCALA_HEATMAP}</span></div>

<h2>Histogramas de luminância sobrepostos (M3)</h2>
${svgHistogramas(h1, h2)}

<h2>3 piores janelas ${JANELA_WORST}×${JANELA_WORST} — passo ${PASSO_WORST} (M6)</h2>
${piores.length > 0 ? janelasHtml : semJanelas}

<p class="veredito">Veredito do revisor: ______ (aprovado / reprovado, com motivo)</p>
</body>
</html>
`;
}
