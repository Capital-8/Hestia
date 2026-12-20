// Gerador determinístico da cena de referência de interior com 120 luminárias mistas.
//   node tests/render/reference/generate-interior-luzes.mjs
// Gera scenes/REF-interior-luzes.json — 100% procedural, sem ativos externos.
// Usa blake3.ts (HSM1) e implementa o manifesto HSC1 v1.3 (com luzes) conforme
// crates/render/render-core/src/hash.rs.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blake3Hex } from '../../../packages/model/src/blake3.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.join(HERE, 'scenes', 'REF-interior-luzes.json');

const r6 = (x) => { const v = Math.round(x * 1e6) / 1e6; return Object.is(v, -0) ? 0 : v; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const translate = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, r6(x), r6(y), r6(z), 1];

// ---------------------------------------------------------------- geometria procedural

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
    gridPlane({ origin: [x0, y0, z1], u: [dx, 0, 0], v: [0, dy, 0] }), // +Z
    gridPlane({ origin: [x0, y1, z0], u: [dx, 0, 0], v: [0, -dy, 0] }), // -Z
    gridPlane({ origin: [x0, y1, z0], u: [0, 0, dz], v: [dx, 0, 0] }), // +Y
    gridPlane({ origin: [x0, y0, z0], u: [dx, 0, 0], v: [0, 0, dz] }), // -Y
    gridPlane({ origin: [x1, y0, z0], u: [0, dy, 0], v: [0, 0, dz] }), // +X
    gridPlane({ origin: [x0, y0, z0], u: [0, 0, dz], v: [0, dy, 0] }), // -X
  ]);
}

function sphereMesh(r, segU, segV) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let iv = 0; iv <= segV; iv++) {
    const phi = (iv / segV) * Math.PI, z = r * Math.cos(phi), rho = r * Math.sin(phi);
    for (let iu = 0; iu <= segU; iu++) {
      const theta = (iu / segU) * Math.PI * 2;
      const x = rho * Math.cos(theta), y = rho * Math.sin(theta);
      positions.push(r6(x), r6(y), r6(z));
      const n = normalize([x, y, z]);
      normals.push(r6(n[0]), r6(n[1]), r6(n[2]));
      uvs.push(r6(iu / segU), r6(iv / segV));
    }
  }
  const row = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const A = iv * row + iu, B = A + 1, D = A + row, C = D + 1;
      if (iv === 0) indices.push(A, D, C);
      else if (iv === segV - 1) indices.push(A, C, B);
      else indices.push(A, D, C, A, C, B);
    }
  }
  return { positions, normals, uvs, indices };
}

// ---------------------------------------------------------------- HSM1 e HSC1 (v1.3 com luzes)

function hsm1Hash({ positions, normals, uvs, indices, groups }) {
  const vc = positions.length / 3;
  const ic = indices.length;
  const flags = (normals ? 1 : 0) | (uvs ? 2 : 0) | (groups.length ? 4 : 0);
  const groupBytes = groups.map((g) => {
    const id = Buffer.from(g.materialId, 'utf8');
    const pad = (4 - ((10 + id.length) % 4)) % 4;
    return { g, id, pad, size: 10 + id.length + pad };
  });
  const size = 4 + 7 * 4 + positions.length * 4 + (normals ? normals.length * 4 : 0)
    + (uvs ? uvs.length * 4 : 0) + indices.length * 4 + groupBytes.reduce((s, x) => s + x.size, 0);
  const buf = Buffer.alloc(size);
  let o = 0;
  buf.write('HSM1', o); o += 4;
  const u32 = (v) => { buf.writeUInt32LE(v >>> 0, o); o += 4; };
  u32(1); u32(vc); u32(ic); u32(flags); u32(groups.length); u32(0); u32(0);
  for (const v of positions) { buf.writeFloatLE(v, o); o += 4; }
  if (normals) for (const v of normals) { buf.writeFloatLE(v, o); o += 4; }
  if (uvs) for (const v of uvs) { buf.writeFloatLE(v, o); o += 4; }
  for (const v of indices) { buf.writeUInt32LE(v, o); o += 4; }
  for (const { g, id, pad } of groupBytes) {
    buf.writeUInt32LE(g.start, o); o += 4;
    buf.writeUInt32LE(g.count, o); o += 4;
    buf.writeUInt16LE(id.length, o); o += 2;
    id.copy(buf, o); o += id.length;
    o += pad;
  }
  return `blake3:${blake3Hex(buf)}`;
}

