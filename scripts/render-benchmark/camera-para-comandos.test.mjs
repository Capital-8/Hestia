// Testes do roteiro de comandos do ConstructCraft (W6).
// Valores de referência LITERAIS: câmera (0, -10, 2) -> (0, 0, 1), FOV 60°, 1280×720.
// Rodar: node --test scripts/render-benchmark/camera-para-comandos.test.mjs

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { carregarShot, gerarComandos, normalizarSol } from './camera-para-comandos.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(AQUI, 'camera-para-comandos.mjs');

const SHOT = {
  id: 'T1-literal',
  caseId: 'TESTE@1/T1-literal',
  camera: { pos: [0, -10, 2], target: [0, 0, 1], fovYDeg: 60, near: 0.1, far: 1000 },
  resolution: { width: 1280, height: 720 },
};

const COMANDOS = {
  shot: SHOT,
  objPath: '/saida/cena.obj',
  pngPath: '/saida/T1-literal.png',
  exrPath: '/saida/T1-literal.exr',
  projetoPath: '/saida/T1-literal.ccad',
};

function pastaTemporaria(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-bench-cam-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function escreverShots(dir, shots = [SHOT]) {
  const arquivo = path.join(dir, 'shots.json');
  writeFileSync(
    arquivo,
    JSON.stringify(
      {
        defaults: { fovYDeg: 60, near: 0.1, far: 1000, resolution: { width: 1920, height: 1080 } },
        scenes: [{ scene: 'TESTE', sceneVersion: 1, file: 'cena.json', shots }],
      },
      null,
      2,
    ),
  );
  return arquivo;
}

function linhasDeComando(texto) {
  return texto
    .split('\n')
    .filter((l) => l.trim().length > 0 && !l.startsWith('//'))
    .map((l) => JSON.parse(l));
}

// ---------------------------------------------------------------------------
// 1. Conteúdo do roteiro
// ---------------------------------------------------------------------------

test('o roteiro contém a câmera, o FOV, a resolução e os caminhos de saída', () => {
  const { texto, vista } = gerarComandos(COMANDOS);
  assert.match(texto, /posição \(0, -10, 2\) m/);
  assert.match(texto, /alvo \(0, 0, 1\) m/);
  assert.match(texto, /FOV vertical 60°/);
  assert.match(texto, /1280×720/);
  assert.match(texto, /\/saida\/T1-literal\.png/);
  assert.match(texto, /\/saida\/T1-literal\.exr/);
  assert.deepEqual(vista.camera.position, [0, -10, 2]);
  assert.deepEqual(vista.camera.target, [0, 0, 1]);
  assert.deepEqual(vista.resolucao, { width: 1280, height: 720 });
  assert.equal(vista.camera.fovYDeg, 60);
});

test('importa o OBJ em metros, Z para cima e com merge (preserva coordenadas)', () => {
  const { texto } = gerarComandos(COMANDOS);
  const importar = linhasDeComando(texto).find((c) => c.command === 'obj_import');
  assert.ok(importar, 'faltou obj_import');
  assert.deepEqual(importar.args, {
    path: '/saida/cena.obj',
    merge: true,
    units: 'm',
    z_up: true,
    position: [0, 0],
    rotation: 0,
  });
});

test('os dois view_render apontam para o PNG e o EXR com a mesma vista', () => {
  const { texto } = gerarComandos(COMANDOS);
  const renders = linhasDeComando(texto).filter((c) => c.command === 'view_render');
  assert.equal(renders.length, 2);
  assert.deepEqual(
    renders.map((r) => r.args.path),
    ['/saida/T1-literal.png', '/saida/T1-literal.exr'],
  );
  assert.equal(renders[0].args.view, 'bench-T1-literal');
  assert.deepEqual(renders[0].args.settings, { width: 1280, height: 720, fov_deg: 60 });
});

test('o sol do benchmark entra no view_set com os campos que o ConstructCraft entende', () => {
  const { texto, vista } = gerarComandos({ ...COMANDOS, sol: normalizarSol({ date: '2026-03-21', hour: 15, lat: -23.55, lon: -46.63, tz: -3, trueNorthDeg: 0 }) });
  const viewSet = linhasDeComando(texto).find((c) => c.command === 'view_set');
  assert.ok(viewSet);
  assert.deepEqual(viewSet.args.sun, {
    date: '2026-03-21',
    time: '15:00',
    latitude: -23.55,
    longitude: -46.63,
    utc_offset: -3,
  });
  assert.equal(vista.configuracoesDoRender.tone_map, 'Filmic');
  assert.equal(vista.configuracoesDoRender.exposure, 0);
});

test('as diferenças inevitáveis aparecem em comentário no topo do arquivo', () => {
  const { texto } = gerarComandos(COMANDOS);
  const cabecalho = texto.split('\n').filter((l) => l.startsWith('//')).join('\n');
  assert.match(cabecalho, /Diferenças inevitáveis/);
  assert.match(cabecalho, /Céu:/);
  assert.match(cabecalho, /Tonemap\/exposição:/);
  assert.match(cabecalho, /Unidades\/eixos:/);
  assert.ok(texto.startsWith('// '), 'o arquivo precisa começar com comentário');
});

test('determinismo: duas gerações dão o mesmo texto e o mesmo vista.json', () => {
  const a = gerarComandos(COMANDOS);
  const b = gerarComandos(COMANDOS);
  assert.equal(a.texto, b.texto);
  assert.deepEqual(a.vista, b.vista);
});

// ---------------------------------------------------------------------------
// 2. shots.json e CLI
// ---------------------------------------------------------------------------

test('carregarShot acha por id e por caseId, com defaults da cena', (t) => {
  const dir = pastaTemporaria(t);
  const arquivo = escreverShots(dir);
  const porId = carregarShot(arquivo, 'T1-literal');
  assert.equal(porId.shot.camera.fovYDeg, 60);
  assert.equal(porId.defaults.resolution.width, 1920);
  assert.equal(porId.cena.nome, 'TESTE');
  assert.equal(carregarShot(arquivo, 'TESTE@1/T1-literal').shot.id, 'T1-literal');
});

test('shot inexistente falha com mensagem clara e exit 1', (t) => {
  const dir = pastaTemporaria(t);
  const arquivo = escreverShots(dir);
  assert.throws(() => carregarShot(arquivo, 'NAO-EXISTE'), /shot "NAO-EXISTE" não existe.*T1-literal/);

  const r = spawnSync(
    process.execPath,
    [CLI, '--shots', arquivo, '--shot', 'NAO-EXISTE', '--obj', path.join(dir, 'cena.obj'), '--out', dir],
    { encoding: 'utf8' },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /shot "NAO-EXISTE" não existe/);
});

test('CLI grava o .comandos.jsonl e o .vista.json', (t) => {
  const dir = pastaTemporaria(t);
  const arquivo = escreverShots(dir);
  const out = path.join(dir, 'roteiros');
  const r = spawnSync(
    process.execPath,
    [
      CLI,
      '--shots',
      arquivo,
      '--shot',
      'T1-literal',
      '--obj',
      path.join(dir, 'cena.obj'),
      '--out',
      out,
      '--png',
      path.join(out, 'custom.png'),
      '--exr',
      path.join(out, 'custom.exr'),
      '--projeto',
      path.join(out, 'custom.ccad'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(r.status, 0, r.stderr);
  const comandosPath = path.join(out, 'T1-literal.comandos.jsonl');
  const cameraPath = path.join(out, 'T1-literal.camera.jsonl');
  const vistaPath = path.join(out, 'T1-literal.vista.json');
  assert.ok(existsSync(comandosPath));
  assert.ok(existsSync(cameraPath));
  assert.ok(existsSync(vistaPath));
  const cameraComando = linhasDeComando(readFileSync(cameraPath, 'utf8'));
  assert.equal(cameraComando.length, 1);
  assert.deepEqual(cameraComando[0].args.params.camera, {
    position: [0, -10, 2],
    target: [0, 0, 1],
    up: [0, 0, 1],
    fov_deg: 60,
  });
  const vista = JSON.parse(readFileSync(vistaPath, 'utf8'));
  assert.equal(vista.t, 'render.benchmark.vista');
  assert.deepEqual(vista.saidas.png, path.join(out, 'custom.png'));
  assert.deepEqual(vista.camera.position, [0, -10, 2]);
  assert.deepEqual(
    linhasDeComando(readFileSync(comandosPath, 'utf8')).map((c) => c.command),
    ['project_new', 'obj_import', 'view_create', 'view_set', 'project_save', 'view_render', 'view_render'],
  );
});

test('normalizarSol aceita hora decimal e recusa valores fora de faixa', () => {
  assert.equal(normalizarSol({ date: '2026-12-01', hour: 8.5 }).time, '08:30');
  assert.throws(() => normalizarSol({ date: '21/03/2026' }), /data inválida/);
  assert.throws(() => normalizarSol({ latitude: 91 }), /latitude inválido/);
  assert.throws(() => normalizarSol({ time: '25:00' }), /hora inválida/);
});
