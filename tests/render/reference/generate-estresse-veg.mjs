// Gera cena de estresse de vegetação real do catálogo (R7 B1) com 1.000, 3.000 ou 5.000 instâncias
// e 5, 19 (todo o catálogo) ou 20 espécies/variações reais, preservando fase e amplitude de vento por `id` (C5).
// Uso: node tests/render/reference/generate-estresse-veg.mjs --count 1000|3000|5000 --species 5|19|20 --out <arquivo.json>

import fs from 'node:fs';
import path from 'node:path';
import { obterEspecieVegetacao } from '../../../packages/render/src/vegetacao/catalogo.ts';
import { gerarMalhaVegetacao } from '../../../packages/render/src/vegetacao/gerador.ts';
import { registrarMateriaisEspecie } from '../../../packages/render/src/vegetacao/exportaEstudio.ts';

function parseArgs(argv) {
  let count = 1000;
  let species = 5;
  let out = '/home/dennylson/hestia-tools/render-rodada7-031/B/estresse_1000_5sp.json';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--count' && argv[i + 1]) count = Number(argv[++i]);
    else if (argv[i] === '--species' && argv[i + 1]) species = Number(argv[++i]);
    else if (argv[i] === '--out' && argv[i + 1]) out = path.resolve(argv[++i]);
  }
  return { count, species, out };
}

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

function classeVento(sp) {
  if (sp.grupo === 'palmeiras') return 'palm';
  if (sp.grupo === 'arvores') return 'tree';
  if (sp.id === 'buxinho') return 'hedge';
  return 'shrub';
}

const ESPECIES_5 = [
  { id: 'ipe_amarelo', variacao: 0 },
  { id: 'oiti', variacao: 0 },
  { id: 'palmeira_imperial', variacao: 0 },
  { id: 'clusia', variacao: 0 },
  { id: 'buxinho', variacao: 0 },
];

const ESPECIES_20 = [
  { id: 'ipe_amarelo', variacao: 0 },
  { id: 'ipe_amarelo', variacao: 1 },
  { id: 'ipe_roxo', variacao: 0 },
  { id: 'jabuticabeira', variacao: 0 },
  { id: 'oiti', variacao: 0 },
  { id: 'quaresmeira', variacao: 0 },
  { id: 'palmeira_imperial', variacao: 0 },
  { id: 'jeriva', variacao: 0 },
  { id: 'areca_bambu', variacao: 0 },
  { id: 'tamareira_fenix', variacao: 0 },
  { id: 'buxinho', variacao: 0 },
  { id: 'ixora', variacao: 0 },
  { id: 'clusia', variacao: 0 },
  { id: 'dracena', variacao: 0 },
  { id: 'grama_amendoim', variacao: 0 },
  { id: 'lambari', variacao: 0 },
  { id: 'barba_de_serpente', variacao: 0 },
  { id: 'costela_de_adao', variacao: 0 },
  { id: 'samambaia', variacao: 0 },
  { id: 'espada_de_sao_jorge', variacao: 0 },
];

// Catálogo real: cada espécie uma vez (sem variação repetida).
const ESPECIES_19 = ESPECIES_20.filter((e) => !(e.id === 'ipe_amarelo' && e.variacao === 1));