const f32View = new DataView(new ArrayBuffer(4));
const f32Hex = (x) => {
  f32View.setFloat32(0, x, true);
  return f32View.getUint32(0, true).toString(16).padStart(8, '0');
};
function campo(value) {
  let out = '';
  for (const ch of String(value)) {
    const code = ch.codePointAt(0);
    if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === ',') out += '\\,';
    else if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return out;
}
const porId = (a, b) => Buffer.compare(Buffer.from(a.id, 'utf8'), Buffer.from(b.id, 'utf8'));

function canonicalLight(l) {
  const dir = l.direction
    ? `${f32Hex(l.direction.x)},${f32Hex(l.direction.y)},${f32Hex(l.direction.z)}`
    : 'null';
  const opt = (v) => (v === undefined || v === null ? 'null' : f32Hex(v));
  let out = '';
  out += `${campo(l.id)}\n`;
  out += `${campo(l.kind)}\n`;
  out += `${f32Hex(l.position.x)},${f32Hex(l.position.y)},${f32Hex(l.position.z)}\n`;
  out += `${dir}\n`;
  out += `${campo(l.color)}\n`;
  out += `${f32Hex(l.intensity)}\n`;
  out += `${campo(l.unit)}\n`;
  out += `${opt(l.range)}\n`;
  out += `${opt(l.innerConeDeg)}\n`;
  out += `${opt(l.outerConeDeg)}\n`;
  out += `${opt(l.width)}\n`;
  out += `${opt(l.height)}\n`;
  out += `${l.castShadow ? '1' : '0'}\n`;
  out += `${l.ies ? `s:${campo(l.ies)}` : 'null'}\n`;
  if (l.iesProfile) out += `iesProfile:${l.iesProfile}\n`;
  if (l.iesData) out += `iesData:${campo(l.iesData)}\n`;
  if (l.visibleLamp !== undefined) out += l.visibleLamp ? 'visibleLamp:1\n' : 'visibleLamp:0\n';
  if (l.lampRadius !== undefined) out += `lampRadius:${f32Hex(l.lampRadius)}\n`;
  if (l.diffuserColor !== undefined) out += `diffuserColor:${campo(l.diffuserColor)}\n`;
  return out;
}

function sceneManifestV13(snapshot) {
  const partes = ['HSC1\n'];
  for (const e of [...snapshot.entities].sort(porId)) {
    const mats = (e.materialIds ?? []).map(campo).sort();
    partes.push(
      `${campo(e.id)}\n${campo(e.kind)}\n${campo(e.levelId ?? '')}\n${e.transform.map(f32Hex).join(',')}\n`
      + `${e.visible ? '1' : '0'}\n${campo(e.mesh?.hash ?? 'null')}\n${mats.join(',')}\n`,
    );
  }
  for (const m of [...snapshot.materials].sort(porId)) {
    const map = m.textureMapping;
    partes.push(
      `${campo(m.id)}\n${campo(m.color)}\n${f32Hex(m.gloss)}\n${f32Hex(m.opacity)}\n${f32Hex(m.metalness ?? 0)}\n`
      + `${m.alphaMode ?? 'opaque'}\n${m.doubleSided ? '1' : '0'}\n${f32Hex(m.normalScale ?? 1)}\n\n`
      + `${f32Hex(map.scaleMeters)}:${f32Hex(map.rotationDeg)}:${f32Hex(map.offsetMeters[0])}:${f32Hex(map.offsetMeters[1])}:${map.repeat ? '1' : '0'}\n`,
    );
  }
  partes.push(`null\nnull\n#9d9c96\n${f32Hex(0.95)}\n`);
  for (const l of [...snapshot.lights].sort(porId)) {
    partes.push(canonicalLight(l));
  }
  return partes.join('');
}

function aabbOf(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
  }
  return [...min, ...max].map(r6);
}

// ---------------------------------------------------------------- montagem da sala

