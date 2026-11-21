// Gerador determinístico das cenas de referência do benchmark (F1.18a — D-STILL-QUALIDADE).
//   node tests/render/reference/generate-scenes.mjs
// Gera scenes/REF-praca-v1.json (BENCHMARK §1.1) e scenes/REF-praca-heavy.json (cena pesada,
// 20k–50k triângulos) — geometria 100% procedural, sem textura/asset externo e nada do Enscape.
// Hash de malha: BLAKE3 real sobre a codificação canônica HSM1 (CONTRATO-CENA §5.1), com o
// mesmo blake3.ts usado pelo modelo TS (packages/model). `sceneHash`: SHA-256 do manifesto HSC1
// (CONTRATO-CENA §5.3), calculado por scene-manifest.mjs — porte do `scene_hash` do render-core,
// conferido contra o crate (oráculo) e contra o vetor de `render-core/tests/hash.rs`.
// A câmera inicial de cada snapshot vem do primeiro shot da cena em shots.json (fonte única):
// pos/target/up e fovY/near/far são lidos de `camera` (fovY = fovYDeg·π/180), sem hardcode.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blake3Hex } from '../../../packages/model/src/blake3.ts';
import { sceneHashField } from './scene-manifest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENES_DIR = path.join(HERE, 'scenes');
const SHOTS = JSON.parse(readFileSync(path.join(HERE, 'shots.json'), 'utf8'));

const r6 = (x) => { const v = Math.round(x * 1e6) / 1e6; return Object.is(v, -0) ? 0 : v; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---------------------------------------------------------------- construtores de malha

/** Plano segmentado em o + a·u + b·v (a,b ∈ [0,1]); normal = normalize(u×v), winding CCW. */
function gridPlane({ origin, u, v, segU = 1, segV = 1 }) {
  const n = normalize(cross(u, v));
  const positions = [], normals = [], uvs = [], indices = [];
  for (let j = 0; j <= segV; j++) {
    for (let i = 0; i <= segU; i++) {
      const a = i / segU, b = j / segV;
      positions.push(r6(origin[0] + u[0] * a + v[0] * b), r6(origin[1] + u[1] * a + v[1] * b), r6(origin[2] + u[2] * a + v[2] * b));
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

/** Concatena malhas deslocando os índices. */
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

/** Caixa com faces segmentadas (6 quad = 12 triângulos), normais por face. */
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

/** Cilindro eixo +Z centrado na origem (r, h); laterais + 2 tampas em leque. */
function cylinderMesh(r, h, seg) {
  const positions = [], normals = [], uvs = [], indices = [];
  const z0 = -h / 2, z1 = h / 2;
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    positions.push(r6(r * c), r6(r * s), r6(z0)); normals.push(r6(c), r6(s), 0); uvs.push(r6(i / seg), 0);
    positions.push(r6(r * c), r6(r * s), r6(z1)); normals.push(r6(c), r6(s), 0); uvs.push(r6(i / seg), 1);
  }
  for (let i = 0; i < seg; i++) {
    const b0 = i * 2, t0 = i * 2 + 1, b1 = (i + 1) * 2, t1 = (i + 1) * 2 + 1;
    indices.push(b0, b1, t1, b0, t1, t0);
  }
  const addCap = (z, up) => {
    const center = positions.length / 3;
    positions.push(0, 0, r6(z)); normals.push(0, 0, up ? 1 : -1); uvs.push(0.5, 0.5);
    const ring = [];
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      ring.push(positions.length / 3);
      positions.push(r6(r * c), r6(r * s), r6(z)); normals.push(0, 0, up ? 1 : -1);
      uvs.push(r6(0.5 + 0.5 * c), r6(0.5 + 0.5 * s));
    }
    for (let i = 0; i < seg; i++) {
      if (up) indices.push(center, ring[i], ring[i + 1]);
      else indices.push(center, ring[i + 1], ring[i]);
    }
  };
  addCap(z1, true);
  addCap(z0, false);
  return { positions, normals, uvs, indices };
}

/** Esfera UV (r, segU longitudes, segV latitudes); bandas de polo em triângulo único (sem degenerados). */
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

/**
 * Meia-circunferência (arco) no plano XZ: vai de (−R,0,0) a (R,0,0) com ápice em (0,0,R),
 * seção circular de raio rt. Tubo fechado; winding CCW para fora (verificado por Tβ×Tγ).
 */
function archMesh(R, rt, arcSeg, tubeSeg) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let i = 0; i <= arcSeg; i++) {
    const beta = -Math.PI / 2 + (i / arcSeg) * Math.PI;
    const sb = Math.sin(beta), cb = Math.cos(beta);
    for (let j = 0; j <= tubeSeg; j++) {
      const gamma = (j / tubeSeg) * Math.PI * 2;
      const cg = Math.cos(gamma), sg = Math.sin(gamma);
      positions.push(r6((R + rt * cg) * sb), r6(rt * sg), r6((R + rt * cg) * cb));
      normals.push(r6(cg * sb), r6(sg), r6(cg * cb));
      uvs.push(r6(i / arcSeg), r6(j / tubeSeg));
    }
  }
  const row = tubeSeg + 1;
  for (let i = 0; i < arcSeg; i++) {
    for (let j = 0; j < tubeSeg; j++) {
      const A = i * row + j, B = (i + 1) * row + j, C = B + 1, D = A + 1;
      indices.push(A, B, C, A, C, D);
    }
  }
  return { positions, normals, uvs, indices };
}

