// Gera a cena real de vegetação do catálogo do Hestia (R5/R6) para validar o vento
// sobre árvores, palmeiras, arbustos, cerca viva e gramado 3D com texturas botânicas reais.
// Uso: node tests/render/reference/generate-jardim-real.mjs [caminho-saida.json]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { obterEspecieVegetacao } from '../../../packages/render/src/vegetacao/catalogo.ts';
import { gerarMalhaVegetacao } from '../../../packages/render/src/vegetacao/gerador.ts';
import { registrarMateriaisEspecie } from '../../../packages/render/src/vegetacao/exportaEstudio.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultOut = '/home/dennylson/hestia-tools/render-vento-031/R6/cena_jardim_real.json';
const outPath = process.argv[2] ? path.resolve(process.argv[2]) : defaultOut;

function hex64(seed) {
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.repeat(4);
}

const hashTag = (s) => `blake3:${hex64(s)}`;

function matrizInstancia(tx, ty, tz, yaw = 0, sxy = 1, sz = 1) {
  const c = Math.cos(yaw) * sxy;
  const s = Math.sin(yaw) * sxy;
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, sz, 0, tx, ty, tz, 1];
}

function empacotarMalha(geo, hash, mats, sharedOnly = false) {
  if (sharedOnly) {
    return { hash, shared: true };
  }
  return {
    hash,
    shared: true,
    vertexCount: geo.vertexCount,
    indexCount: geo.indexCount,
    topology: 'triangles',
    positions: Array.from(geo.positions),
    normals: Array.from(geo.normals),
    uvs: Array.from(geo.uvs),
    windWeights: Array.from(geo.windWeights),
    indices: Array.from(geo.indices),
    aabb: [...geo.boundsMin, ...geo.boundsMax],
    groups: geo.groups.map((g) => ({
      start: g.start,
      count: g.count,
      materialId: mats[g.slot],
    })),
  };
}