const materials = [
  { id: 'm_il_piso', name: 'Piso cimenticio claro', color: '#a8a49e', gloss: 0.30, opacity: 1, metalness: 0 },
  { id: 'm_il_teto', name: 'Forro gesso fosco', color: '#e2e2e0', gloss: 0.08, opacity: 1, metalness: 0 },
  { id: 'm_il_parede', name: 'Parede neutra', color: '#d5d0c7', gloss: 0.12, opacity: 1, metalness: 0 },
  { id: 'm_il_acento', name: 'Parede acento cinza', color: '#6b7680', gloss: 0.18, opacity: 1, metalness: 0 },
  { id: 'm_il_coluna', name: 'Coluna estrutural', color: '#c4beb4', gloss: 0.16, opacity: 1, metalness: 0 },
  { id: 'm_il_madeira', name: 'Tampo madeira', color: '#9c734f', gloss: 0.35, opacity: 1, metalness: 0 },
  { id: 'm_il_metal', name: 'Aco escovado', color: '#8f969d', gloss: 0.78, opacity: 1, metalness: 0.85 },
  { id: 'm_il_vidro_escuro', name: 'Painel brilho alto', color: '#384654', gloss: 0.90, opacity: 1, metalness: 0.25 },
].map((m) => ({
  ...m,
  alphaMode: 'opaque',
  doubleSided: false,
  normalScale: 1,
  textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
}));

const meshes = new Map();
const entities = [];

function addMesh(raw, materialId) {
  const positions = raw.positions.map(r6);
  const normals = raw.normals.map(r6);
  const uvs = raw.uvs.map(r6);
  const indices = raw.indices;
  const groups = [{ start: 0, count: indices.length, materialId }];
  const rec = {
    hash: hsm1Hash({ positions, normals, uvs, indices, groups }),
    vertexCount: positions.length / 3,
    indexCount: indices.length,
    positions, normals, uvs, indices, groups,
    aabb: aabbOf(positions),
    used: false,
  };
  if (meshes.has(rec.hash)) return meshes.get(rec.hash);
  meshes.set(rec.hash, rec);
  return rec;
}

function addEntity(id, kind, name, materialId, transform, meshRec) {
  const shared = meshRec.used;
  meshRec.used = true;
  const mesh = shared
    ? { hash: meshRec.hash, shared: true }
    : {
        hash: meshRec.hash,
        vertexCount: meshRec.vertexCount,
        indexCount: meshRec.indexCount,
        topology: 'triangles',
        positions: meshRec.positions,
        normals: meshRec.normals,
        uvs: meshRec.uvs,
        indices: meshRec.indices,
        groups: meshRec.groups,
        aabb: meshRec.aabb,
      };
  entities.push({
    id, kind, name, levelId: 'l_ref', materialIds: [materialId], transform, mesh, visible: true, aabb: meshRec.aabb,
  });
}

// Dimensões da sala fechada: 16 m × 12 m × 3,6 m
const W = 8, D = 6, H = 3.6;
addEntity('e_il_piso', 'floor', 'Piso 16x12', 'm_il_piso', I,
  addMesh(gridPlane({ origin: [-W, -D, 0], u: [2 * W, 0, 0], v: [0, 2 * D, 0], segU: 8, segV: 6 }), 'm_il_piso'));
addEntity('e_il_teto', 'ceiling', 'Forro 16x12', 'm_il_teto', I,
  addMesh(gridPlane({ origin: [-W, D, H], u: [2 * W, 0, 0], v: [0, -2 * D, 0], segU: 8, segV: 6 }), 'm_il_teto'));
// Paredes internas (normais voltadas para dentro)
addEntity('e_il_parede_norte', 'wall', 'Parede norte', 'm_il_parede', I,
  addMesh(gridPlane({ origin: [-W, D, 0], u: [2 * W, 0, 0], v: [0, 0, H], segU: 8, segV: 2 }), 'm_il_parede'));
addEntity('e_il_parede_sul', 'wall', 'Parede sul', 'm_il_parede', I,
  addMesh(gridPlane({ origin: [W, -D, 0], u: [-2 * W, 0, 0], v: [0, 0, H], segU: 8, segV: 2 }), 'm_il_parede'));
addEntity('e_il_parede_leste', 'wall', 'Parede leste', 'm_il_acento', I,
  addMesh(gridPlane({ origin: [W, D, 0], u: [0, -2 * D, 0], v: [0, 0, H], segU: 6, segV: 2 }), 'm_il_acento'));
addEntity('e_il_parede_oeste', 'wall', 'Parede oeste', 'm_il_parede', I,
  addMesh(gridPlane({ origin: [-W, -D, 0], u: [0, 2 * D, 0], v: [0, 0, H], segU: 6, segV: 2 }), 'm_il_parede'));

