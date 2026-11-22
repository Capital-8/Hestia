// Testes da conversão SceneSnapshot -> OBJ + MTL (W6).
// Valores de referência LITERAIS, calculados à mão a partir da ficha e das convenções
// (metros, Z para cima, Kd em sRGB pela EOTF exata). Rodar:
//   node --test scripts/render-benchmark/cena-para-obj.test.mjs

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { corParaKd, escreverObj, gerarObjMtl } from './cena-para-obj.mjs';

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const QUAD_POSICOES = [-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0];
const QUAD_NORMAIS = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
const QUAD_UVS = [0, 0, 1, 0, 0, 1, 1, 1];
const QUAD_INDICES = [0, 1, 3, 0, 3, 2];

function entidade({ id = 'e_quad', cor = 'm_cor', transform = IDENTIDADE, z = 0 } = {}) {
  const posicoes = z === 0 ? QUAD_POSICOES : QUAD_POSICOES.map((v, i) => (i % 3 === 2 ? v + z : v));
  return {
    id,
    kind: 'floor',
    name: id,
    materialIds: [cor],
    transform,
    visible: true,
    mesh: {
      hash: `blake3:${id}`,
      vertexCount: 4,
      indexCount: 6,
      positions: posicoes,
      normals: QUAD_NORMAIS,
      uvs: QUAD_UVS,
      indices: QUAD_INDICES,
      groups: [{ start: 0, count: 6, materialId: cor }],
    },
  };
}

function material(id, cor, extra = {}) {
  return { id, name: id, color: cor, gloss: 0.5, metalness: 0, opacity: 1, ...extra };
}

