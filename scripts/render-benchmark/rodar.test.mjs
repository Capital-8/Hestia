// Testes do orquestrador da bancada (W6): sem binário nada externo roda; com um binário
// falso que grava um PNG 2×2, o tempo é medido e o placar sai com SSIM/ΔE/histograma.
// Rodar: node --test scripts/render-benchmark/rodar.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { encodePng } from '../render-compare/png.mjs';
import { CHECKLIST } from './rodar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(AQUI, 'rodar.mjs');

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function pastaTemporaria(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-bench-rodar-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function escreverCena(dir) {
  const cena = {
    contract: 'render-scene/1.2',
    projectId: 'p_teste',
    projectName: 'TESTE',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities: [
      {
        id: 'e_quad',
        kind: 'floor',
        name: 'Quadrado',
        materialIds: ['m_cor'],
        transform: IDENTIDADE,
        visible: true,
        mesh: {
          hash: 'blake3:quad',
          vertexCount: 4,
          indexCount: 6,
          positions: [-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0],
          normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
          uvs: [0, 0, 1, 0, 0, 1, 1, 1],
          indices: [0, 1, 3, 0, 3, 2],
          groups: [{ start: 0, count: 6, materialId: 'm_cor' }],
        },
      },
    ],
    materials: [{ id: 'm_cor', name: 'Vermelho', color: '#ff0000', gloss: 0.5, metalness: 0, opacity: 1 }],
    textures: [],
    camera: {
      projection: 'perspective',
      target: { x: 0, y: 0, z: 1 },
      position: { x: 0, y: -10, z: 2 },
      up: { x: 0, y: 0, z: 1 },
      fovY: Math.PI / 3,
      orthoHeight: 0,
      near: 0.1,
      far: 1000,
    },
    overrides: {},
  };
  const arquivo = path.join(dir, 'cena.json');
  writeFileSync(arquivo, `${JSON.stringify(cena, null, 2)}\n`);
  return arquivo;
}

function escreverShots(dir) {
  const arquivo = path.join(dir, 'shots.json');
  writeFileSync(
    arquivo,
    JSON.stringify(
      {
        defaults: { fovYDeg: 60, near: 0.1, far: 1000, resolution: { width: 1920, height: 1080 } },
        scenes: [
          {
            scene: 'TESTE',
            sceneVersion: 1,
            file: 'cena.json',
            shots: [
              {
                id: 'T1-literal',
                caseId: 'TESTE@1/T1-literal',
                camera: { pos: [0, -10, 2], target: [0, 0, 1], fovYDeg: 60, near: 0.1, far: 1000 },
                resolution: { width: 16, height: 16 },
              },
            ],
          },
        ],
      },
      null,
      2,
    ),
  );
  return arquivo;
}

const PLACAR_ESPERADO = [
  'sombras-suaves',
  'luz-indireta',
  'vidro',
  'textura',
  'ruido-tempo-igual',
  'exposicao-cor',
  'nitidez-bordas',
];

test('o checklist tem os sete itens da ficha, todos vazios', () => {
  assert.deepEqual(
    CHECKLIST.map((c) => c.id),
    PLACAR_ESPERADO,
  );
  assert.deepEqual(
    CHECKLIST.map((c) => c.rotulo),
    ['Sombras suaves', 'Luz indireta / cor que rebate', 'Vidro', 'Textura', 'Ruído em tempo igual', 'Exposição / cor', 'Nitidez de bordas'],
  );
});

test('sem --constructcraft só prepara os arquivos e não mede nada', (t) => {
  const dir = pastaTemporaria(t);
  const cena = escreverCena(dir);
  const shots = escreverShots(dir);
  const out = path.join(dir, 'saida');
  const r = spawnSync(process.execPath, [CLI, '--cena', cena, '--shot', 'T1-literal', '--out', out, '--shots', shots], {
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);

  for (const relativo of [
    'preparado/cena.obj',
    'preparado/cena.mtl',
    'preparado/T1-literal.comandos.jsonl',
    'preparado/T1-literal.camera.jsonl',
    'preparado/T1-literal.vista.json',
    'preparo.json',
    'placar.json',
    'placar.md',
  ]) {
    assert.ok(existsSync(path.join(out, relativo)), `faltou ${relativo}`);
  }

  const placar = JSON.parse(readFileSync(path.join(out, 'placar.json'), 'utf8'));
  assert.equal(placar.t, 'render.benchmark.placar');
  assert.equal(placar.estado, 'preparado');
  assert.equal(placar.tempoDoRenderDelesMs, null);
  assert.equal(placar.ssim, null);
  assert.deepEqual(placar.deltaE, { media: null, p95: null, max: null });
  assert.deepEqual(
    placar.checklist.map((c) => c.id),
    PLACAR_ESPERADO,
  );
  assert.ok(placar.checklist.every((c) => c.nota === null && c.observacao === ''));
  assert.deepEqual(placar.notas, { dupla: null, dono: null, media: null });
  assert.ok(placar.diferencas.length > 0);

  const md = readFileSync(path.join(out, 'placar.md'), 'utf8');
  assert.match(md, /# Placar — TESTE@1\/T1-literal/);
  assert.match(md, /Checklist \(nota 0–5, preencher depois\)/);
  assert.match(md, /\| Sombras suaves \| — \|/);
  assert.match(md, /^- Céu:/m);
});

test('com binário falso mede o tempo e produz o placar comparado', (t) => {
  const dir = pastaTemporaria(t);
  const cena = escreverCena(dir);
  const shots = escreverShots(dir);
  const out = path.join(dir, 'saida');
  mkdirSync(out, { recursive: true });

  // Nossa imagem e a imagem "deles": o mesmo PNG 16×16 sólido, para SSIM = 1 e ΔE = 0.
  const dados = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i++) {
    dados[i * 4] = 200;
    dados[i * 4 + 1] = 100;
    dados[i * 4 + 2] = 50;
    dados[i * 4 + 3] = 255;
  }
  const template = path.join(dir, 'template.png');
  writeFileSync(template, encodePng({ width: 16, height: 16, data: dados }));
  const nossa = path.join(dir, 'nossa.png');
  writeFileSync(nossa, readFileSync(template));

  // Binário falso: lê o JSONL, acha o view_render do PNG e copia o template para o caminho.
  const falso = path.join(dir, 'constructcraft-falso.mjs');
  writeFileSync(
    falso,
    `#!/usr/bin/env node
import { copyFileSync, readFileSync } from 'node:fs';
const [, , comando, arquivo] = process.argv;
if (comando !== 'script' || !arquivo) process.exit(3);
const comandos = readFileSync(arquivo, 'utf8')
  .split('\\n')
  .filter((l) => l.startsWith('{'))
  .map((l) => JSON.parse(l));
const png = comandos.filter((c) => c.command === 'view_render' && c.args.path.endsWith('.png')).at(-1);
if (!png) process.exit(4);
copyFileSync(${JSON.stringify(template)}, png.args.path);
`,
    { mode: 0o755 },
  );
  chmodSync(falso, 0o755);

  const r = spawnSync(
    process.execPath,
    [CLI, '--cena', cena, '--shot', 'T1-literal', '--out', out, '--shots', shots, '--constructcraft', falso, '--nossa', nossa],
    { encoding: 'utf8' },
  );
  assert.equal(r.status, 0, r.stderr);

  const placar = JSON.parse(readFileSync(path.join(out, 'placar.json'), 'utf8'));
  assert.equal(placar.estado, 'comparado');
  assert.equal(placar.constructcraft.pngExiste, true);
  assert.equal(placar.constructcraft.exrExiste, false); // o falso só grava o PNG
  assert.equal(typeof placar.tempoDoRenderDelesMs, 'number');
  assert.ok(placar.tempoDoRenderDelesMs >= 0);
  assert.ok(Math.abs(placar.ssim - 1) <= 1e-9, `SSIM = ${placar.ssim}`);
  assert.ok(Math.abs(placar.deltaE.media) <= 1e-12, `ΔE médio = ${placar.deltaE.media}`);
  assert.ok(Math.abs(placar.deltaE.p95) <= 1e-12, `ΔE P95 = ${placar.deltaE.p95}`);
  assert.ok(Math.abs(placar.histograma.bhattacharyya - 1) <= 1e-12, `Bhattacharyya = ${placar.histograma.bhattacharyya}`);
  assert.deepEqual(placar.histograma.diferencaStops, { p1: 0, p50: 0, p99: 0 });
  assert.ok(existsSync(placar.comparacao.metricsJson));
  assert.ok(existsSync(placar.comparacao.reportHtml));
  assert.equal(placar.imagens.nossa, nossa);
  assert.equal(placar.checklist.length, 7);
  assert.ok(placar.checklist.every((c) => c.nota === null));

  const md = readFileSync(path.join(out, 'placar.md'), 'utf8');
  assert.match(md, /SSIM \(M1\) \| 1\.000000 \|/);
  assert.match(md, /ΔE2000 médio \(M2\) \| 0\.0000 \|/);
});
