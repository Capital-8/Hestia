// Gera cena de passeio real e caminhos de keyframes (Clipe 1: dia/noite/amanhecer; Clipe 2: 12 meses)
// para validação visual e temporal da Rodada 7 (C2-C5).
// Uso: node tests/render/reference/generate-passeio-r7.mjs [pasta-saida]

import fs from 'node:fs';
import path from 'node:path';
import { obterEspecieVegetacao } from '../../../packages/render/src/vegetacao/catalogo.ts';
import { gerarMalhaVegetacao } from '../../../packages/render/src/vegetacao/gerador.ts';
import { registrarMateriaisEspecie } from '../../../packages/render/src/vegetacao/exportaEstudio.ts';

const outDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : '/home/dennylson/hestia-tools/render-rodada7-031/C';

function hex64(seed) {
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < seed.length; i += 1) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.repeat(4);
}

const hashTag = (s) => `blake3:${hex64(s)}`;

function sorteioDoId(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function matrizInstancia(tx, ty, tz, yaw = 0, sxy = 1, sz = 1) {
  const c = Math.cos(yaw) * sxy;
  const s = Math.sin(yaw) * sxy;
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, sz, 0, tx, ty, tz, 1];
}

function empacotarMalha(geo, hash, mats, sharedOnly = false) {
  if (sharedOnly) return { hash, shared: true };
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
    for (let i = 0; i < 4; i += 1) {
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
    { id: 'mat_grama', name: 'Gramado Natural', color: '#3f6528', gloss: 0.16, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, textures: [] },
    { id: 'mat_piso_pedra', name: 'Pedra Clara', color: '#cdc8be', gloss: 0.20, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, textures: [] },
    { id: 'mat_muro_claro', name: 'Reboco Claro', color: '#ddd7cc', gloss: 0.12, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, textures: [] },
    { id: 'mat_madeira', name: 'Madeira Estrutural', color: '#7a5234', gloss: 0.24, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, textures: [] },
  ];
  const textures = [];
  const texVistas = new Set();
  const matVistas = new Set(materials.map((m) => m.id));

  const entities = [
    criarPlanoGramado('TER-GRAMA', 240, 240, 'mat_grama'),
    // Pavilhão simples ao fundo para evidenciar sombras sazonais e luzes noturnas suaves.
    criarCaixa('PISO-VARANDA', 0.0, 14.5, 0.0, 15.0, 5.4, 0.14, 'mat_piso_pedra'),
    criarCaixa('MURO-FUNDO', 0.0, 17.2, 0.0, 15.0, 0.28, 3.4, 'mat_muro_claro'),
    criarCaixa('BEIRAL-FUNDO', 0.0, 15.6, 3.3, 15.6, 3.5, 0.20, 'mat_muro_claro'),
    criarCaixa('PILAR-E', -6.8, 14.0, 0.14, 0.28, 0.28, 3.16, 'mat_madeira'),
    criarCaixa('PILAR-D', 6.8, 14.0, 0.14, 0.28, 0.28, 3.16, 'mat_madeira'),
    criarCaixa('PASSEIO', 0.0, 5.0, 0.0, 2.6, 13.6, 0.05, 'mat_piso_pedra'),
  ];

  const especiesConfig = [
    { id: 'ipe_amarelo', alturaM: 7.4, diametroCopaM: 5.8 },
    { id: 'ipe_roxo', alturaM: 7.0, diametroCopaM: 5.4 },
    { id: 'oiti', alturaM: 8.0, diametroCopaM: 6.2 },
    { id: 'quaresmeira', alturaM: 6.0, diametroCopaM: 4.8 },
    { id: 'palmeira_imperial', alturaM: 12.2, diametroCopaM: 7.2 },
    { id: 'jeriva', alturaM: 8.4, diametroCopaM: 5.2 },
    { id: 'clusia', alturaM: 1.85, diametroCopaM: 1.75 },
    { id: 'ixora', alturaM: 1.20, diametroCopaM: 1.10 },
    { id: 'buxinho', alturaM: 0.95, diametroCopaM: 0.95 },
    { id: 'costela_de_adao', alturaM: 1.30, diametroCopaM: 1.35 },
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
      floracao: sp.texturaFlor ? 1.0 : 0.0,
    });
    const h0 = hashTag(`pas_${sp.id}_lod0`);
    const h1 = hashTag(`pas_${sp.id}_lod1`);
    const h2 = hashTag(`pas_${sp.id}_lod2`);
    entities.push(
      { id: `asset_${sp.id}_lod0`, kind: 'vegetation_asset', name: `asset:${sp.id}:lod0`, visible: false, transform: matrizInstancia(0, 0, 0), materialIds: [mats.casca, mats.folha], mesh: empacotarMalha(malha.lod0, h0, mats, false) },
      { id: `asset_${sp.id}_lod1`, kind: 'vegetation_asset', name: `asset:${sp.id}:lod1`, visible: false, transform: matrizInstancia(0, 0, 0), materialIds: [mats.casca, mats.folha], mesh: empacotarMalha(malha.lod1, h1, mats, false) },
      { id: `asset_${sp.id}_lod2`, kind: 'vegetation_asset', name: `asset:${sp.id}:lod2`, visible: false, transform: matrizInstancia(0, 0, 0), materialIds: [mats.casca, mats.folha], mesh: empacotarMalha(malha.lod2, h2, mats, false) },
    );
    ativos.set(sp.id, { sp, mats, h0, h1, h2 });
  }

  let seq = 0;
  function plantar(especieId, x, y, z, yaw, sxy, sz, overrideKind, tint = 'ffffff') {
    const a = ativos.get(especieId);
    if (!a) throw new Error(`Espécie ausente: ${especieId}`);
    const id = `veg_${especieId}_${seq++}`;
    const fase = sorteioDoId(id).toFixed(3);
    const amp = (a.sp.pesoVento * (0.85 + 0.3 * sorteioDoId(`${id}#a`))).toFixed(2);
    const palmFlag = a.sp.grupo === 'palmeiras' ? '|p=1' : '';
    const k = classeVento(a.sp, overrideKind);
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

  // Alameda servindo Clipe 1 (passeio dia/noite), Clipe 2 (12 meses) e Clipe 3 (vento parado: grupo < 12 m e grupo 20-40 m).
  // Câmera parada do Clipe 3: pos = (0.0, -14.0, 2.0), lookAt = (0.0, 12.0, 3.4).
  // Grupo próximo (< 12 m): ipê (-3.8,-3.5 -> 11.2m), palmeira (4.4,-3.8 -> 11.1m), clúsias (-3.0,-5.8 -> 8.7m e 3.1,-5.4 -> 9.2m).
  // Grupo distante (20-40 m): ipês (-9.2,18.8 -> 34.1m e 10.2,12.2 -> 28.1m), palmeira (8.8,19.6 -> 34.7m), clúsias (-8.8,10.5 -> 26.0m e 8.4,10.0 -> 25.4m).
  plantar('ipe_amarelo', -3.8, -3.5, 0, 0.35, 1.0, 1.0, 'tree', 'ffffff');
  plantar('palmeira_imperial', 4.4, -3.8, 0, 2.05, 0.96, 0.98, 'palm', 'f7faf2');
  plantar('oiti', 5.8, 1.5, 0, 1.15, 0.98, 1.02, 'tree', 'f4f8ee');
  plantar('palmeira_imperial', -5.4, 4.2, 0, 0.65, 1.0, 1.0, 'palm', 'ffffff');
  plantar('ipe_roxo', -4.8, 9.6, 0, 1.55, 0.95, 0.98, 'tree', 'ffffff');
  plantar('quaresmeira', 4.8, 10.4, 0, 2.65, 1.02, 1.0, 'tree', 'ffffff');
  plantar('jeriva', -10.8, 1.8, 0, 0.45, 1.0, 1.02, 'palm', 'ffffff');
  plantar('jeriva', 10.4, 3.2, 0, 1.85, 0.95, 0.98, 'palm', 'f2f7ec');
  plantar('oiti', -11.4, 12.2, 0, 0.90, 1.05, 1.04, 'tree', 'eef3e8');
  plantar('ipe_amarelo', 10.2, 12.2, 0, 2.25, 0.96, 0.98, 'tree', 'fff7e6');
  plantar('ipe_amarelo', -9.2, 18.8, 0, 1.10, 1.04, 1.06, 'tree', 'ffffff');
  plantar('palmeira_imperial', 8.8, 19.6, 0, 0.30, 1.02, 1.04, 'palm', 'ffffff');
  plantar('oiti', 0.4, 21.8, 0, 2.10, 1.08, 1.05, 'tree', 'f4f8ee');

  // Camada média e baixa (arbustos e forração lateral sem bloquear o corredor do voo)
  plantar('clusia', -3.0, -5.8, 0, 0.4, 1.0, 1.0, 'shrub', 'ffffff');
  plantar('clusia', 3.1, -5.4, 0, 1.8, 0.96, 0.98, 'shrub', 'f2f6ee');
  plantar('clusia', -8.8, 10.5, 0, 0.9, 1.12, 1.12, 'shrub', 'ffffff');
  plantar('clusia', 8.4, 10.0, 0, 2.2, 1.10, 1.10, 'shrub', 'f2f6ee');
  plantar('ixora', -2.6, 1.2, 0, 0.8, 1.0, 1.0, 'shrub', 'ffffff');
  plantar('ixora', 2.7, 1.6, 0, 2.1, 0.98, 1.02, 'shrub', 'fff6f0');
  plantar('costela_de_adao', -3.4, 6.6, 0, 0.5, 1.0, 1.0, 'shrub', 'ffffff');
  plantar('costela_de_adao', 3.4, 7.2, 0, 1.9, 1.05, 1.0, 'shrub', 'f2f6ee');
  plantar('ixora', -2.9, 11.4, 0, 1.1, 1.0, 1.0, 'shrub', 'fff2ec');
  plantar('ixora', 2.9, 11.6, 0, 2.8, 0.96, 1.0, 'shrub', 'ffffff');

  for (let i = 0; i < 6; i += 1) {
    plantar('buxinho', -8.0 + i * 0.90, 12.6, 0, i * 0.48, 1.0, 0.95 + (i % 2) * 0.08, 'hedge', 'f5f9f0');
    plantar('buxinho', 3.4 + i * 0.90, 12.6, 0, 1.0 + i * 0.52, 1.0, 0.95 + (i % 2) * 0.08, 'hedge', 'f0f7ea');
  }

  // Dois spots quentes contidos sob o beiral + dois balizadores baixos no passeio (não lavam a vegetação como de dia).
  const lights = [
    {
      id: 'lum_varanda_e',
      kind: 'spot',
      position: { x: -3.0, y: 15.8, z: 3.10 },
      direction: { x: 0.0, y: 0.45, z: -0.89 },
      color: '#ffd296',
      intensity: 65.0,
      range: 6.5,
      innerConeDeg: 28,
      outerConeDeg: 95,
      castShadow: true,
    },
    {
      id: 'lum_varanda_d',
      kind: 'spot',
      position: { x: 3.0, y: 15.8, z: 3.10 },
      direction: { x: 0.0, y: 0.45, z: -0.89 },
      color: '#ffd296',
      intensity: 65.0,
      range: 6.5,
      innerConeDeg: 28,
      outerConeDeg: 95,
      castShadow: true,
    },
    {
      id: 'balizador_e',
      kind: 'spot',
      position: { x: -1.6, y: 4.5, z: 0.75 },
      direction: { x: 0.0, y: 0.0, z: -1.0 },
      color: '#ffca88',
      intensity: 18.0,
      range: 4.5,
      innerConeDeg: 50,
      outerConeDeg: 110,
      castShadow: false,
    },
    {
      id: 'balizador_d',
      kind: 'spot',
      position: { x: 1.6, y: 4.5, z: 0.75 },
      direction: { x: 0.0, y: 0.0, z: -1.0 },
      color: '#ffca88',
      intensity: 18.0,
      range: 4.5,
      innerConeDeg: 50,
      outerConeDeg: 110,
      castShadow: false,
    },
  ];

  const overrides = {
    mat_grama: {
      params: {
        grassEnabled: true,
        grassHeightM: 0.16,
        grassHeightVariation: 0.42,
        grassDensity: 1.65,
        grassCurvature: 0.50,
        grassDryRatio: 0.18,
      },
    },
    __hestia_wind: {
      params: {
        windEnabled: true,
        windSpeedKmh: 20.0,
        windDirDeg: 22.0,
        windFollowSun: false,
        windGust: 0.32,
        windLoopSec: 0.0,
        windPreviewLive: false,
        windMotionBlur: false,
      },
    },
  };

  const scenePath = path.join(outDir, 'cena_passeio_r7.json');
  const snapshot = {
    contract: 'render-scene/1.3',
    projectId: 'passeio_r7',
    projectName: 'Passeio Vegetacao R7',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    sceneHash: { algo: 'sha256', value: hex64('passeio_r7_v1') },
    entities,
    materials,
    textures,
    lights,
    camera: {
      projection: 'perspective',
      position: { x: 0.0, y: -15.5, z: 1.85 },
      target: { x: 0.0, y: 4.5, z: 3.4 },
      up: { x: 0, y: 0, z: 1 },
      fovY: 0.78,
      orthoHeight: 0,
      near: 0.1,
      far: 500,
    },
    terrain: { entityId: 'TER-GRAMA', planeFallback: { color: '#3f6528', roughness: 0.92 } },
    visibility: { mode: 'all', hiddenLevels: [], hiddenCategories: [] },
    overrides,
  };

  // Percurso do Clipe 1 de 15 s (entre troncos, sob copas, rente ao gramado e com crepúsculos amplos).
  const baseStops = [
    { t: 0.0,  pos: [0.0, -15.5, 1.85], look: [0.0, 4.5, 3.4],  fovY: 0.78 },
    { t: 1.1,  pos: [-1.4, -9.2, 1.10], look: [0.6, 5.5, 2.8],  fovY: 0.78 },
    { t: 2.2,  pos: [1.1, -3.2, 1.95],  look: [-0.4, 8.5, 4.1], fovY: 0.78 },
    { t: 3.3,  pos: [-0.8, 2.2, 2.35],  look: [0.8, 12.8, 4.4], fovY: 0.78 },
    { t: 4.3,  pos: [0.5, 5.2, 1.55],   look: [-0.3, 14.8, 4.0], fovY: 0.78 },
    { t: 7.3,  pos: [1.0, 5.8, 1.65],   look: [-0.2, 14.8, 4.6], fovY: 0.78 },
    { t: 8.6,  pos: [0.2, 4.8, 1.95],   look: [0.0, 14.5, 5.0],  fovY: 0.78 },
    { t: 9.7,  pos: [-0.2, -1.5, 2.35], look: [0.4, 10.0, 5.2],  fovY: 0.78 },
    { t: 10.3, pos: [-1.0, -5.0, 2.85], look: [0.2, 9.0, 5.6],   fovY: 0.78 },
    { t: 11.6, pos: [-0.2, -9.2, 2.90], look: [0.1, 8.0, 5.0],   fovY: 0.78 },
    { t: 14.5, pos: [0.3, -13.2, 2.70], look: [0.0, 6.8, 4.4],   fovY: 0.78 },
    { t: 15.0, pos: [0.0, -15.0, 2.55], look: [0.0, 6.5, 4.2],   fovY: 0.78 },
  ];

  // Clipe 1: Lua Cheia ao Norte (2026-01-03 -> 2026-01-04), crepúsculos amplos e madrugada encerrada em 4.30h.
  const c1Schedule = [
    { date: '2026-01-03', hour: 6.15 },
    { date: '2026-01-03', hour: 10.50 },
    { date: '2026-01-03', hour: 15.00 },
    { date: '2026-01-03', hour: 18.45 },
    { date: '2026-01-03', hour: 18.95 },
    { date: '2026-01-03', hour: 19.35 },
    { date: '2026-01-03', hour: 20.15 },
    { date: '2026-01-04', hour: 0.50 },
    { date: '2026-01-04', hour: 4.30 },
    { date: '2026-01-04', hour: 5.05 },
    { date: '2026-01-04', hour: 5.55 },
    { date: '2026-01-04', hour: 6.15 },
  ];

  const clipe1 = {
    fps: 30,
    durationSeconds: 15.0,
    bitrate: 'maximum',
    format: 'png',
    codec: 'auto',
    qualityMode: 'final',
    samplesPerFrame: 2,
    keyframes: baseStops.map((s, idx) => ({
      timestampSeconds: s.t,
      position: { x: s.pos[0], y: s.pos[1], z: s.pos[2] },
      lookAt: { x: s.look[0], y: s.look[1], z: s.look[2] },
      up: { x: 0, y: 0, z: 1 },
      fovY: s.fovY,
      hour: c1Schedule[idx].hour,
      date: c1Schedule[idx].date,
      easing: 'smooth',
      smoothStartStop: true,
      transition: 'smooth',
      animateHour: true,
    })),
  };

  // Clipe 2: enquadramento elevado mostrando gramado, passeio, sombras das árvores, pilares e muro da varanda ao longo de 12 meses.
  const c2Stops = [
    { t: 0.0, pos: [-7.8, -13.5, 4.5], look: [0.6, 5.5, 2.0], fovY: 0.78 },
    { t: 7.5, pos: [-5.2, -13.0, 4.7], look: [0.6, 5.5, 2.0], fovY: 0.78 },
    { t: 15.0, pos: [-7.8, -13.5, 4.5], look: [0.6, 5.5, 2.0], fovY: 0.78 },
  ];
  const c2Dates = [
    '2026-01-15',
    '2026-06-21',
    '2026-12-15',
  ];

  const clipe2 = {
    fps: 30,
    durationSeconds: 15.0,
    bitrate: 'maximum',
    format: 'png',
    codec: 'auto',
    qualityMode: 'final',
    samplesPerFrame: 2,
    keyframes: c2Stops.map((s, idx) => ({
      timestampSeconds: s.t,
      position: { x: s.pos[0], y: s.pos[1], z: s.pos[2] },
      lookAt: { x: s.look[0], y: s.look[1], z: s.look[2] },
      up: { x: 0, y: 0, z: 1 },
      fovY: s.fovY,
      hour: 10.0,
      date: c2Dates[idx],
      easing: 'smooth',
      smoothStartStop: true,
      transition: 'smooth',
      animateHour: true,
    })),
  };

  // Clipe 3: câmera PARADA por 6 s @ 30 fps (180 quadros), 10h fixas, mesma cena, vento 25 km/h e rajada 0.35.
  const clipe3 = {
    fps: 30,
    durationSeconds: 6.0,
    bitrate: 'maximum',
    format: 'png',
    codec: 'auto',
    qualityMode: 'final',
    samplesPerFrame: 2,
    keyframes: [
      {
        timestampSeconds: 0.0,
        position: { x: 0.0, y: -14.0, z: 2.0 },
        lookAt: { x: 0.0, y: 12.0, z: 3.4 },
        up: { x: 0, y: 0, z: 1 },
        fovY: 0.78,
        hour: 10.0,
        date: '2026-03-21',
        easing: 'linear',
        smoothStartStop: false,
        transition: 'smooth',
        animateHour: false,
      },
      {
        timestampSeconds: 6.0,
        position: { x: 0.0, y: -14.0, z: 2.0 },
        lookAt: { x: 0.0, y: 12.0, z: 3.4 },
        up: { x: 0, y: 0, z: 1 },
        fovY: 0.78,
        hour: 10.0,
        date: '2026-03-21',
        easing: 'linear',
        smoothStartStop: false,
        transition: 'smooth',
        animateHour: false,
      },
    ],
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(scenePath, JSON.stringify(snapshot));
  fs.writeFileSync(path.join(outDir, 'clipe1_dia_noite_path.json'), JSON.stringify(clipe1, null, 2));
  fs.writeFileSync(path.join(outDir, 'clipe2_12meses_path.json'), JSON.stringify(clipe2, null, 2));
  fs.writeFileSync(path.join(outDir, 'clipe3_vento_path.json'), JSON.stringify(clipe3, null, 2));
  console.log(
    `Gerado ${scenePath}: ${seq} plantas, ${especiesConfig.length} espécies reais, ${textures.length} texturas, ${(fs.statSync(scenePath).size / (1024 * 1024)).toFixed(1)} MB`,
  );
  console.log(`Gerados clipe1_dia_noite_path.json, clipe2_12meses_path.json e clipe3_vento_path.json em ${outDir}`);
}

main();
