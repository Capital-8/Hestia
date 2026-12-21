// Gerador determinístico da cena procedural de referência para vidro arquitetônico e água (espelho d'água / piscina).
//   node tests/render/reference/generate-vidro-agua.mjs
// Gera scenes/REF-vidro-agua-v1.json — 100% procedural, sem ativos externos nem nomes de terceiros.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blake3Hex } from '../../../packages/model/src/blake3.ts';
import { sceneHashField } from './scene-manifest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.join(HERE, 'scenes', 'REF-vidro-agua-v1.json');

const r6 = (x) => { const v = Math.round(x * 1e6) / 1e6; return Object.is(v, -0) ? 0 : v; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function gridPlane({ origin, u, v, segU = 1, segV = 1 }) {
  const n = normalize(cross(u, v));
  const positions = [], normals = [], uvs = [], indices = [];
  for (let j = 0; j <= segV; j++) {
    for (let i = 0; i <= segU; i++) {
      const a = i / segU, b = j / segV;
      positions.push(
        r6(origin[0] + u[0] * a + v[0] * b),
        r6(origin[1] + u[1] * a + v[1] * b),
        r6(origin[2] + u[2] * a + v[2] * b),
      );
      normals.push(r6(n[0]), r6(n[1]), r6(n[2]));
      uvs.push(r6(a), r6(b));
    }
  }
  const row = segU + 1;
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const A = j * row + i, B = A + 1, D = A + row, C = D + 1;
      indices.push(A, B, C, A, C, D);
    }
  }
  return { positions, normals, uvs, indices };
}

function concat(parts) {
  const out = { positions: [], normals: [], uvs: [], indices: [] };
  for (const p of parts) {
    const base = out.positions.length / 3;
    out.positions.push(...p.positions);
    out.normals.push(...p.normals);
    out.uvs.push(...p.uvs);
    for (const i of p.indices) out.indices.push(i + base);
  }
  return out;
}

function boxMesh(min, max) {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  return concat([
    gridPlane({ origin: [x0, y0, z1], u: [dx, 0, 0], v: [0, dy, 0] }),
    gridPlane({ origin: [x0, y1, z0], u: [dx, 0, 0], v: [0, -dy, 0] }),
    gridPlane({ origin: [x0, y0, z0], u: [dx, 0, 0], v: [0, 0, dz] }),
    gridPlane({ origin: [x1, y1, z0], u: [-dx, 0, 0], v: [0, 0, dz] }),
    gridPlane({ origin: [x1, y0, z0], u: [0, dy, 0], v: [0, 0, dz] }),
    gridPlane({ origin: [x0, y1, z0], u: [0, -dy, 0], v: [0, 0, dz] }),
  ]);
}

function aabbOf(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let c = 0; c < 3; c++) {
      if (positions[i + c] < min[c]) min[c] = positions[i + c];
      if (positions[i + c] > max[c]) max[c] = positions[i + c];
    }
  }
  return [...min, ...max];
}

function hsm1Hash(geo) {
  const vc = geo.positions.length / 3;
  const ic = geo.indices.length;
  const buf = new ArrayBuffer(12 + vc * 32 + ic * 4);
  const dv = new DataView(buf);
  dv.setUint8(0, 0x48); dv.setUint8(1, 0x53); dv.setUint8(2, 0x4d); dv.setUint8(3, 0x31);
  dv.setUint32(4, vc, true);
  dv.setUint32(8, ic, true);
  let off = 12;
  for (let i = 0; i < geo.positions.length; i++) { dv.setFloat32(off, geo.positions[i], true); off += 4; }
  for (let i = 0; i < geo.normals.length; i++) { dv.setFloat32(off, geo.normals[i], true); off += 4; }
  for (let i = 0; i < geo.uvs.length; i++) { dv.setFloat32(off, geo.uvs[i], true); off += 4; }
  for (let i = 0; i < geo.indices.length; i++) { dv.setUint32(off, geo.indices[i], true); off += 4; }
  return `blake3:${blake3Hex(new Uint8Array(buf))}`;
}