function criarCaixa(id, cx, cy, z0, sx, sy, sz, materialId) {
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const z1 = z0 + sz;
  const faces = [
    { n: [0, 0, 1], p: [[cx - hx, cy - hy, z1], [cx + hx, cy - hy, z1], [cx + hx, cy + hy, z1], [cx - hx, cy + hy, z1]] },
    { n: [0, 0, -1], p: [[cx - hx, cy + hy, z0], [cx + hx, cy + hy, z0], [cx + hx, cy - hy, z0], [cx - hx, cy - hy, z0]] },
    { n: [0, -1, 0], p: [[cx - hx, cy - hy, z0], [cx + hx, cy - hy, z0], [cx + hx, cy - hy, z1], [cx - hx, cy - hy, z1]] },
    { n: [0, 1, 0], p: [[cx + hx, cy + hy, z0], [cx - hx, cy + hy, z0], [cx - hx, cy + hy, z1], [cx + hx, cy + hy, z1]] },
    { n: [-1, 0, 0], p: [[cx - hx, cy + hy, z0], [cx - hx, cy - hy, z0], [cx - hx, cy - hy, z1], [cx - hx, cy + hy, z1]] },
    { n: [1, 0, 0], p: [[cx + hx, cy - hy, z0], [cx + hx, cy + hy, z0], [cx + hx, cy + hy, z1], [cx + hx, cy - hy, z1]] },
  ];
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  for (const f of faces) {
    const base = positions.length / 3;
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 4; i++) {
      positions.push(...f.p[i]);
      normals.push(...f.n);
      uvs.push(...uv[i]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return {
    id,
    kind: 'wall',
    name: id,
    visible: true,
    transform: matrizInstancia(0, 0, 0, 0, 1, 1),
    materialIds: [materialId],
    mesh: {
      hash: hashTag(`arq_${id}`),
      shared: false,
      vertexCount: positions.length / 3,
      indexCount: indices.length,
      topology: 'triangles',
      positions,
      normals,
      uvs,
      indices,
      aabb: [cx - hx, cy - hy, z0, cx + hx, cy + hy, z1],
      groups: [{ start: 0, count: indices.length, materialId }],
    },
  };
}

function criarPlanoGramado(id, halfX, halfY, materialId) {
  return {
    id,
    kind: 'floor',
    name: 'TER-GRAMA',
    visible: true,
    transform: matrizInstancia(0, 0, 0, 0, 1, 1),
    materialIds: [materialId],
    mesh: {
      hash: hashTag(`ter_${id}`),
      shared: false,
      vertexCount: 4,
      indexCount: 6,
      topology: 'triangles',
      positions: [-halfX, -halfY, 0, halfX, -halfY, 0, halfX, halfY, 0, -halfX, halfY, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      uvs: [0, 0, halfX * 0.4, 0, halfX * 0.4, halfY * 0.4, 0, halfY * 0.4],
      indices: [0, 1, 2, 0, 2, 3],
      aabb: [-halfX, -halfY, -0.02, halfX, halfY, 0.02],
      groups: [{ start: 0, count: 6, materialId }],
    },
  };
}

function classeVento(sp, overrideKind) {
  if (overrideKind) return overrideKind;
  if (sp.grupo === 'palmeiras') return 'palm';
  if (sp.grupo === 'arvores') return 'tree';
  return 'shrub';
}

function main() {
  const materials = [
    {
      id: 'mat_grama',
      name: 'Gramado Natural',
      color: '#5c8a3b',
      gloss: 0.16,
      opacity: 1.0,
      metalness: 0.0,
      alphaMode: 'opaque',
      doubleSided: false,
      textures: [],
    },
    {
      id: 'mat_piso_pedra',
      name: 'Pedra Clara',
      color: '#cdc8be',
      gloss: 0.20,
      opacity: 1.0,
      metalness: 0.0,
      alphaMode: 'opaque',
      doubleSided: false,
      textures: [],
    },
    {
      id: 'mat_muro_claro',
      name: 'Reboco Claro',
      color: '#ddd7cc',
      gloss: 0.12,
      opacity: 1.0,
      metalness: 0.0,
      alphaMode: 'opaque',
      doubleSided: false,
      textures: [],
    },
    {
      id: 'mat_madeira_pergola',
      name: 'Madeira Estrutural',
      color: '#6e472c',
      gloss: 0.26,
      opacity: 1.0,
      metalness: 0.0,
      alphaMode: 'opaque',
      doubleSided: false,
      textures: [],
    },
  ];
  const textures = [];
  const texVistas = new Set();
  const matVistas = new Set(materials.map((m) => m.id));

  const entities = [
    criarPlanoGramado('TER-GRAMA', 36, 36, 'mat_grama'),
    // Piso claro e muro arquitetônico simples para evidenciar escala e sombras móveis.
    criarCaixa('PISO-VARANDA', 0.0, 9.5, 0.0, 14.0, 5.2, 0.12, 'mat_piso_pedra'),
    criarCaixa('MURO-FUNDO', 0.0, 12.1, 0.0, 14.0, 0.28, 3.3, 'mat_muro_claro'),
    criarCaixa('BEIRAL-FUNDO', 0.0, 10.6, 3.25, 14.6, 3.3, 0.20, 'mat_muro_claro'),
    criarCaixa('PILAR-E', -6.6, 9.1, 0.12, 0.26, 0.26, 3.15, 'mat_madeira_pergola'),
    criarCaixa('PILAR-D', 6.6, 9.1, 0.12, 0.26, 0.26, 3.15, 'mat_madeira_pergola'),
    criarCaixa('PASSEIO', 0.0, 4.2, 0.0, 3.0, 5.8, 0.06, 'mat_piso_pedra'),
  ];

  // Espécies reais do catálogo (árvores, palmeiras, arbustos e cerca viva)
  const especiesConfig = [
    { id: 'ipe_amarelo', alturaM: 7.4, diametroCopaM: 5.8 },
    { id: 'oiti', alturaM: 7.8, diametroCopaM: 5.9 },
    { id: 'quaresmeira', alturaM: 6.2, diametroCopaM: 4.8 },
    { id: 'palmeira_imperial', alturaM: 11.2, diametroCopaM: 6.6 },
    { id: 'jeriva', alturaM: 8.0, diametroCopaM: 5.0 },
    { id: 'clusia', alturaM: 1.75, diametroCopaM: 1.65 },
    { id: 'ixora', alturaM: 1.15, diametroCopaM: 1.05 },
    { id: 'buxinho', alturaM: 0.92, diametroCopaM: 0.95 },
  ];

  const ativos = new Map();
  for (const cfg of especiesConfig) {
    const sp = obterEspecieVegetacao(cfg.id);
    const mats = registrarMateriaisEspecie(sp, materials, textures, texVistas, matVistas);
    const malha = gerarMalhaVegetacao({
      especieId: sp.id,
      variacao: 0,
      idade: 'adulta',
      alturaM: cfg.alturaM,
      diametroCopaM: cfg.diametroCopaM,
      floracao: 1.0,
    });
    const h0 = hashTag(`real_${sp.id}_lod0`);
    const h1 = hashTag(`real_${sp.id}_lod1`);
    const h2 = hashTag(`real_${sp.id}_lod2`);
    entities.push(
      {
        id: `asset_${sp.id}_lod0`,
        kind: 'vegetation_asset',
        name: `asset:${sp.id}:lod0`,
        visible: false,
        transform: matrizInstancia(0, 0, 0),
        materialIds: [mats.casca, mats.folha],
        mesh: empacotarMalha(malha.lod0, h0, mats, false),
      },
      {
        id: `asset_${sp.id}_lod1`,
        kind: 'vegetation_asset',
        name: `asset:${sp.id}:lod1`,
        visible: false,
        transform: matrizInstancia(0, 0, 0),
        materialIds: [mats.casca, mats.folha],
        mesh: empacotarMalha(malha.lod1, h1, mats, false),
      },
      {
        id: `asset_${sp.id}_lod2`,
        kind: 'vegetation_asset',
        name: `asset:${sp.id}:lod2`,
        visible: false,
        transform: matrizInstancia(0, 0, 0),
        materialIds: [mats.casca, mats.folha],
        mesh: empacotarMalha(malha.lod2, h2, mats, false),
      },
    );
    ativos.set(sp.id, { sp, mats, h0, h1, h2 });
  }

  function sorteioDoId(id) {
    let h = 2166136261;
    for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  let seq = 0;
  function plantar(especieId, x, y, z, yaw, sxy, sz, overrideKind, tint = 'ffffff') {
    const a = ativos.get(especieId);
    if (!a) throw new Error(`Espécie ausente: ${especieId}`);
    const k = classeVento(a.sp, overrideKind);
    const id = `veg_${especieId}_${seq++}`;
    const fase = sorteioDoId(id).toFixed(3);
    const amp = (a.sp.pesoVento * (0.85 + 0.3 * sorteioDoId(`${id}#a`))).toFixed(2);
    const palmFlag = a.sp.grupo === 'palmeiras' ? '|p=1' : '';
    entities.push({
      id,
      kind: 'vegetation',
      name: `veg|t=${tint}|w=${fase}|a=${amp}${palmFlag}|k=${k}|l1=${a.h1}|l2=${a.h2}`,
      visible: true,
      transform: matrizInstancia(x, y, z, yaw, sxy, sz),
      materialIds: [a.mats.casca, a.mats.folha],
      mesh: empacotarMalha(null, a.h0, a.mats, true),
    });
  }

  // Plano principal em frente ao pavilhão claro: ipê-amarelo + palmeira-imperial + arbustos + cerca viva
  plantar('ipe_amarelo', -3.6, 5.0, 0, 0.45, 1.0, 1.0, 'tree', 'ffffff');
  plantar('oiti', 8.8, 7.6, 0, 1.2, 0.96, 1.02, 'tree', 'f4f8ee');
  plantar('quaresmeira', -9.2, 8.8, 0, 2.1, 0.95, 0.95, 'tree', 'ffffff');
  plantar('ipe_amarelo', 12.2, 14.5, 0, 2.7, 0.90, 0.94, 'tree', 'fff7e6');
  plantar('oiti', -11.8, 16.0, 0, 0.8, 1.06, 1.05, 'tree', 'eef3e8');

  // Palmeiras reais (tronco alto + palmito + frondes arqueadas bem visíveis)
  plantar('palmeira_imperial', 4.4, 4.6, 0, 0.3, 1.0, 1.0, 'palm', 'ffffff');
  plantar('palmeira_imperial', 10.6, 11.4, 0, 1.7, 0.92, 0.96, 'palm', 'f7faf2');
  plantar('jeriva', -7.2, 3.8, 0, 0.9, 1.0, 1.0, 'palm', 'ffffff');
  plantar('jeriva', 1.8, 16.2, 0, 2.4, 0.95, 1.02, 'palm', 'f2f7ec');

  // Arbustos em primeiro plano e bordas
  plantar('clusia', -2.4, 2.4, 0, 0.4, 1.0, 1.0, 'shrub', 'ffffff');
  plantar('clusia', -5.4, 3.2, 0, 1.8, 0.94, 0.96, 'shrub', 'f2f6ee');
  plantar('clusia', 2.8, 2.8, 0, 2.5, 1.04, 0.98, 'shrub', 'eef4ea');
  plantar('ixora', -2.0, 1.4, 0, 0.7, 1.0, 1.0, 'shrub', 'ffffff');
  plantar('ixora', 2.2, 1.6, 0, 1.9, 0.95, 1.02, 'shrub', 'fff6f0');
  plantar('ixora', 5.8, 2.6, 0, 2.9, 1.08, 0.96, 'shrub', 'fff2ec');

  // Cerca viva densa (buxinho, classe hedge) flanqueando o acesso
  for (let i = 0; i < 6; i++) {
    plantar('buxinho', -6.8 + i * 0.85, 6.2, 0, i * 0.55, 1.0, 0.96 + (i % 2) * 0.08, 'hedge', 'f5f9f0');
    plantar('buxinho', 2.3 + i * 0.85, 6.2, 0, 1.1 + i * 0.48, 1.0, 0.95 + (i % 2) * 0.09, 'hedge', 'f0f7ea');
  }

  const overrides = {
    mat_grama: {
      params: {
        grassEnabled: true,
        grassHeightM: 0.14,
        grassHeightVariation: 0.38,
        grassDensity: 1.45,
        grassCurvature: 0.48,
        grassDryRatio: 0.14,
      },
    },
    __hestia_wind: {
      params: {
        windEnabled: true,
        windSpeedKmh: 25.0,
        windDirDeg: 18.0,
        windFollowSun: false,
        windGust: 0.35,
        windLoopSec: 0.0,
        windPreviewLive: false,
        windMotionBlur: true,
      },
    },
  };

  const snapshot = {
    contract: 'render-scene/1.3',
    projectId: 'jardim_real_r5',
    projectName: 'Jardim Real Vegetacao R5',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    sceneHash: { algo: 'sha256', value: hex64('jardim_real_r5_v1') },
    entities,
    materials,
    textures,
    lights: [],
    camera: {
      projection: 'perspective',
      position: { x: 0.5, y: -16.8, z: 2.55 },
      target: { x: 0.4, y: 6.0, z: 5.85 },
      up: { x: 0, y: 0, z: 1 },
      fovY: 0.78,
      orthoHeight: 0,
      near: 0.1,
      far: 500,
    },
    terrain: { entityId: 'TER-GRAMA', planeFallback: { color: '#5c8a3b', roughness: 0.92 } },
    visibility: { mode: 'all', hiddenLevels: [], hiddenCategories: [] },
    overrides,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(snapshot));
  console.log(
    `Gerado ${outPath}: ${seq} plantas, ${especiesConfig.length} espécies reais, ${textures.length} texturas, ${(fs.statSync(outPath).size / (1024 * 1024)).toFixed(1)} MB`,
  );
}

main();
