// Testes do relatório da bancada do Blender (W23a): mediana, escrita/leitura e Markdown.
// Valores literais: mediana de [3, 1, 2] = 2; de [1, 2, 3, 4] = 2,5; o Markdown repete os
// números do objeto sem reformatá-los por conta própria.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { escreverRelatorio, lerRelatorio, mediana, relatorioMarkdown } from './relatorio.mjs';

function relatorioDeTeste() {
  return {
    t: 'render.benchmark.blender',
    version: 1,
    estado: 'comparado',
    cena: { arquivo: '/tmp/cena.json', nome: 'REF-praca-v1', projectId: 'p_ref', revisao: 1 },
    shot: { id: 'S1-frontal', caseId: 'REF-praca-v1@1/S1-frontal' },
    resolucao: { width: 1920, height: 1080 },
    camera: { posicao: [0, -19.767721, 1.6], alvo: [0, 5, 5], cima: [0, 0, 1], fovYDeg: 60, near: 0.1, far: 1000 },
    sol: {
      timeOfDay: 15,
      date: '2026-03-21',
      timeZone: -3,
      latitude: -23.55,
      longitude: -46.63,
      trueNorthOffset: 0,
      elevacaoGraus: 44.5,
      azimuteProjetoGraus: 292.1,
      rotacaoNishitaGraus: -292.1,
    },
    configuracoes: {
      amostrasCiclos: 64,
      denoise: true,
      eeveeAmostras: 64,
      exposicaoEv: -4,
      repeticoes: 3,
      descartarPrimeira: 1,
      seed: 42,
      amostrasCurva: [8, 16, 32, 64, 128],
      referenciaAmostras: 512,
    },
    blender: { binario: '/opt/blender', versao: '4.5.17', linhaVersao: 'Blender 4.5.17', threads: 0, tempoLimiteMs: 0 },
    motores: {
      cycles: {
        amostras: 64,
        denoise: true,
        erro: null,
        aquecimentoMs: 100,
        temposMs: [210, 220, 230],
        medianaMs: 220,
        tempoRenderMedianoMs: 200,
        imagem: '/tmp/blender/S1-cycles.png',
      },
      eevee: {
        amostras: 64,
        denoise: true,
        erro: null,
        aquecimentoMs: 40,
        temposMs: [50, 60, 70],
        medianaMs: 60,
        tempoRenderMedianoMs: 45,
        imagem: '/tmp/blender/S1-eevee.png',
      },
    },
    comparacao: {
      fatorExposicao: 0.7321,
      metodo: 'mínimos quadrados sobre a luminância BT.709 linear, pixels não recortados',
      pixelsUsados: 1_000_000,
      pixelsTotais: 2_073_600,
      ssim: 0.912345,
      deltaE: { media: 4.5, p95: 9.1, max: 30.2 },
      histograma: { bhattacharyya: 0.8, diferencaStops: { p1: -0.1, p50: 0.2, p99: 0.3 } },
    },
    curva: {
      referenciaAmostras: 512,
      referenciaTempoMs: 3000,
      pontos: [
        { amostras: 8, tempoMs: 1000, deltaE: { media: 8.5, p95: 15, max: 40 }, ssim: 0.8 },
        { amostras: 16, tempoMs: 1500, deltaE: { media: 6.5, p95: 12, max: 35 }, ssim: 0.85 },
      ],
    },
    limitacoes: ['Céu: Nishita × céu físico do Hestia.'],
    avisos: ['sem --nossa: SSIM/ΔE/histograma ficaram vazios'],
  };
}

test('mediana: literais e casos de borda', () => {
  assert.equal(mediana([3, 1, 2]), 2);
  assert.equal(mediana([1, 2, 3, 4]), 2.5);
  assert.equal(mediana([42]), 42);
  assert.equal(Number.isNaN(mediana([])), true);
  assert.equal(mediana([10, Number.NaN, 20, Infinity]), 15);
});

test('Markdown traz os tempos, a exposição, as métricas e a curva', () => {
  const md = relatorioMarkdown(relatorioDeTeste());
  assert.match(md, /^# Bancada Blender — REF-praca-v1 · S1-frontal$/m);
  assert.match(md, /^\| Cycles CPU \| 64 \| 100 ms \| 210 · 220 · 230 \| 220 ms \| 200 ms \|$/m);
  assert.match(md, /^\| EEVEE \| 64 \| 40 ms \| 50 · 60 · 70 \| 60 ms \| 45 ms \|$/m);
  assert.match(md, /Fator global de exposição aplicado ao Cycles:\*\* 0\.732100/);
  assert.match(md, /^\| SSIM \(Y BT\.709\) \| 0\.912345 \|$/m);
  assert.match(md, /^\| ΔE00 médio \| 4\.5000 \|$/m);
  assert.match(md, /^\| 8 \| 1000 ms \| 8\.5000 \| 15\.0000 \| 40\.0000 \| 0\.800000 \|$/m);
  assert.match(md, /^- Céu: Nishita × céu físico do Hestia\.$/m);
});

test('escreverRelatorio grava JSON e MD, lerRelatorio devolve o mesmo objeto', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-bench-relatorio-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const relatorio = relatorioDeTeste();
  const caminhos = escreverRelatorio(relatorio, dir);
  assert.deepEqual(lerRelatorio(caminhos.jsonPath), relatorio);
  assert.equal(readFileSync(caminhos.mdPath, 'utf8'), relatorioMarkdown(relatorio));
  const segunda = escreverRelatorio(relatorio, dir);
  assert.equal(readFileSync(segunda.mdPath, 'utf8'), readFileSync(caminhos.mdPath, 'utf8'));
});

test('lerRelatorio recusa tipo, versão ou campos obrigatórios errados', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-bench-relatorio-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const caminhos = escreverRelatorio(relatorioDeTeste(), dir);
  const json = JSON.parse(readFileSync(caminhos.jsonPath, 'utf8'));

  const variantes = [
    [{ ...json, t: 'outro' }, /t="outro"/],
    [{ ...json, version: 2 }, /version=2/],
    [{ ...json, estado: undefined }, /estado ausente/],
    [{ ...json, resolucao: null }, /resolução ausente/],
    [{ ...json, sol: null }, /sol ausente/],
    [{ ...json, motores: null }, /motores ausentes/],
    [{ ...json, limitacoes: null }, /limitacoes\/avisos/],
  ];
  for (const [variante, esperado] of variantes) {
    const caminho = path.join(dir, 'variante.json');
    writeFileSync(caminho, JSON.stringify(variante));
    assert.throws(() => lerRelatorio(caminho), esperado);
  }
});

test('relatório sem comparação nem curva continua legível', () => {
  const relatorio = relatorioDeTeste();
  relatorio.comparacao = null;
  relatorio.curva = null;
  relatorio.avisos = [];
  const md = relatorioMarkdown(relatorio);
  assert.match(md, /Não comparada \(sem render do Cycles ou sem `--nossa`\)\./);
  assert.match(md, /Não medida \(sem execução do Cycles\)\./);
  assert.match(md, /^Nenhum\.$/m);
});