function makeEntity(id, kind, geo, materialId) {
  const hash = hsm1Hash(geo);
  return {
    id,
    kind,
    levelId: 'lv_terreo',
    transform: I,
    visible: true,
    materialIds: [materialId],
    mesh: {
      hash,
      vertexCount: geo.positions.length / 3,
      indexCount: geo.indices.length,
      topology: 'triangles',
      positions: geo.positions,
      normals: geo.normals,
      uvs: geo.uvs,
      indices: geo.indices,
      aabb: aabbOf(geo.positions),
      groups: [{ start: 0, count: geo.indices.length, materialId }],
    },
  };
}

const Z_OFF = 1.70;
const boxZ = (min, max) => boxMesh([min[0], min[1], min[2] + Z_OFF], [max[0], max[1], max[2] + Z_OFF]);

const entities = [
  // Deck / entorno ao redor da piscina (com recorte em torno do tanque x=[-4,4], y=[-6,0])
  makeEntity('deck_norte', 'floor', boxZ([-12, 0, -0.15], [12, 10, 0]), 'mat_deck'),
  makeEntity('deck_sul', 'floor', boxZ([-12, -12, -0.15], [12, -6, 0]), 'mat_deck'),
  makeEntity('deck_oeste', 'floor', boxZ([-12, -6, -0.15], [-4, 0, 0]), 'mat_deck'),
  makeEntity('deck_leste', 'floor', boxZ([4, -6, -0.15], [12, 0, 0]), 'mat_deck'),

  // Borda clara da piscina
  makeEntity('borda_n', 'wall', boxZ([-4.3, 0, 0], [4.3, 0.3, 0.04]), 'mat_pedra'),
  makeEntity('borda_s', 'wall', boxZ([-4.3, -6.3, 0], [4.3, -6.0, 0.04]), 'mat_pedra'),
  makeEntity('borda_o', 'wall', boxZ([-4.3, -6, 0], [-4.0, 0, 0.04]), 'mat_pedra'),
  makeEntity('borda_l', 'wall', boxZ([4.0, -6, 0], [4.3, 0, 0.04]), 'mat_pedra'),

  // Tanque da piscina (fundo e paredes internas em revestimento azul-claro + 3 degraus submersos)
  makeEntity('pisc_fundo', 'floor', boxZ([-4, -6, -1.65], [4, 0, -1.5]), 'mat_azulejo'),
  makeEntity('pisc_parede_n', 'wall', boxZ([-4, 0, -1.5], [4, 0.2, 0]), 'mat_azulejo'),
  makeEntity('pisc_parede_s', 'wall', boxZ([-4, -6.2, -1.5], [4, -6.0, 0]), 'mat_azulejo'),
  makeEntity('pisc_parede_o', 'wall', boxZ([-4.2, -6, -1.5], [-4.0, 0, 0]), 'mat_azulejo'),
  makeEntity('pisc_parede_l', 'wall', boxZ([4.0, -6, -1.5], [4.2, 0, 0]), 'mat_azulejo'),
  makeEntity('pisc_degrau_1', 'floor', boxZ([-4, -0.9, -0.45], [-1.0, 0, -0.25]), 'mat_azulejo'),
  makeEntity('pisc_degrau_2', 'floor', boxZ([-4, -1.5, -0.80], [-1.0, -0.9, -0.55]), 'mat_azulejo'),
  makeEntity('pisc_degrau_3', 'floor', boxZ([-4, -2.1, -1.15], [-1.0, -1.5, -0.85]), 'mat_azulejo'),
  makeEntity('pisc_banco', 'floor', boxZ([2.8, -5.5, -0.65], [4.0, -0.5, -0.55]), 'mat_azulejo'),

  // Superfície da água da piscina (espelho com ondulação sutil e absorção Beer-Lambert)
  makeEntity('agua_piscina', 'water', gridPlane({ origin: [-4, -6, -0.06 + Z_OFF], u: [8, 0, 0], v: [0, 6, 0], segU: 24, segV: 18 }), 'mat_agua'),

  // Pavilhão moderno atrás da piscina com interior mobiliado
  makeEntity('pav_piso', 'floor', boxZ([-6, 0.3, 0], [6, 7.5, 0.08]), 'mat_piso_int'),
  makeEntity('pav_teto', 'roof', boxZ([-7, -0.8, 3.2], [7, 8.2, 3.45]), 'mat_concreto'),
  makeEntity('pav_parede_fundo', 'wall', boxZ([-6, 7.3, 0.08], [6, 7.55, 3.2]), 'mat_reboco'),
  makeEntity('pav_parede_o', 'wall', boxZ([-6.25, 0.3, 0.08], [-6, 7.55, 3.2]), 'mat_reboco'),
  makeEntity('pav_parede_l', 'wall', boxZ([6, 0.3, 0.08], [6.25, 7.55, 3.2]), 'mat_reboco'),

  // Esquadria escura e 3 grandes panos de vidro / porta de vidro (borda lateral visível)
  makeEntity('esq_topo', 'window', boxZ([-6, 0.45, 3.10], [6, 0.57, 3.20]), 'mat_aluminio'),
  makeEntity('esq_base', 'window', boxZ([-6, 0.45, 0.08], [6, 0.57, 0.16]), 'mat_aluminio'),
  makeEntity('esq_m1', 'window', boxZ([-6.0, 0.45, 0.16], [-5.90, 0.57, 3.10]), 'mat_aluminio'),
  makeEntity('esq_m2', 'window', boxZ([-2.0, 0.45, 0.16], [-1.92, 0.57, 3.10]), 'mat_aluminio'),
  makeEntity('esq_m3', 'window', boxZ([1.92, 0.45, 0.16], [2.0, 0.57, 3.10]), 'mat_aluminio'),
  makeEntity('esq_m4', 'window', boxZ([5.90, 0.45, 0.16], [6.0, 0.57, 3.10]), 'mat_aluminio'),
  makeEntity('vidro_esq', 'window', boxZ([-5.90, 0.495, 0.16], [-2.0, 0.525, 3.10]), 'mat_vidro'),
  makeEntity('vidro_centro_porta', 'window', boxZ([-1.92, 0.495, 0.16], [1.92, 0.525, 3.10]), 'mat_vidro'),
  makeEntity('vidro_dir', 'window', boxZ([2.0, 0.495, 0.16], [5.90, 0.525, 3.10]), 'mat_vidro'),

  // Mobiliário simples no interior para validar transmissão através do vidro
  makeEntity('sofa_base', 'furniture', boxZ([-3.8, 3.6, 0.08], [-0.4, 4.6, 0.52]), 'mat_tecido'),
  makeEntity('sofa_encosto', 'furniture', boxZ([-3.8, 4.35, 0.52], [-0.4, 4.6, 1.02]), 'mat_tecido'),
  makeEntity('mesa_tampo', 'furniture', boxZ([1.4, 3.2, 0.78], [4.2, 4.6, 0.85]), 'mat_madeira'),
  makeEntity('mesa_pe_o', 'furniture', boxZ([1.6, 3.4, 0.08], [1.72, 4.4, 0.78]), 'mat_aluminio'),
  makeEntity('mesa_pe_l', 'furniture', boxZ([3.88, 3.4, 0.08], [4.0, 4.4, 0.78]), 'mat_aluminio'),
  // Plinto de base ao redor do deck até o chão do mundo
  makeEntity('plinto_base', 'wall', boxZ([-12, -12, -Z_OFF], [12, 10, -0.15]), 'mat_concreto'),
];

