#!/usr/bin/env node
// W1-B — compara duas imagens PNG (a nossa e a referência) e gera métricas + relatório HTML.
//
// Uso:
//   node scripts/render-compare/cli.mjs <a.png> <b.png> --out <pasta>
//   npm run compare:render -- <a.png> <b.png> --out <pasta>
//
// Saídas em <pasta>: metrics.json, deltaE-heatmap.png e report.html.
// Exit codes: 0 = ok; 1 = erro de leitura/uso; 2 = tamanhos diferentes (BENCHMARK §4.4:
// comparação só vale para o mesmo enquadramento).
//
// Sem dependências externas (só node:fs/node:path/node:zlib) e sem data/hora na saída:
// três execuções do mesmo par geram os mesmos bytes (regra de determinismo).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { decodePng, encodePng } from './png.mjs';
import {
  bhattacharyya,
  deltaEMap,
  deltaEStats,
  estatisticasDoMapa,
  histogramLog2,
  percentileStops,
  ssimY,
} from './metrics.mjs';
import { montarRelatorio, pintarHeatmap } from './report.mjs';

const USO = 'uso: node scripts/render-compare/cli.mjs <a.png> <b.png> --out <pasta>';

function falha(mensagem) {
  console.error(`render-compare: ${mensagem}`);
  console.error(USO);
  process.exit(1);
}

function lerPng(caminho) {
  let bruto;
  try {
    bruto = readFileSync(caminho);
  } catch (err) {
    throw new Error(`não consegui ler "${caminho}": ${err.message}`);
  }
  try {
    return decodePng(bruto);
  } catch (err) {
    throw new Error(`"${caminho}": ${err.message}`);
  }
}

function argumentos(argv) {
  let a = null;
  let b = null;
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(`${USO}\n\n  grava metrics.json, deltaE-heatmap.png e report.html na pasta --out`);
      process.exit(0);
    } else if (arg === '--out') {
      out = argv[++i] ?? null;
      if (out === null) falha('--out precisa de uma pasta');
    } else if (arg.startsWith('--')) {
      falha(`opção desconhecida: ${arg}`);
    } else if (a === null) {
      a = arg;
    } else if (b === null) {
      b = arg;
    } else {
      falha(`argumento inesperado: ${arg}`);
    }
  }
  if (a === null || b === null || out === null) falha('faltam <a.png>, <b.png> ou --out <pasta>');
  return { a, b, out };
}

const { a: arquivoA, b: arquivoB, out } = argumentos(process.argv.slice(2));

let imgA;
let imgB;
try {
  imgA = lerPng(arquivoA);
  imgB = lerPng(arquivoB);
} catch (err) {
  console.error(`render-compare: ${err.message}`);
  process.exit(1);
}

if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
  console.error(
    `render-compare: as imagens têm tamanhos diferentes (${imgA.width}x${imgA.height} × ${imgB.width}x${imgB.height}): a comparação só vale para o mesmo enquadramento`,
  );
  process.exit(2);
}

const { width, height } = imgA;
const mapa = deltaEMap(imgA, imgB);
const deltaE = estatisticasDoMapa(mapa);
const ssim = ssimY(imgA, imgB);
const histA = histogramLog2(imgA);
const histB = histogramLog2(imgB);
const bhatt = bhattacharyya(histA, histB);
// M3: os percentis de cada imagem e a diferença B − A em stops (BENCHMARK §4.1 M3 e §4.3.2).
const pctA = percentileStops(imgA, [1, 50, 99]);
const pctB = percentileStops(imgB, [1, 50, 99]);
const diferencaStops = { p1: pctB[0] - pctA[0], p50: pctB[1] - pctA[1], p99: pctB[2] - pctA[2] };

const metricas = {
  t: 'render.compare.metrics',
  version: 1,
  arquivos: { a: arquivoA, b: arquivoB },
  dimensoes: { width, height },
  ssim,
  deltaE,
  histograma: {
    caixas: histA.length,
    bhattacharyya: bhatt,
    percentis: {
      a: { p1: pctA[0], p50: pctA[1], p99: pctA[2] },
      b: { p1: pctB[0], p50: pctB[1], p99: pctB[2] },
    },
    diferencaStops,
  },
};

try {
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'metrics.json'), `${JSON.stringify(metricas, null, 2)}\n`);
  writeFileSync(path.join(out, 'deltaE-heatmap.png'), encodePng(pintarHeatmap(mapa, width, height)));
  writeFileSync(path.join(out, 'report.html'), montarRelatorio({ a: imgA, b: imgB, metricas, mapa }));
} catch (err) {
  console.error(`render-compare: não consegui gravar em "${out}": ${err.message}`);
  process.exit(1);
}

// Um resumo de uma linha por métrica (M1, M2 e M3).
console.log(`SSIM (M1): ${ssim.toFixed(6)}`);
console.log(`ΔE2000 (M2): média ${deltaE.mean.toFixed(4)} | P95 ${deltaE.p95.toFixed(4)} | máx ${deltaE.max.toFixed(4)}`);
console.log(`Bhattacharyya (M3): ${bhatt.toFixed(6)}`);
console.log(
  `Percentis (M3) em stops, diferença B−A: P1 ${diferencaStops.p1.toFixed(3)} | P50 ${diferencaStops.p50.toFixed(3)} | P99 ${diferencaStops.p99.toFixed(3)}`,
);
console.log(`Saída em ${out}: metrics.json, deltaE-heatmap.png, report.html`);