function main() {
  const { count, species, out } = parseArgs(process.argv.slice(2));
  const lista = species >= 20 ? ESPECIES_20 : species >= 19 ? ESPECIES_19 : ESPECIES_5;
  const halfExtent = Math.max(45, Math.sqrt(count) * 1.9);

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
  ];
  const textures = [];
  const texVistas = new Set();
  const matVistas = new Set(materials.map((m) => m.id));
  const entities = [criarPlanoGramado('TER-GRAMA', halfExtent + 16, halfExtent + 16, 'mat_grama')];

  const ativos = [];
  let lod0TrisTotal = 0;
  for (const cfg of lista) {
    const sp = obterEspecieVegetacao(cfg.id);
    const chave = `${sp.id}_v${cfg.variacao}`;
    const mats = registrarMateriaisEspecie(sp, materials, textures, texVistas, matVistas);
    const malha = gerarMalhaVegetacao({
      especieId: sp.id,
      variacao: cfg.variacao,
      idade: 'adulta',
      alturaM: sp.alturaPadraoM,
      diametroCopaM: sp.diametroCopaPadraoM,
      floracao: sp.texturaFlor ? 1.0 : 0.0,
    });
    const h0 = hashTag(`est_${chave}_lod0`);
    const h1 = hashTag(`est_${chave}_lod1`);
    const h2 = hashTag(`est_${chave}_lod2`);
    lod0TrisTotal += malha.lod0.indexCount / 3;
    entities.push(
      {
        id: `asset_${chave}_lod0`,
        kind: 'vegetation_asset',
        name: `asset:${chave}:lod0`,
        visible: false,
        transform: matrizInstancia(0, 0, 0),
        materialIds: [mats.casca, mats.folha],
        mesh: empacotarMalha(malha.lod0, h0, mats, false),
      },
      {
        id: `asset_${chave}_lod1`,
        kind: 'vegetation_asset',
        name: `asset:${chave}:lod1`,
        visible: false,
        transform: matrizInstancia(0, 0, 0),
        materialIds: [mats.casca, mats.folha],
        mesh: empacotarMalha(malha.lod1, h1, mats, false),
      },
      {
        id: `asset_${chave}_lod2`,
        kind: 'vegetation_asset',
        name: `asset:${chave}:lod2`,
        visible: false,
        transform: matrizInstancia(0, 0, 0),
        materialIds: [mats.casca, mats.folha],
        mesh: empacotarMalha(malha.lod2, h2, mats, false),
      },
    );
    ativos.push({ sp, chave, mats, h0, h1, h2 });
  }

  // Distribuição em espiral áurea determinística com leve jitter para cobertura realista sem sobreposição exata.
  const tints = ['ffffff', 'f4f8ee', 'eef3e8', 'fff7e6', 'f2f7ec'];
  for (let i = 0; i < count; i += 1) {
    const a = ativos[i % ativos.length];
    const id = `veg_${a.chave}_${i}`;
    const frac = (i + 0.5) / count;
    const radius = 5.5 + Math.sqrt(frac) * (halfExtent - 5.5);
    const theta = i * 2.399963229728653 + (sorteioDoId(`${id}#t`) - 0.5) * 0.12;
    const x = Math.cos(theta) * radius;
    const y = Math.sin(theta) * radius;
    const yaw = sorteioDoId(`${id}#y`) * Math.PI * 2;
    const sxy = 0.86 + sorteioDoId(`${id}#s`) * 0.28;
    const sz = 0.88 + sorteioDoId(`${id}#z`) * 0.24;
    const fase = sorteioDoId(id).toFixed(3);
    const amp = (a.sp.pesoVento * (0.85 + 0.3 * sorteioDoId(`${id}#a`))).toFixed(2);
    const palmFlag = a.sp.grupo === 'palmeiras' ? '|p=1' : '';
    const k = classeVento(a.sp);
    const tint = tints[i % tints.length];
    entities.push({
      id,
      kind: 'vegetation',
      name: `veg|t=${tint}|w=${fase}|a=${amp}${palmFlag}|k=${k}|l1=${a.h1}|l2=${a.h2}`,
      visible: true,
      transform: matrizInstancia(x, y, 0, yaw, sxy, sz),
      materialIds: [a.mats.casca, a.mats.folha],
      mesh: empacotarMalha(null, a.h0, a.mats, true),
    });
  }

  const overrides = {
    mat_grama: {
      params: {
        grassEnabled: true,
        grassHeightM: 0.13,
        grassHeightVariation: 0.38,
        grassDensity: 1.0,
        grassCurvature: 0.48,
        grassDryRatio: 0.12,
      },
    },
    __hestia_wind: {
      params: {
        windEnabled: true,
        windSpeedKmh: 25.0,
        windDirDeg: 22.0,
        windFollowSun: false,
        windGust: 0.35,
        windLoopSec: 0.0,
        windPreviewLive: false,
        windMotionBlur: false,
      },
    },
  };

  const snapshot = {
    contract: 'render-scene/1.3',
    projectId: `estresse_${count}_${ativos.length}sp`,
    projectName: `Estresse Vegetacao ${count} (${ativos.length} sp)`,
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    sceneHash: { algo: 'sha256', value: hex64(`estresse_${count}_${ativos.length}_r7`) },
    entities,
    materials,
    textures,
    lights: [],
    camera: {
      projection: 'perspective',
      position: { x: 0.0, y: -22.0, z: 6.5 },
      target: { x: 0.0, y: 12.0, z: 3.8 },
      up: { x: 0, y: 0, z: 1 },
      fovY: 0.78,
      orthoHeight: 0,
      near: 0.15,
      far: 600,
    },
    terrain: { entityId: 'TER-GRAMA', planeFallback: { color: '#5c8a3b', roughness: 0.92 } },
    visibility: { mode: 'all', hiddenLevels: [], hiddenCategories: [] },
    overrides,
  };

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(snapshot));
  console.log(
    `Gerado ${out}: ${count} instâncias, ${ativos.length} espécies/variações, ${textures.length} texturas, LOD0 médio ${(lod0TrisTotal / ativos.length).toFixed(0)} tris, ${(fs.statSync(out).size / (1024 * 1024)).toFixed(1)} MB`,
  );
}

main();