// 4 colunas estruturais
const colMesh = addMesh(boxMesh([-0.22, -0.22, 0], [0.22, 0.22, H]), 'm_il_coluna');
let colIdx = 0;
for (const cx of [-4, 4]) {
  for (const cy of [-2.8, 2.8]) {
    colIdx += 1;
    addEntity(`e_il_col_${colIdx}`, 'column', `Coluna ${colIdx}`, 'm_il_coluna', translate(cx, cy, 0), colMesh);
  }
}

// 3 mesas longas com pés metálicos
const topMesh = addMesh(boxMesh([-2.0, -0.65, 0.72], [2.0, 0.65, 0.78]), 'm_il_madeira');
const legMesh = addMesh(boxMesh([-0.04, -0.04, 0], [0.04, 0.04, 0.72]), 'm_il_metal');
const mesaYs = [-3.2, 0.0, 3.2];
mesaYs.forEach((my, ti) => {
  addEntity(`e_il_mesa_${ti + 1}`, 'table', `Mesa ${ti + 1}`, 'm_il_madeira', translate(0.6, my, 0), topMesh);
  let li = 0;
  for (const lx of [-1.8, 1.8]) {
    for (const ly of [-0.52, 0.52]) {
      li += 1;
      addEntity(`e_il_pe_${ti + 1}_${li}`, 'leg', `Pe ${ti + 1}.${li}`, 'm_il_metal', translate(0.6 + lx, my + ly, 0), legMesh);
    }
  }
});

// Bancada/painel lateral com alto brilho e 2 esferas de referência especular
addEntity('e_il_painel', 'cabinet', 'Painel leste', 'm_il_vidro_escuro', translate(7.55, 0, 0),
  addMesh(boxMesh([-0.35, -3.5, 0], [0.35, 3.5, 1.05]), 'm_il_vidro_escuro'));
const sphMesh = addMesh(sphereMesh(0.28, 28, 14), 'm_il_metal');
addEntity('e_il_esfera_1', 'sphere', 'Esfera metalica 1', 'm_il_metal', translate(0.6, 0, 1.06), sphMesh);
addEntity('e_il_esfera_2', 'sphere', 'Esfera metalica 2', 'm_il_metal', translate(2.0, 3.2, 1.06), sphMesh);

// Luminárias físicas no forro (placas finas visíveis)
const trimMesh = addMesh(boxMesh([-0.14, -0.14, -0.02], [0.14, 0.14, 0.02]), 'm_il_metal');

// ---------------------------------------------------------------- 120 luzes mistas no teto
// 64 spots + 36 pontuais + 20 painéis de área = 120 luminárias
const lights = [];

// 64 spots (grade 8 × 8)
const warmColors = ['#ffe5c4', '#ffeed8', '#fff4e4', '#ffdcb4'];
for (let ix = 0; ix < 8; ix++) {
  for (let iy = 0; iy < 8; iy++) {
    const idx = ix * 8 + iy + 1;
    const x = r6(-6.6 + ix * 1.885);
    const y = r6(-4.8 + iy * 1.371);
    const intensity = 920 + ((ix * 13 + iy * 29) % 440);
    const color = warmColors[(ix + iy) % warmColors.length];
    const castShadow = (ix % 4 === 1 && iy % 4 === 1); // 4 sombras principais + demais rápidas
    lights.push({
      id: `l_spot_${String(idx).padStart(2, '0')}`,
      kind: 'spot',
      position: { x, y, z: 3.48 },
      direction: { x: 0, y: 0, z: -1 },
      color,
      intensity,
      unit: 'cd',
      range: 10,
      innerConeDeg: 26,
      outerConeDeg: 52,
      castShadow,
      iesProfile: 'downlight_open',
    });
    if (ix % 2 === 0 && iy % 2 === 0) {
      addEntity(`e_il_spot_${idx}`, 'fixture', `Spot ${idx}`, 'm_il_metal', translate(x, y, 3.57), trimMesh);
    }
  }
}

// 36 pontuais (grade 6 × 6 levemente deslocada)
const pointColors = ['#fff1da', '#f2f6ff', '#ffe8cc'];
for (let ix = 0; ix < 6; ix++) {
  for (let iy = 0; iy < 6; iy++) {
    const idx = ix * 6 + iy + 1;
    const x = r6(-5.8 + ix * 2.32);
    const y = r6(-4.1 + iy * 1.64);
    const intensity = 320 + ((ix * 37 + iy * 19) % 260);
    const color = pointColors[(ix + 2 * iy) % pointColors.length];
    lights.push({
      id: `l_point_${String(idx).padStart(2, '0')}`,
      kind: 'point',
      position: { x, y, z: 3.36 },
      color,
      intensity,
      unit: 'cd',
      range: 9,
      castShadow: false,
    });
  }
}