// ---------------------------------------------------------------- hash de malha (HSM1 + BLAKE3)

/** Codificação canônica HSM1 (CONTRATO-CENA §5.1) → `blake3:<hex>`. */
function hsm1Hash({ positions, normals, uvs, indices, groups }) {
  const vc = positions.length / 3;
  const ic = indices.length;
  const flags = (normals ? 1 : 0) | (uvs ? 2 : 0) | (groups.length ? 4 : 0);
  const groupBytes = groups.map((g) => {
    const id = Buffer.from(g.materialId, 'utf8');
    const pad = (4 - ((10 + id.length) % 4)) % 4; // entrada do grupo múltipla de 4
    return { g, id, pad, size: 10 + id.length + pad };
  });
  const size = 4 + 7 * 4 + positions.length * 4 + (normals ? normals.length * 4 : 0)
    + (uvs ? uvs.length * 4 : 0) + indices.length * 4 + groupBytes.reduce((s, x) => s + x.size, 0);
  const buf = Buffer.alloc(size);
  let o = 0;
  buf.write('HSM1', o); o += 4;
  const u32 = (v) => { buf.writeUInt32LE(v >>> 0, o); o += 4; };
  u32(1); // version
  u32(vc); u32(ic); u32(flags); u32(groups.length); u32(0); u32(0); // indexType=0, reserved=0
  for (const v of positions) { buf.writeFloatLE(v, o); o += 4; }
  if (normals) for (const v of normals) { buf.writeFloatLE(v, o); o += 4; }
  if (uvs) for (const v of uvs) { buf.writeFloatLE(v, o); o += 4; }
  for (const v of indices) { buf.writeUInt32LE(v, o); o += 4; }
  for (const { g, id, pad } of groupBytes) {
    buf.writeUInt32LE(g.start, o); o += 4;
    buf.writeUInt32LE(g.count, o); o += 4;
    buf.writeUInt16LE(id.length, o); o += 2;
    id.copy(buf, o); o += id.length;
    o += pad; // zéros já alocados
  }
  return `blake3:${blake3Hex(buf)}`;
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

// ---------------------------------------------------------------- montagem de cena

class Cena {
  constructor({ scene, sceneVersion, source, projectId, projectName, cameraBounds, notes }) {
    this.meta = { scene, sceneVersion, source, projectId, projectName, cameraBounds, notes };
    this.materials = [];
    this.materialIds = new Set();
    this.meshes = new Map(); // hash -> registro (inline)
    this.entities = [];
    this.entityIds = new Set();
  }

  addMaterial(m) {
    if (this.materialIds.has(m.id)) throw new Error(`material duplicado: ${m.id}`);
    this.materialIds.add(m.id);
    this.materials.push({
      id: m.id, name: m.name, color: m.color, gloss: m.gloss, opacity: m.opacity,
      metalness: m.metalness ?? 0, alphaMode: m.alphaMode ?? 'opaque',
      doubleSided: m.doubleSided ?? false, normalScale: m.normalScale ?? 1,
      textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
    });
  }

  /** Finaliza a malha (contagens, aabb, hash) e devolve o registro. */
  addMesh(raw, materialId) {
    const positions = raw.positions.map(r6);
    const normals = raw.normals ? raw.normals.map(r6) : null;
    const uvs = raw.uvs ? raw.uvs.map(r6) : null;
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
    const existing = this.meshes.get(rec.hash);
    if (existing) return existing; // geometria idêntica (mesmo hash) reaproveitada
    this.meshes.set(rec.hash, rec);
    return rec;
  }

  addEntity({ id, kind, name, materialIds, transform, meshRec }) {
    if (this.entityIds.has(id)) throw new Error(`entidade duplicada: ${id}`);
    this.entityIds.add(id);
    const shared = meshRec.used; // primeira ocorrência leva a malha inline; as demais, shared
    meshRec.used = true;
    const mesh = shared
      ? { hash: meshRec.hash, shared: true }
      : {
          hash: meshRec.hash, vertexCount: meshRec.vertexCount, indexCount: meshRec.indexCount,
          topology: 'triangles', positions: meshRec.positions, normals: meshRec.normals,
          uvs: meshRec.uvs, indices: meshRec.indices, groups: meshRec.groups, aabb: meshRec.aabb,
        };
    this.entities.push({
      id, kind, name, levelId: 'l_ref', materialIds, transform, mesh, visible: true, aabb: meshRec.aabb,
    });
  }

  triangleCount() {
    let t = 0;
    for (const e of this.entities) t += this.meshes.get(e.mesh.hash).indexCount / 3;
    return t;
  }

  doc(shot) {
    const { scene, sceneVersion, source, projectId, projectName, cameraBounds, notes } = this.meta;
    const cam = shot.camera;
    const defaults = SHOTS.defaults;
    const fovYDeg = cam.fovYDeg ?? defaults.fovYDeg;
    const snapshot = {
      contract: 'render-scene/1.2',
      projectId,
      projectName,
      revision: 1,
      units: { length: 'm', angle: 'rad' },
      axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
      sceneHash: { algo: 'sha256', value: '' }, // preenchido abaixo (HSC1 não inclui sceneHash)
      entities: this.entities,
      materials: this.materials,
      textures: [],
      lights: [],
      camera: {
        projection: 'perspective',
        position: { x: cam.pos[0], y: cam.pos[1], z: cam.pos[2] },
        target: { x: cam.target[0], y: cam.target[1], z: cam.target[2] },
        up: { x: defaults.up[0], y: defaults.up[1], z: defaults.up[2] },
        fovY: (fovYDeg * Math.PI) / 180,
        orthoHeight: 0,
        near: cam.near ?? defaults.near,
        far: cam.far ?? defaults.far,
      },
      terrain: { entityId: null, planeFallback: { color: '#9d9c96', roughness: 0.95 } },
      visibility: { mode: 'all', hiddenLevels: [], hiddenCategories: [] },
      overrides: {},
    };
    snapshot.sceneHash = sceneHashField(snapshot);
    return {
      t: 'scene.snapshot',
      seq: 1,
      reference: {
        scene,
        sceneVersion,
        source,
        generatedBy: 'tests/render/reference/generate-scenes.mjs',
        triangleCount: this.triangleCount(),
        entityCount: this.entities.length,
        meshCount: this.meshes.size,
        cameraBounds: { min: cameraBounds[0], max: cameraBounds[1] },
        notes,
      },
      snapshot,
      blobs: [],
    };
  }
}

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const translate = (x, y, z) => [...I.slice(0, 12), x, y, z, 1];
const shotOf = (sceneName) => SHOTS.scenes.find((s) => s.scene === sceneName).shots[0];

// ---------------------------------------------------------------- REF-praca-v1 (BENCHMARK §1.1)

function buildPracaV1() {
  const cena = new Cena({
    scene: 'REF-praca-v1',
    sceneVersion: 1,
    source: 'docs/render/BENCHMARK.md §1.1 (F0.6)',
    projectId: 'p_ref_praca_v1',
    projectName: 'REF-praca-v1 (benchmark)',
    cameraBounds: [[-35, -35, 0.1], [35, 35, 200]],
    notes: [
      'Geometria procedural fixa conforme BENCHMARK §1.1; nenhum asset/textura e nada de Enscape.',
      "Interpretação registrada: 'parede em z = −15' (BENCHMARK §1.1) é lida como x = −15 (oeste), porque +Z é o eixo para cima (CONTRATO-CENA §2.2); a parede fica a oeste, onde a sombra longa da manhã (cases 08:00) a alcança.",
      'A §1.1 não fixa espessura da parede (0,3 m) nem roughness do cilindro (gloss 0,2 = difuso áspero); escolhas da F1.18a registradas aqui.',
      'Albedos lineares convertidos para sRGB exato (CONTRATO-CENA §2.4): 0,25 → #898989; 0,5 → #BCBCBC.',
      'sceneHash real: SHA-256 do manifesto HSC1 (CONTRATO-CENA §5.3), calculado por scene-manifest.mjs e conferido contra `scene_hash()` do render-core. Hashes de malha são BLAKE3 reais sobre HSM1 (§5.1).',
    ],
  });
  cena.addMaterial({ id: 'm_ref_piso', name: 'Piso difuso áspero (albedo 0,25)', color: '#898989', gloss: 0.2, opacity: 1 });
  cena.addMaterial({ id: 'm_ref_cubo', name: 'Cubo difuso liso (albedo 0,5)', color: '#BCBCBC', gloss: 0.4, opacity: 1 });
  cena.addMaterial({ id: 'm_ref_esfera', name: 'Esfera especular média (albedo 0,5)', color: '#BCBCBC', gloss: 0.75, opacity: 1 });
  cena.addMaterial({ id: 'm_ref_parede', name: 'Parede difuso áspero (albedo 0,5)', color: '#BCBCBC', gloss: 0.1, opacity: 1 });
  cena.addMaterial({ id: 'm_ref_cilindro', name: 'Cilindro difuso áspero (albedo 0,5)', color: '#BCBCBC', gloss: 0.2, opacity: 1 });

  const piso = cena.addMesh(gridPlane({ origin: [-30, -30, 0], u: [60, 0, 0], v: [0, 60, 0] }), 'm_ref_piso');
  const cubo = cena.addMesh(boxMesh([-5, -5, -5], [5, 5, 5]), 'm_ref_cubo');
  const esfera = cena.addMesh(sphereMesh(2, 32, 16), 'm_ref_esfera');
  const parede = cena.addMesh(boxMesh([-0.15, -10, 0], [0.15, 10, 6]), 'm_ref_parede');
  const cilindro = cena.addMesh(cylinderMesh(1, 8, 32), 'm_ref_cilindro');

  cena.addEntity({ id: 'e_ref_piso', kind: 'floor', name: 'Piso 60×60', materialIds: ['m_ref_piso'], transform: I, meshRec: piso });
  cena.addEntity({ id: 'e_ref_cubo', kind: 'cube', name: 'Cubo 10³ (0,5,5)', materialIds: ['m_ref_cubo'], transform: translate(0, 5, 5), meshRec: cubo });
  cena.addEntity({ id: 'e_ref_esfera', kind: 'sphere', name: 'Esfera r=2 (8,0,2)', materialIds: ['m_ref_esfera'], transform: translate(8, 0, 2), meshRec: esfera });
  cena.addEntity({ id: 'e_ref_parede', kind: 'wall', name: 'Parede 20×6 em x=−15', materialIds: ['m_ref_parede'], transform: translate(-15, 0, 0), meshRec: parede });
  cena.addEntity({ id: 'e_ref_cilindro', kind: 'cylinder', name: 'Cilindro r=1 h=8 (−10,0,4)', materialIds: ['m_ref_cilindro'], transform: translate(-10, 0, 4), meshRec: cilindro });
  return cena;
}

// ---------------------------------------------------------------- REF-praca-heavy (D-STILL-QUALIDADE)

function buildPracaHeavy() {
  const cena = new Cena({
    scene: 'REF-praca-heavy',
    sceneVersion: 1,
    source: 'docs/render/BENCHMARK.md §1.1 (base) + decisão D-STILL-QUALIDADE (2026-11-21), escopo F1.18a',
    projectId: 'p_ref_praca_heavy',
    projectName: 'REF-praca-heavy (benchmark)',
    cameraBounds: [[-70, -70, 0.1], [70, 70, 250]],
    notes: [
      'Cena pesada determinística para medir o renderer; geometria 100% procedural, sem textura/asset externo e nada de Enscape (D-STILL-QUALIDADE).',
      'Grelha de 35 colunas instanciadas (mesh.shared), 30 arcos em meia-circunferência e 28 vergas retas; piso 20×20; duas fachadas de vidro; esferas, treliça, escadas, grades e bancos em metal.',
      'Vidro: alphaMode blend, opacity 0,35, doubleSided (CONTRATO-CENA §3.4). Metal: metalness 1,0. Luzes permanecem [] na v1 (§3.6).',
      'Albedos lineares → sRGB exato (CONTRATO-CENA §2.4): piso 0,25 → #898989; pedra 0,5 → #BCBCBC; parede 0,4 → #AAAAAA.',
      'sceneHash real: SHA-256 do manifesto HSC1 (render-core como oráculo), como em REF-praca-v1; hashes de malha BLAKE3 reais (HSM1).',
    ],
  });
  cena.addMaterial({ id: 'm_hv_piso', name: 'Piso difuso áspero (albedo 0,25)', color: '#898989', gloss: 0.2, opacity: 1 });
  cena.addMaterial({ id: 'm_hv_pedra', name: 'Pedra difusa (albedo 0,5)', color: '#BCBCBC', gloss: 0.35, opacity: 1 });
  cena.addMaterial({ id: 'm_hv_parede', name: 'Parede difusa (albedo 0,4)', color: '#AAAAAA', gloss: 0.1, opacity: 1 });
  cena.addMaterial({ id: 'm_hv_vidro', name: 'Vidro', color: '#cfe8f2', gloss: 0.95, opacity: 0.35, alphaMode: 'blend', doubleSided: true });
  cena.addMaterial({ id: 'm_hv_metal', name: 'Metal 1.0', color: '#c8ccd2', gloss: 0.9, opacity: 1, metalness: 1 });
  cena.addMaterial({ id: 'm_hv_grade', name: 'Grade metálica (dupla face)', color: '#c8ccd2', gloss: 0.9, opacity: 1, metalness: 1, doubleSided: true });

  // Piso 60×60 segmentado 20×20
  const piso = cena.addMesh(gridPlane({ origin: [-30, -30, 0], u: [60, 0, 0], v: [0, 60, 0], segU: 20, segV: 20 }), 'm_hv_piso');
  cena.addEntity({ id: 'e_hv_piso', kind: 'floor', name: 'Piso 60×60 (grelha 20×20)', materialIds: ['m_hv_piso'], transform: I, meshRec: piso });

  // Núcleo da praça (mesma escala de REF-praca-v1)
  const cubo = cena.addMesh(boxMesh([-5, -5, -5], [5, 5, 5]), 'm_hv_pedra');
  const cilindro = cena.addMesh(cylinderMesh(1, 8, 32), 'm_hv_pedra');
  cena.addEntity({ id: 'e_hv_cubo', kind: 'cube', name: 'Bloco 10³ (0,5,5)', materialIds: ['m_hv_pedra'], transform: translate(0, 5, 5), meshRec: cubo });
  cena.addEntity({ id: 'e_hv_cilindro', kind: 'cylinder', name: 'Cilindro r=1 h=8 (−10,0,4)', materialIds: ['m_hv_pedra'], transform: translate(-10, 0, 4), meshRec: cilindro });

  // Paredes perimetrais (60×0,4×5 e 0,4×60×5 — dois meshes compartilhados)
  const paredeLon = cena.addMesh(boxMesh([-30, 0, 0], [30, 0.4, 5]), 'm_hv_parede');
  const paredeLat = cena.addMesh(boxMesh([0, -30, 0], [0.4, 30, 5]), 'm_hv_parede');
  cena.addEntity({ id: 'e_hv_parede_sul', kind: 'wall', name: 'Parede sul', materialIds: ['m_hv_parede'], transform: translate(0, -30, 0), meshRec: paredeLon });
  cena.addEntity({ id: 'e_hv_parede_norte', kind: 'wall', name: 'Parede norte', materialIds: ['m_hv_parede'], transform: translate(0, 29.6, 0), meshRec: paredeLon });
  cena.addEntity({ id: 'e_hv_parede_oeste', kind: 'wall', name: 'Parede oeste', materialIds: ['m_hv_parede'], transform: translate(-30, 0, 0), meshRec: paredeLat });
  cena.addEntity({ id: 'e_hv_parede_leste', kind: 'wall', name: 'Parede leste', materialIds: ['m_hv_parede'], transform: translate(29.6, 0, 0), meshRec: paredeLat });

  // Grelha de colunas 7×5 (base + fuste + capital num único mesh, instanciado)
  const coluna = cena.addMesh(concat([
    cylinderMesh(0.45, 6.1, 24),
    boxMesh([-0.55, -0.55, -3.05], [0.55, 0.55, -2.65]),
    boxMesh([-0.5, -0.5, 2.7], [0.5, 0.5, 3.05]),
  ]), 'm_hv_pedra');
  const xs = [-24, -16, -8, 0, 8, 16, 24];
  const ys = [-24, -12, 0, 12, 24];
  let nCol = 0;
  for (const x of xs) for (const y of ys) {
    nCol += 1;
    cena.addEntity({ id: `e_hv_col_${nCol}`, kind: 'column', name: `Coluna (${x},${y})`, materialIds: ['m_hv_pedra'], transform: translate(x, y, 3.05), meshRec: coluna });
  }

  // Arcos (meia-circunferência R=4) entre colunas vizinhas em X, em cada fileira
  const arco = cena.addMesh(archMesh(4, 0.3, 24, 8), 'm_hv_pedra');
  let nArco = 0;
  for (let i = 0; i < xs.length - 1; i++) {
    const mx = (xs[i] + xs[i + 1]) / 2;
    for (const y of ys) {
      nArco += 1;
      cena.addEntity({ id: `e_hv_arco_${nArco}`, kind: 'arch', name: `Arco (${mx},${y})`, materialIds: ['m_hv_pedra'], transform: translate(mx, y, 6.1), meshRec: arco });
    }
  }

  // Vergas retas entre fileiras (12 m)
  const verga = cena.addMesh(boxMesh([-0.25, -6, 0], [0.25, 6, 0.35]), 'm_hv_pedra');
  let nVerga = 0;
  for (const x of xs) {
    for (let j = 0; j < ys.length - 1; j++) {
      nVerga += 1;
      cena.addEntity({ id: `e_hv_verga_${nVerga}`, kind: 'beam', name: `Verga x=${x}`, materialIds: ['m_hv_pedra'], transform: translate(x, (ys[j] + ys[j + 1]) / 2, 6.1), meshRec: verga });
    }
  }

  // Fachadas de vidro (plano segmentado, dupla face)
  const vidroLeste = cena.addMesh(gridPlane({ origin: [28, -25, 0.5], u: [0, 0, 7], v: [0, 50, 0], segU: 14, segV: 40 }), 'm_hv_vidro');
  const vidroSul = cena.addMesh(gridPlane({ origin: [-25, -27, 0.5], u: [50, 0, 0], v: [0, 0, 7], segU: 40, segV: 14 }), 'm_hv_vidro');
  cena.addEntity({ id: 'e_hv_vidro_leste', kind: 'facade', name: 'Vidro leste 50×7', materialIds: ['m_hv_vidro'], transform: I, meshRec: vidroLeste });
  cena.addEntity({ id: 'e_hv_vidro_sul', kind: 'facade', name: 'Vidro sul 50×7', materialIds: ['m_hv_vidro'], transform: I, meshRec: vidroSul });

  // Esferas metálicas
  const esferaG = cena.addMesh(sphereMesh(1.2, 40, 20), 'm_hv_metal');
  const esferaP = cena.addMesh(sphereMesh(0.8, 32, 16), 'm_hv_metal');
  cena.addEntity({ id: 'e_hv_esfera_g', kind: 'sphere', name: 'Esfera metálica r=1,2', materialIds: ['m_hv_metal'], transform: translate(14, -10, 1.2), meshRec: esferaG });
  cena.addEntity({ id: 'e_hv_esfera_p1', kind: 'sphere', name: 'Esfera metálica r=0,8 (1)', materialIds: ['m_hv_metal'], transform: translate(-14, 10, 0.8), meshRec: esferaP });
  cena.addEntity({ id: 'e_hv_esfera_p2', kind: 'sphere', name: 'Esfera metálica r=0,8 (2)', materialIds: ['m_hv_metal'], transform: translate(14, 14, 0.8), meshRec: esferaP });

  // Treliça metálica suspensa (6 vigas em X + 2 em Y)
  const vigaX = cena.addMesh(boxMesh([-5, -0.06, -0.06], [5, 0.06, 0.06]), 'm_hv_metal');
  const vigaY = cena.addMesh(boxMesh([-0.06, -5, -0.06], [0.06, 5, 0.06]), 'm_hv_metal');
  let nViga = 0;
  for (const y of [-18, -12, -6, 6, 12, 18]) {
    nViga += 1;
    cena.addEntity({ id: `e_hv_viga_x_${nViga}`, kind: 'truss', name: `Viga X y=${y}`, materialIds: ['m_hv_metal'], transform: translate(0, y, 8), meshRec: vigaX });
  }
  for (const x of [-18, 18]) {
    nViga += 1;
    cena.addEntity({ id: `e_hv_viga_y_${nViga}`, kind: 'truss', name: `Viga Y x=${x}`, materialIds: ['m_hv_metal'], transform: translate(x, 0, 8.4), meshRec: vigaY });
  }

  // Escada de acesso (12 degraus idênticos instanciados)
  const degrau = cena.addMesh(boxMesh([-3, 0, 0], [3, 0.35, 0.175]), 'm_hv_pedra');
  for (let i = 0; i < 12; i++) {
    cena.addEntity({ id: `e_hv_degrau_${i + 1}`, kind: 'stair', name: `Degrau ${i + 1}`, materialIds: ['m_hv_pedra'], transform: translate(8, -26 + i * 0.35, i * 0.175), meshRec: degrau });
  }

  // Bancos
  const banco = cena.addMesh(boxMesh([-1, -0.25, 0], [1, 0.25, 0.45]), 'm_hv_pedra');
  const bancos = [[-14, -6], [-14, 6], [-6, 18], [6, 18], [18, -14], [-18, -14]];
  bancos.forEach(([x, y], i) => {
    cena.addEntity({ id: `e_hv_banco_${i + 1}`, kind: 'bench', name: `Banco ${i + 1}`, materialIds: ['m_hv_pedra'], transform: translate(x, y, 0), meshRec: banco });
  });

  // Grades metálicas (12×1,1 em quatro eixos)
  const gradeA = cena.addMesh(gridPlane({ origin: [-6, 0, 0], u: [12, 0, 0], v: [0, 0, 1.1], segU: 24, segV: 4 }), 'm_hv_grade');
  const gradeB = cena.addMesh(gridPlane({ origin: [0, -6, 0], u: [0, 12, 0], v: [0, 0, 1.1], segU: 24, segV: 4 }), 'm_hv_grade');
  cena.addEntity({ id: 'e_hv_grade_sul', kind: 'railing', name: 'Grade sul (y=−20)', materialIds: ['m_hv_grade'], transform: translate(0, -20, 0), meshRec: gradeA });
  cena.addEntity({ id: 'e_hv_grade_norte', kind: 'railing', name: 'Grade norte (y=20)', materialIds: ['m_hv_grade'], transform: translate(0, 20, 0), meshRec: gradeA });
  cena.addEntity({ id: 'e_hv_grade_oeste', kind: 'railing', name: 'Grade oeste (x=−20)', materialIds: ['m_hv_grade'], transform: translate(-20, 0, 0), meshRec: gradeB });
  cena.addEntity({ id: 'e_hv_grade_leste', kind: 'railing', name: 'Grade leste (x=20)', materialIds: ['m_hv_grade'], transform: translate(20, 0, 0), meshRec: gradeB });

  return cena;
}

/** JSON com arrays numéricos em linha única (estilo fixtures); chave/ordem estáveis → determinístico. */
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
  const s = JSON.stringify(v);
  if (s === undefined) throw new Error(`valor undefined na cena (chave inválida): ${String(v)}`);
  return s;
}

// ---------------------------------------------------------------- escrita

mkdirSync(SCENES_DIR, { recursive: true });
for (const cena of [buildPracaV1(), buildPracaHeavy()]) {
  const camera = shotOf(cena.meta.scene);
  const doc = cena.doc(camera);
  const file = path.join(SCENES_DIR, `${cena.meta.scene}.json`);
  writeFileSync(file, `${stringify(doc)}\n`);
  console.log(
    `${cena.meta.scene}: ${doc.reference.triangleCount} triângulos, ${doc.reference.entityCount} entidades, `
    + `${doc.reference.meshCount} malhas distintas → ${path.relative(process.cwd(), file)}`,
  );
}