function cena({ entidades = [entidade()], materiais = [material('m_cor', '#ff0000')], texturas = [] } = {}) {
  return {
    contract: 'render-scene/1.2',
    projectId: 'p_teste',
    projectName: 'TESTE',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities: entidades,
    materials: materiais,
    textures: texturas,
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
}

const linhasCom = (texto, prefixo) => texto.split('\n').filter((l) => l.startsWith(prefixo));

function pastaTemporaria(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-bench-obj-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// ---------------------------------------------------------------------------
// 1. Quadrado 1×1 m em Z=0, vermelho
// ---------------------------------------------------------------------------

test('quadrado 1x1 m vira 4 v, 1 vn (0,0,1), 2 faces e Kd vermelho', () => {
  const { obj, mtl, estatisticas } = gerarObjMtl(cena());
  assert.equal(linhasCom(obj, 'v ').length, 4);
  assert.deepEqual(linhasCom(obj, 'vn '), ['vn 0 0 1']);
  assert.equal(linhasCom(obj, 'f ').length, 2);
  assert.match(obj, /^mtllib cena\.mtl$/m);
  assert.match(mtl, /^newmtl m_cor$/m);
  assert.match(mtl, /^Kd 1\.000 0\.000 0\.000$/m);
  assert.match(mtl, /^Ns 250\.000$/m); // gloss 0,5 -> 1000 x 0,5²
  assert.match(mtl, /^illum 2$/m);
  assert.deepEqual(estatisticas, { entidades: 1, vertices: 4, normais: 1, uvs: 4, faces: 2, grupos: 1, materiais: 1 });
});

test('cada material vira um grupo usemtl (2 materiais -> 2 usemtl)', () => {
  const c = cena({
    entidades: [entidade({ id: 'e_a', cor: 'm_a', z: 0 }), entidade({ id: 'e_b', cor: 'm_b', z: 1 })],
    materiais: [material('m_a', '#ff0000'), material('m_b', '#00ff00')],
  });
  const { obj, mtl, estatisticas } = gerarObjMtl(c);
  assert.equal(linhasCom(obj, 'usemtl ').length, 2);
  assert.equal(linhasCom(mtl, 'newmtl ').length, 2);
  assert.equal(linhasCom(obj, 'o ').length, 2);
  assert.equal(estatisticas.materiais, 2);
});

test('uma malha com dois grupos de material gera dois usemtl', () => {
  const base = entidade({ id: 'e_dois' });
  const posicoes = QUAD_POSICOES.concat(QUAD_POSICOES.map((v, i) => (i % 3 === 2 ? 1 : v)));
  const mesh = {
    ...base.mesh,
    vertexCount: 8,
    indexCount: 12,
    positions: posicoes,
    normals: [...QUAD_NORMAIS, ...QUAD_NORMAIS],
    uvs: [...QUAD_UVS, ...QUAD_UVS],
    indices: [0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6],
    groups: [
      { start: 0, count: 6, materialId: 'm_a' },
      { start: 6, count: 6, materialId: 'm_b' },
    ],
  };
  const c = cena({
    entidades: [{ ...base, mesh }],
    materiais: [material('m_a', '#ff0000'), material('m_b', '#00ff00')],
  });
  const { obj } = gerarObjMtl(c);
  assert.equal(linhasCom(obj, 'usemtl ').length, 2);
  assert.deepEqual(
    linhasCom(obj, 'usemtl '),
    ['usemtl m_a', 'usemtl m_b'],
  );
});

test('textura de cor vira map_Kd com caminho relativo', () => {
  const c = cena({
    materiais: [material('m_cor', '#ff0000', { textures: [{ slot: 'color', textureId: 't_obra' }] })],
    texturas: [{ id: 't_obra', mime: 'image/png', hash: 'blake3:abc', uri: 'textures/caminho.png' }],
  });
  const { mtl } = gerarObjMtl(c, { texturas: { t_obra: 'texturas/caminho.png' } });
  assert.match(mtl, /^map_Kd texturas\/caminho\.png$/m);
});

test('escreverObj copia a textura para <nome>-texturas e grava map_Kd relativo', (t) => {
  const dir = pastaTemporaria(t);
  const origem = path.join(dir, 'textures');
  mkdirSync(origem, { recursive: true });
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  writeFileSync(path.join(origem, 'caminho.png'), bytes);
  const snapshot = cena({
    materiais: [material('m_cor', '#ff0000', { textures: [{ slot: 'color', textureId: 't_obra' }] })],
    texturas: [{ id: 't_obra', mime: 'image/png', hash: 'blake3:abc', uri: 'textures/caminho.png' }],
  });
  const saida = path.join(dir, 'saida');
  const resultado = escreverObj(snapshot, saida, { nome: 'cena', baseDir: dir });
  assert.equal(resultado.avisos.length, 0);
  assert.deepEqual(readFileSync(path.join(saida, 'cena-texturas', 'caminho.png')), bytes);
  assert.match(readFileSync(path.join(saida, 'cena.mtl'), 'utf8'), /^map_Kd cena-texturas\/caminho\.png$/m);
  assert.deepEqual(resultado.texturas.map((x) => x.relativo), ['cena-texturas/caminho.png']);
});

test('determinismo: duas execuções geram os mesmos textos e os mesmos bytes', (t) => {
  const dir = pastaTemporaria(t);
  const snapshot = cena({
    entidades: [entidade({ id: 'e_a', cor: 'm_a', z: 0 }), entidade({ id: 'e_b', cor: 'm_b', z: 1 })],
    materiais: [material('m_a', '#ff0000'), material('m_b', '#00ff00')],
  });
  const a = gerarObjMtl(snapshot);
  const b = gerarObjMtl(snapshot);
  assert.equal(a.obj, b.obj);
  assert.equal(a.mtl, b.mtl);

  const outA = escreverObj(snapshot, path.join(dir, 'a'));
  const outB = escreverObj(snapshot, path.join(dir, 'b'));
  assert.deepEqual(readFileSync(outA.objPath), readFileSync(outB.objPath));
  assert.deepEqual(readFileSync(outA.mtlPath), readFileSync(outB.mtlPath));
});

// ---------------------------------------------------------------------------
// 2. Transformação e cor
// ---------------------------------------------------------------------------

test('translação (2,0,0) soma 2 no x de todos os vértices', () => {
  const transform = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1];
  const { obj } = gerarObjMtl(cena({ entidades: [entidade({ transform })] }));
  assert.deepEqual(linhasCom(obj, 'v ').sort(), ['v 1.5 -0.5 0', 'v 1.5 0.5 0', 'v 2.5 -0.5 0', 'v 2.5 0.5 0']);
});

test('Kd usa a EOTF exata e a convenção sRGB do MTL', () => {
  assert.deepEqual(corParaKd('#ff0000'), [1, 0, 0]);
  // 0,25 linear -> sRGB #898989 (CONTRATO-CENA §2.4); o MTL grava o mesmo 0,537.
  const { mtl } = gerarObjMtl(cena({ materiais: [material('m_cor', '#898989')] }));
  assert.match(mtl, /^Kd 0\.537 0\.537 0\.537$/m);
});

test('entidade invisível ou sem malha não entra no OBJ', () => {
  const invisivel = { ...entidade({ id: 'e_oculta' }), visible: false };
  const semMalha = { ...entidade({ id: 'e_grupo' }), mesh: null };
  const { obj } = gerarObjMtl(cena({ entidades: [invisivel, semMalha] }));
  assert.equal(linhasCom(obj, 'v ').length, 0);
  assert.equal(linhasCom(obj, 'f ').length, 0);
});

test('textura ausente do snapshot não gera map_Kd e avisa', () => {
  const c = cena({
    materiais: [material('m_cor', '#ff0000', { textures: [{ slot: 'color', textureId: 't_falta' }] })],
  });
  const { mtl, avisos } = gerarObjMtl(c);
  assert.doesNotMatch(mtl, /^map_Kd/m);
  assert.ok(avisos.some((a) => a.includes('t_falta')));
});