// 20 painéis de área retangulares (grade 5 × 4)
for (let ix = 0; ix < 5; ix++) {
  for (let iy = 0; iy < 4; iy++) {
    const idx = ix * 4 + iy + 1;
    const x = r6(-5.6 + ix * 2.8);
    const y = r6(-3.9 + iy * 2.6);
    const intensity = 1600 + ((ix * 110 + iy * 170) % 700);
    const castShadow = (ix === 2 && (iy === 1 || iy === 2));
    lights.push({
      id: `l_area_${String(idx).padStart(2, '0')}`,
      kind: 'area',
      position: { x, y, z: 3.54 },
      direction: { x: 0, y: 0, z: -1 },
      color: '#f8f5ef',
      intensity,
      unit: 'cd/m2',
      range: 12,
      width: 1.2,
      height: 0.6,
      castShadow,
    });
  }
}

const snapshot = {
  contract: 'render-scene/1.3',
  projectId: 'p_ref_interior_luzes',
  projectName: 'REF-interior-luzes (120 luminarias)',
  revision: 1,
  units: { length: 'm', angle: 'rad' },
  axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
  sceneHash: { algo: 'sha256', value: '' },
  entities,
  materials,
  textures: [],
  lights,
  terrain: {
    entityId: null,
    planeFallback: { color: '#9d9c96', roughness: 0.95 },
  },
  visibility: {
    mode: 'all',
    hiddenLevels: [],
    hiddenCategories: [],
  },
  overrides: {},
  camera: {
    projection: 'perspective',
    position: { x: -6.9, y: -4.9, z: 1.65 },
    target: { x: 2.2, y: 1.6, z: 1.35 },
    up: { x: 0, y: 0, z: 1 },
    fovY: r6((58 * Math.PI) / 180),
    orthoHeight: 0,
    near: 0.05,
    far: 120,
  },
};

snapshot.sceneHash = {
  algo: 'sha256',
  value: createHash('sha256').update(sceneManifestV13(snapshot), 'utf8').digest('hex'),
};

let triCount = 0;
for (const e of entities) triCount += meshes.get(e.mesh.hash).indexCount / 3;

const doc = {
  t: 'scene.snapshot',
  seq: 1,
  reference: {
    scene: 'REF-interior-luzes',
    sceneVersion: 1,
    source: 'PROMPT-GEMINI-render-captura-031',
    generatedBy: 'tests/render/reference/generate-interior-luzes.mjs',
    triangleCount: triCount,
    entityCount: entities.length,
    meshCount: meshes.size,
    lightCount: lights.length,
    lightBreakdown: { spot: 64, point: 36, area: 20 },
    cameraBounds: { min: [-7.9, -5.9, 0.1], max: [7.9, 5.9, 3.5] },
    notes: [
      'Sala fechada procedural 16x12x3,6 m com 120 luminarias mistas no teto (64 spots, 36 pontuais, 20 paineis de area).',
      'Sem texturas ou ativos de terceiros; hashes HSM1 (BLAKE3) e HSC1 v1.3 (SHA-256) determinísticos.',
    ],
  },
  snapshot,
  blobs: [],
};

function stringify(v, indent = 0) {
  const pad = '  '.repeat(indent);
  const padIn = '  '.repeat(indent + 1);
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    if (v.every((x) => typeof x === 'number')) return `[${v.join(', ')}]`;
    return `[\n${v.map((x) => padIn + stringify(x, indent + 1)).join(',\n')}\n${pad}]`;
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 0) return '{}';
    return `{\n${keys.map((k) => `${padIn}${JSON.stringify(k)}: ${stringify(v[k], indent + 1)}`).join(',\n')}\n${pad}}`;
  }
  return JSON.stringify(v);
}

mkdirSync(path.dirname(OUT_FILE), { recursive: true });
writeFileSync(OUT_FILE, `${stringify(doc)}\n`);
console.log(
  `REF-interior-luzes: ${triCount} triangulos, ${entities.length} entidades, `
  + `${meshes.size} malhas, ${lights.length} luzes → ${path.relative(process.cwd(), OUT_FILE)}`,
);