const materials = [
  { id: 'mat_deck', name: 'Deck madeira', color: '#7a583b', gloss: 0.35, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_pedra', name: 'Borda pedra', color: '#d5d2cb', gloss: 0.25, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_azulejo', name: 'Revestimento piscina', color: '#6cb7c9', gloss: 0.65, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_piso_int', name: 'Piso interno claro', color: '#cfc9be', gloss: 0.62, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_concreto', name: 'Concreto aparente', color: '#b5b2aa', gloss: 0.22, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_reboco', name: 'Reboco interno', color: '#e2ddd4', gloss: 0.12, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_aluminio', name: 'Alumínio escuro', color: '#1e2024', gloss: 0.72, opacity: 1.0, metalness: 0.85, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_tecido', name: 'Tecido sofá', color: '#c8bfb1', gloss: 0.08, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  { id: 'mat_madeira', name: 'Madeira mesa', color: '#8f643e', gloss: 0.45, opacity: 1.0, metalness: 0.0, alphaMode: 'opaque', doubleSided: false, normalScale: 1.0, textures: [] },
  {
    id: 'mat_vidro',
    name: 'Vidro arquitetônico claro',
    color: '#d8ecef',
    gloss: 0.96,
    opacity: 0.28,
    metalness: 0.0,
    alphaMode: 'blend',
    doubleSided: true,
    normalScale: 1.0,
    ior: 1.52,
    textures: [],
  },
  {
    id: 'mat_agua',
    name: 'Água piscina',
    color: '#5faec2',
    gloss: 0.98,
    opacity: 0.22,
    metalness: 0.0,
    alphaMode: 'blend',
    doubleSided: true,
    normalScale: 1.0,
    ior: 1.333,
    optics: {
      absorption: { color: '#7ccad8', distance: 1.5 },
      ripple: { amplitude: 0.008, wavelength: 0.65, phase: 0.4 },
    },
    textures: [],
  },
];

const snapshot = {
  contract: 'render-scene/1.3',
  projectId: 'p_ref_vidro_agua_v1',
  projectName: 'REF-vidro-agua-v1',
  revision: 1,
  units: { length: 'm', angle: 'rad' },
  axes: { up: 'z', east: 'x', north: 'y', handedness: 'right' },
  sceneHash: { algo: 'sha256', value: '0'.repeat(64) },
  entities,
  materials,
  textures: [],
  lights: [],
  camera: {
    projection: 'perspective',
    position: { x: -7.5, y: -9.5, z: 2.35 + Z_OFF },
    target: { x: 0.4, y: 0.8, z: 1.15 + Z_OFF },
    up: { x: 0, y: 0, z: 1 },
    fovY: 0.82,
    orthoHeight: 10,
    near: 0.1,
    far: 300,
  },
  terrain: { entityId: null, meshHash: null, planeFallback: { color: '#7e9162', roughness: 0.95 } },
  visibility: { hiddenEntityIds: [], sectionBox: null },
  overrides: {},
};

snapshot.sceneHash = sceneHashField(snapshot);
const triCount = entities.reduce((acc, e) => acc + e.mesh.indexCount / 3, 0);
const doc = {
  t: 'scene.snapshot',
  seq: 1,
  reference: {
    scene: 'REF-vidro-agua-v1',
    sceneVersion: 1,
    generatedBy: 'tests/render/reference/generate-vidro-agua.mjs',
    triangleCount: triCount,
    entityCount: entities.length,
    meshCount: entities.length,
    notes: [
      'Cena 100% procedural sem texturas nem arquivos externos.',
      'Valida vidro arquitetônico (reflexo, transmissão, bordas) e piscina (degraus submersos, absorção por profundidade, cáustica).',
    ],
  },
  snapshot,
};

mkdirSync(path.dirname(OUT_FILE), { recursive: true });
writeFileSync(OUT_FILE, JSON.stringify(doc, null, 2) + '\n', 'utf8');
console.log(`REF-vidro-agua-v1.json gerado: ${entities.length} entidades, ${triCount} triângulos, hash=${snapshot.sceneHash.value.slice(0, 12)}...`);
