// Harness do benchmark da F1.18 — valida cenas/shots e, com `--measure`, mede o sidecar.
//   node tests/render/benchmark/harness.mjs                  # dry-run: valida todas as cenas de reference/scenes/
//   node tests/render/benchmark/harness.mjs --scene <nome>   # valida uma cena (descoberta no diretório, sem hardcode)
//   node tests/render/benchmark/harness.mjs --out <dir>      # diretório de saída (padrão tests/render/out/benchmark/)
//   node tests/render/benchmark/harness.mjs --measure [--bin PATH] [--shot ID] [--baseline]
// Regras: budgets.json é a fonte única dos números de orçamento (BENCHMARK §5.1/§5.4; nunca hardcode);
// constantes de ESPECIFICAÇÃO ficam pinadas aqui, como TOL_* (5 warm-ups + 10 runs de §5.3, S8 4K de
// D-STILL-QUALIDADE, enums de preset/seed). O relatório segue o registro de ambiente de BENCHMARK §5.5
// (GPU/driver/versão/preset/resolução/warm-ups/runs/mediana/p95). Em dry-run o relatório sai marcado
// como exemplo (`kind: "example"`, `dryRun: true`) e é reprodutível byte a byte (`generatedAt` só com
// SOURCE_DATE_EPOCH; sem relógio de parede).
// Saída: <out>/harness-dry-run.json (dry-run) e <out>/run-<gpu>-<cena>-<shot>.json + <out>/report.md
// (medição) — artefatos de run, fora do git — BENCHMARK §6.
import { execFileSync, execSync } from 'node:child_process';
import { accessSync, constants as fsConstants, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blake3Hex } from '../../../packages/model/src/blake3.ts';
import { sceneHashHex } from '../reference/scene-manifest.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const SCENES_DIR = path.join(ROOT, 'tests', 'render', 'reference', 'scenes');
const SHOTS_FILE = path.join(ROOT, 'tests', 'render', 'reference', 'shots.json');
const BUDGETS_FILE = path.join(ROOT, 'tests', 'render', 'benchmark', 'budgets.json');
const DEFAULT_OUT = path.join(ROOT, 'tests', 'render', 'out', 'benchmark');
const BASELINES_DIR = path.join(ROOT, 'tests', 'render', 'benchmark', 'baselines');
/** Alvos Rust de `crates/<crate>/target` não podem ficar no repo (contrato); o build usa o cache do usuário. */
const TARGET_EXTERNO =
  process.env.HESTIA_RENDER_TARGET_DIR ||
  path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'hestia-render-target');
const BIN_CANDIDATES = [
  path.join(TARGET_EXTERNO, 'release', 'hestia-renderer'),
  path.join(ROOT, 'desktop', 'src-tauri', 'target', 'debug', 'hestia-renderer'),
];

// Tolerâncias da validação de shots (regra documentada em reference/shots.json → conventions.spec).
const TOL_GRAUS = 0.5;
const TOL_METROS = 0.05;
const TOL_DIST_M = 0.1;
const TOL_POSE_M = 1e-6;
const PRESETS = new Set(['draft', 'medium', 'high', 'ultra', 'capture']);
const MAX_SEED = 4294967295;
// Constantes de especificação (não são orçamento): BENCHMARK §5.3 e D-STILL-QUALIDADE.
const MEDICAO_PIN = { warmup: 5, runs: 10 };
const REQUISITOS_SHOT = {
  'REF-praca-heavy/S8-hero': { width: 3840, height: 2160, motivo: 'S8 herói 4K (D-STILL-QUALIDADE)' },
};

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

if (flag('--help') || flag('-h')) {
  console.log('Uso: node tests/render/benchmark/harness.mjs [--scene <nome>] [--out <dir>] [--measure] [--bin <path>] [--shot <id>] [--baseline]');
  console.log('Dry-run (padrão): valida cenas/shots e grava relatório de exemplo.');
  console.log('--measure: roda o sidecar headless (5 warm-ups + 10 runs) e grava run-*.json + report.md.');
  console.log('--bin: binário do sidecar (padrão: crates/render/target/release/hestia-renderer ou desktop/src-tauri/target/debug/hestia-renderer).');
  console.log('--shot: mede só o shot indicado (repetível/com vírgula). --baseline: grava baselines/<gpu>.json.');
  process.exit(0);
}
const SO_MEDIR = flag('--measure');
const SO_BASELINE = flag('--baseline');
const FILTRO = opt('--scene');
const SHOT_FILTRO = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] !== '--shot') continue;
  const valor = args[i + 1];
  if (!valor || valor.startsWith('--')) {
    console.error('erro: --shot exige um ID (ex.: S1-frontal)');
    process.exit(2);
  }
  SHOT_FILTRO.push(...valor.split(',').map((s) => s.trim()).filter(Boolean));
}
const OUT_DIR = path.resolve(opt('--out') ?? DEFAULT_OUT);
const BIN_ARG = opt('--bin');

// ---------------------------------------------------------------- leitura (nunca hardcode de números)

const erros = [];
const avisos = [];

function lerJson(file, rotulo) {
  if (!existsSync(file)) { erros.push(`${rotulo}: arquivo não encontrado (${file})`); return null; }
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (e) { erros.push(`${rotulo}: JSON inválido — ${e.message}`); return null; }
}

const budgets = lerJson(BUDGETS_FILE, 'budgets.json');
if (budgets) {
  if (!budgets.preview?.['1080p']) erros.push('budgets.json: seção preview["1080p"] ausente');
  if (!budgets.passesMs1080p) erros.push('budgets.json: seção passesMs1080p ausente');
  else {
    const p = budgets.passesMs1080p;
    const soma = ['gbufferCulling', 'shadowsCsm4', 'directLightingMaterials', 'ambientIblSsao', 'skyAtmosphere', 'postExposureTonemapBloom', 'uiCompositionSubmit']
      .reduce((s, k) => s + (p[k] ?? NaN), 0);
    if (Number.isFinite(soma) && p.totalPreview != null && Math.abs(soma - p.totalPreview) > 1e-9) {
      avisos.push(`budgets.json: soma dos passes (${soma}) difere de totalPreview (${p.totalPreview})`);
    }
  }
}

const shotsDoc = lerJson(SHOTS_FILE, 'shots.json');
// O sidecar headless usa `RenderSettings::default()` (preview balanced); o preset do shot é
// registrado à parte porque o frame graph da F1 não aplica preset de captura.
const PRESET_MEDIDO = shotsDoc?.defaults?.measurement?.previewPreset ?? null;

// ---------------------------------------------------------------- validação de cena

function dentroDe(p, b) {
  for (let k = 0; k < 3; k++) if (p[k] < b.min[k] - 1e-9 || p[k] > b.max[k] + 1e-9) return false;
  return true;
}

/** Recalcula o hash HSM1+BLAKE3 de uma malha inline e compara com o declarado. */
function recalcularHash(m) {
  const flags = (m.normals ? 1 : 0) | (m.uvs ? 2 : 0) | (m.groups?.length ? 4 : 0);
  const grupos = m.groups ?? [];
  const groupBytes = grupos.map((g) => {
    const id = Buffer.from(g.materialId, 'utf8');
    return { g, id, pad: (4 - ((10 + id.length) % 4)) % 4 };
  });
  const size = 4 + 7 * 4 + m.positions.length * 4 + (m.normals ? m.normals.length * 4 : 0)
    + (m.uvs ? m.uvs.length * 4 : 0) + m.indices.length * 4
    + groupBytes.reduce((s, x) => s + 10 + x.id.length + x.pad, 0);
  const buf = Buffer.alloc(size);
  let o = 0;
  buf.write('HSM1', o); o += 4;
  const u32 = (v) => { buf.writeUInt32LE(v >>> 0, o); o += 4; };
  u32(1); u32(m.vertexCount); u32(m.indexCount); u32(flags); u32(grupos.length); u32(0); u32(0);
  for (const v of m.positions) { buf.writeFloatLE(v, o); o += 4; }
  if (m.normals) for (const v of m.normals) { buf.writeFloatLE(v, o); o += 4; }
  if (m.uvs) for (const v of m.uvs) { buf.writeFloatLE(v, o); o += 4; }
  for (const v of m.indices) { buf.writeUInt32LE(v, o); o += 4; }
  for (const { g, id, pad } of groupBytes) {
    buf.writeUInt32LE(g.start, o); o += 4;
    buf.writeUInt32LE(g.count, o); o += 4;
    buf.writeUInt16LE(id.length, o); o += 2;
    id.copy(buf, o); o += id.length; o += pad;
  }
  return `blake3:${blake3Hex(buf)}`;
}

function validarCena(doc, arquivo) {
  const errs = [], warns = [];
  const push = (m) => errs.push(`[${path.basename(arquivo)}] ${m}`);
  if (doc.t !== 'scene.snapshot') push(`t = ${doc.t}; esperado scene.snapshot`);
  const s = doc.snapshot;
  if (!s || s.contract !== 'render-scene/1.2') { push('snapshot.contract != render-scene/1.2'); return { errs, warns, ref: doc.reference }; }
  const ref = doc.reference;
  if (!ref?.scene) push('reference.scene ausente');
  if (!(ref?.sceneVersion >= 1)) push('reference.sceneVersion < 1');

  const ids = new Set(), mats = new Set(s.materials.map((m) => m.id)), texs = new Set((s.textures ?? []).map((t) => t.id));
  if (mats.size !== s.materials.length) push('ids de material duplicados');
  if (texs.size !== (s.textures ?? []).length) push('ids de textura duplicados');

  const hashesInline = new Map();
  let tris = 0;
  for (const e of s.entities) {
    if (ids.has(e.id)) push(`id de entidade duplicado: ${e.id}`);
    ids.add(e.id);
    if (!Array.isArray(e.transform) || e.transform.length !== 16 || e.transform.some((x) => !Number.isFinite(x))) {
      push(`${e.id}: transform com 16 números finitos exigidos`);
      continue;
    }
    if (!e.mesh) continue;
    if (!/^blake3:[0-9a-f]{64}$/.test(e.mesh.hash ?? '')) { push(`${e.id}: mesh.hash fora do formato blake3:<64 hex>`); continue; }
    if (e.mesh.shared) {
      if (!hashesInline.has(e.mesh.hash)) push(`${e.id}: mesh.shared referencia hash inexistente (${e.mesh.hash})`);
      tris += (hashesInline.get(e.mesh.hash)?.indexCount ?? 0) / 3;
      continue;
    }
    const m = e.mesh;
    const vc = m.positions.length / 3;
    if (m.topology !== 'triangles') push(`${e.id}: topology != triangles`);
    if (m.vertexCount !== vc) push(`${e.id}: vertexCount ${m.vertexCount} != positions ${vc}`);
    if (m.indexCount !== m.indices.length) push(`${e.id}: indexCount ${m.indexCount} != indices ${m.indices.length}`);
    if (m.indices.some((i) => !Number.isInteger(i) || i < 0 || i >= vc)) push(`${e.id}: índice fora de [0, vertexCount)`);
    if (m.normals && m.normals.length !== 3 * vc) push(`${e.id}: normals com tamanho errado`);
    if (m.uvs && m.uvs.length !== 2 * vc) push(`${e.id}: uvs com tamanho errado`);
    if (m.groups?.length) {
      let pos = 0;
      for (const g of m.groups) {
        if (g.start !== pos) push(`${e.id}: grupos não contíguos em ${g.start} (esperado ${pos})`);
        pos = g.start + g.count;
        if (!mats.has(g.materialId)) push(`${e.id}: grupo referencia material inexistente ${g.materialId}`);
      }
      if (pos !== m.indices.length) push(`${e.id}: grupos não cobrem [0, indexCount)`);
    }
    for (let k = 0; k < vc; k++) {
      const p = [m.positions[3 * k], m.positions[3 * k + 1], m.positions[3 * k + 2]];
      const a = m.aabb;
      if (a && (p[0] < a[0] - 1e-4 || p[1] < a[1] - 1e-4 || p[2] < a[2] - 1e-4 || p[0] > a[3] + 1e-4 || p[1] > a[4] + 1e-4 || p[2] > a[5] + 1e-4)) {
        push(`${e.id}: aabb não contém o vértice ${k}`); break;
      }
    }
    if (recalcularHash(m) !== m.hash) push(`${e.id}: hash de malha não bate com a codificação HSM1 (CONTRATO-CENA §5.1)`);
    hashesInline.set(m.hash, m);
    tris += m.indexCount / 3;
  }
  for (const e of s.entities) if (e.materialIds) for (const id of e.materialIds) if (!mats.has(id)) push(`${e.id}: materialIds com material inexistente ${id}`);

  if (ref?.triangleCount != null && ref.triangleCount !== tris) push(`reference.triangleCount ${ref.triangleCount} != recalculado ${tris}`);
  if (ref?.entityCount != null && ref.entityCount !== s.entities.length) push('reference.entityCount diverge');
  if (ref?.meshCount == null) push('reference.meshCount ausente');
  else if (ref.meshCount !== hashesInline.size) push(`reference.meshCount ${ref.meshCount} != malhas inline recalculadas ${hashesInline.size}`);

  // sceneHash (HSC1/SHA-256, CONTRATO-CENA §5.3): recomputado pelo mesmo porte do render-core.
  const declared = s.sceneHash;
  let hashCalculado = null;
  try { hashCalculado = sceneHashHex(s); } catch { hashCalculado = null; }
  if (declared?.algo !== 'sha256') push(`snapshot.sceneHash.algo = ${declared?.algo}; esperado sha256`);
  if (!/^[0-9a-f]{64}$/.test(declared?.value ?? '')) push('snapshot.sceneHash.value fora do formato (64 hex minúsculos)');
  else if (declared.value === '0'.repeat(64)) push('snapshot.sceneHash zerado: não pina conteúdo (CONTRATO-CENA §5.3)');
  else if (!hashCalculado) push('snapshot.sceneHash não conferível: snapshot estruturalmente inválido para o manifesto HSC1');
  else if (declared.value !== hashCalculado) push(`snapshot.sceneHash ${declared.value.slice(0, 8)}… não bate com o manifesto HSC1 (${hashCalculado.slice(0, 8)}…)`);

  const cam = s.camera;
  if (!cam || cam.projection !== 'perspective' || !(cam.near > 0) || !(cam.near < cam.far) || !(cam.fovY > 0 && cam.fovY < Math.PI)) {
    push('snapshot.camera inválida (perspective, 0 < near < far, 0 < fovY < π)');
  } else if (cam.position.x === cam.target.x && cam.position.y === cam.target.y && cam.position.z === cam.target.z) {
    push('snapshot.camera: position == target');
  } else if (ref?.cameraBounds && !dentroDe([cam.position.x, cam.position.y, cam.position.z], ref.cameraBounds)) {
    push(`snapshot.camera.position (${cam.position.x}, ${cam.position.y}, ${cam.position.z}) fora de reference.cameraBounds`);
  }
  return { errs, warns, ref, tris, entities: s.entities.length, meshes: hashesInline.size };
}

// ---------------------------------------------------------------- validação de shots

function yawPitchDe(pos, target) {
  const dx = target[0] - pos[0], dy = target[1] - pos[1], dz = target[2] - pos[2];
  const h = Math.hypot(dx, dy);
  return {
    yawDeg: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360,
    pitchDeg: (Math.atan2(dz, h) * 180) / Math.PI,
    distanceM: Math.hypot(dx, dy, dz),
    eyeHeightM: pos[2],
  };
}

function validarShots(bloco, cenaDoc) {
  const errs = [];
  const push = (m) => errs.push(`[shots.json:${bloco.scene}] ${m}`);
  const bounds = cenaDoc?.reference?.cameraBounds;
  if (!bounds) { push('cena de referência sem reference.cameraBounds'); return { errs, linhas: [] }; }
  if (!Array.isArray(bloco.shots) || !bloco.shots.length) { push('cena sem nenhum shot (BENCHMARK §6 exige cobertura de todas as cenas)'); return { errs, linhas: [] }; }

  // O gerador deriva a câmera do snapshot do primeiro shot da cena: aqui a fonte dupla é conferida.
  const camSnap = cenaDoc.snapshot?.camera;
  const primeira = bloco.shots[0].camera;
  const defs = shotsDoc?.defaults ?? {};
  if (camSnap && primeira) {
    const alvo = {
      pos: primeira.pos, target: primeira.target,
      fovY: ((primeira.fovYDeg ?? defs.fovYDeg) * Math.PI) / 180,
      near: primeira.near ?? defs.near, far: primeira.far ?? defs.far,
    };
    const posSnap = [camSnap.position?.x, camSnap.position?.y, camSnap.position?.z];
    const tgtSnap = [camSnap.target?.x, camSnap.target?.y, camSnap.target?.z];
    if (posSnap.some((v, i) => !(Math.abs(v - alvo.pos[i]) <= TOL_POSE_M))) push(`snapshot.camera.position difere do primeiro shot ${bloco.shots[0].id}`);
    if (tgtSnap.some((v, i) => !(Math.abs(v - alvo.target[i]) <= TOL_POSE_M))) push(`snapshot.camera.target difere do primeiro shot ${bloco.shots[0].id}`);
    if (!(Math.abs(camSnap.fovY - alvo.fovY) <= TOL_POSE_M)) push(`snapshot.camera.fovY ${camSnap.fovY} != fovYDeg·π/180 (${alvo.fovY}) do primeiro shot`);
    if (!(Math.abs(camSnap.near - alvo.near) <= TOL_POSE_M) || !(Math.abs(camSnap.far - alvo.far) <= TOL_POSE_M)) {
      push(`snapshot.camera.near/far (${camSnap.near}/${camSnap.far}) diferem do primeiro shot (${alvo.near}/${alvo.far})`);
    }
  }
  const vistos = new Set(), caseVistos = new Set();
  const linhas = [];
  for (const sh of bloco.shots) {
    if (vistos.has(sh.id)) push(`shot id duplicado: ${sh.id}`);
    vistos.add(sh.id);
    if (caseVistos.has(sh.caseId)) push(`caseId duplicado: ${sh.caseId}`);
    caseVistos.add(sh.caseId);
    const casoEsperado = `${bloco.scene}@${bloco.sceneVersion}/${sh.id}`;
    if (typeof sh.caseId !== 'string' || !sh.caseId) push(`${sh.id}: caseId ausente`);
    else if (sh.caseId !== casoEsperado) {
      push(`${sh.id}: caseId "${sh.caseId}" != "${casoEsperado}" (BENCHMARK Anexo A: <cena>@<sceneVersion>/<shot>)`);
    }
    const cam = sh.camera, spec = sh.spec ?? {};
    const nums = [...(cam?.pos ?? []), ...(cam?.target ?? [])];
    if (nums.length !== 6 || nums.some((x) => !Number.isFinite(x))) { push(`${sh.id}: camera.pos/target com 3 números finitos cada`); continue; }
    if (!dentroDe(cam.pos, bounds)) push(`${sh.id}: camera fora de cameraBounds (${cam.pos.join(', ')})`);
    if (cam.pos.every((v, i) => v === cam.target[i])) push(`${sh.id}: pos == target`);
    if (!(cam.near > 0) || !(cam.near < cam.far) || !(cam.fovYDeg > 0 && cam.fovYDeg < 180)) push(`${sh.id}: near/far/fovYDeg inválidos`);
    const res = sh.resolution ?? {};
    if (!(res.width >= 1) || !(res.height >= 1)) push(`${sh.id}: resolution inválida`);
    const req = REQUISITOS_SHOT[`${bloco.scene}/${sh.id}`];
    if (req && (res.width !== req.width || res.height !== req.height)) {
      push(`${sh.id}: resolução ${res.width}×${res.height} != ${req.width}×${req.height} — ${req.motivo}`);
    }
    if (!PRESETS.has(sh.preset)) push(`${sh.id}: preset "${sh.preset}" fora do enum (SCHEMAS §3)`);
    if (!Number.isInteger(sh.seed) || sh.seed < 0 || sh.seed > MAX_SEED) push(`${sh.id}: seed fora de [0, 2³²−1]`);
    const d = yawPitchDe(cam.pos, cam.target);
    if (spec.yawDeg != null) {
      const dy = Math.abs(((d.yawDeg - spec.yawDeg + 540) % 360) - 180);
      if (dy > TOL_GRAUS) push(`${sh.id}: yaw derivado ${d.yawDeg.toFixed(2)}° difere do spec ${spec.yawDeg}° (> ${TOL_GRAUS}°)`);
    }
    if (spec.pitchDeg != null && Math.abs(d.pitchDeg - spec.pitchDeg) > TOL_GRAUS) {
      push(`${sh.id}: pitch derivado ${d.pitchDeg.toFixed(2)}° difere do spec ${spec.pitchDeg}° (> ${TOL_GRAUS}°)`);
    }
    if (spec.eyeHeightM != null && Math.abs(d.eyeHeightM - spec.eyeHeightM) > TOL_METROS) {
      push(`${sh.id}: olho derivado ${d.eyeHeightM.toFixed(3)} m difere do spec ${spec.eyeHeightM} m (> ${TOL_METROS} m)`);
    }
    if (spec.distanceM != null && Math.abs(d.distanceM - spec.distanceM) > TOL_DIST_M) {
      push(`${sh.id}: distância derivada ${d.distanceM.toFixed(3)} m difere do spec ${spec.distanceM} m (> ${TOL_DIST_M} m)`);
    }
    linhas.push({
      scene: bloco.scene, shot: sh.id, caseId: sh.caseId,
      resolution: `${res.width}×${res.height}`, preset: sh.preset, seed: sh.seed,
      camera: { pos: cam.pos, target: cam.target },
      derived: { yawDeg: +d.yawDeg.toFixed(3), pitchDeg: +d.pitchDeg.toFixed(3), distanceM: +d.distanceM.toFixed(3), eyeHeightM: +d.eyeHeightM.toFixed(3) },
      cameraInBounds: dentroDe(cam.pos, bounds),
    });
  }
  return { errs, linhas };
}

// ---------------------------------------------------------------- descoberta das cenas (sem nomes fixos)

const cenasArquivos = existsSync(SCENES_DIR) ? readdirSync(SCENES_DIR).filter((f) => f.endsWith('.json')).sort() : [];
if (!cenasArquivos.length) erros.push(`nenhuma cena em ${SCENES_DIR}`);
if (FILTRO && !cenasArquivos.includes(`${FILTRO}.json`)) erros.push(`--scene ${FILTRO}: não existe em scenes/ (disponíveis: ${cenasArquivos.join(', ')})`);

const cenas = [];
const porNome = new Map();
for (const arquivo of cenasArquivos) {
  const nome = arquivo.replace(/\.json$/, '');
  if (FILTRO && nome !== FILTRO) continue;
  const doc = lerJson(path.join(SCENES_DIR, arquivo), `scenes/${arquivo}`);
  if (!doc) continue;
  const v = validarCena(doc, path.join(SCENES_DIR, arquivo));
  erros.push(...v.errs);
  avisos.push(...v.warns);
  const entrada = { scene: nome, sceneVersion: doc.reference?.sceneVersion ?? null, file: `scenes/${arquivo}`, triangleCount: v.tris ?? null, entityCount: v.entities ?? null, meshCount: v.meshes ?? null, cameraBounds: doc.reference?.cameraBounds ?? null, validation: { errors: v.errs.length, warnings: v.warns.length } };
  cenas.push(entrada);
  porNome.set(nome, doc);
}
const nomes = cenas.map((c) => c.scene);
if (new Set(nomes).size !== nomes.length) erros.push('reference.scene duplicado entre arquivos de scenes/');

const shotLinhas = [];
if (shotsDoc) {
  if (!Array.isArray(shotsDoc.scenes)) erros.push('shots.json: campo scenes[] ausente');
  else {
    const cenasComShot = new Set(shotsDoc.scenes.map((b) => b.scene));
    for (const arquivo of cenasArquivos) {
      const nome = arquivo.replace(/\.json$/, '');
      if (!cenasComShot.has(nome)) erros.push(`shots.json: cena "${nome}" de scenes/ não tem bloco de shots (cena sem shot)`);
    }
    const idsTodos = new Set(), caseTodos = new Set();
    for (const bloco of shotsDoc.scenes) {
      if (FILTRO && bloco.scene !== FILTRO) continue; // em modo filtrado, valida só os shots da cena escolhida
      const docCena = porNome.get(bloco.scene);
      if (!docCena) { erros.push(`shots.json: cena "${bloco.scene}" sem arquivo correspondente em scenes/`); continue; }
      if (bloco.sceneVersion !== docCena.reference?.sceneVersion) erros.push(`shots.json: sceneVersion de ${bloco.scene} não casa com a cena`);
      const arquivoCena = path.join(SCENES_DIR, path.basename(bloco.file ?? ''));
      if (!existsSync(arquivoCena)) erros.push(`shots.json: file inexistente para ${bloco.scene} (${bloco.file})`);
      else if (docCena.reference?.scene !== bloco.scene) erros.push(`shots.json: ${bloco.file} declara cena diferente`);
      const v = validarShots(bloco, docCena);
      erros.push(...v.errs);
      shotLinhas.push(...v.linhas);
      for (const sh of bloco.shots ?? []) {
        if (idsTodos.has(sh.id)) erros.push(`shots.json: id "${sh.id}" repetido entre cenas`);
        idsTodos.add(sh.id);
        if (caseTodos.has(sh.caseId)) erros.push(`shots.json: caseId "${sh.caseId}" repetido`);
        caseTodos.add(sh.caseId);
      }
    }
  }
}
{
  const def = shotsDoc?.defaults;
  if (!def) erros.push('shots.json: defaults ausente (preset/seed/medição, BENCHMARK §3.2/§5.3)');
  else {
    if (!PRESETS.has(def.preset)) erros.push(`shots.json: defaults.preset "${def.preset}" fora do enum (SCHEMAS §3)`);
    const m = def.measurement;
    if (!m) erros.push('shots.json: defaults.measurement ausente (warm-up/runs, BENCHMARK §5.3)');
    else if (m.warmup !== MEDICAO_PIN.warmup || m.runs !== MEDICAO_PIN.runs) {
      erros.push(`shots.json: measurement ${m.warmup}+${m.runs} != ${MEDICAO_PIN.warmup}+${MEDICAO_PIN.runs} (pinado por BENCHMARK §5.3)`);
    }
  }
}

// ---------------------------------------------------------------- relatório (§5.5)

let gitRev = null;
try { gitRev = execSync('git rev-parse --short HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* git indisponível no ambiente */ }

// ---------------------------------------------------------------- medição real (F1.18b)

function mediana(valores) {
  const s = [...valores].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

function p95(valores) {
  const s = [...valores].sort((a, b) => a - b);
  return s[Math.ceil(s.length * 0.95) - 1];
}

function slugGpu(nome) {
  return nome.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'gpu-desconhecida';
}

/** Caminho relativo ao repo quando dentro dele; absoluto quando `--out` aponta para fora. */
function visivel(caminho) {
  const rel = path.relative(ROOT, caminho);
  return rel.startsWith('..') ? caminho : rel;
}

function dataDeGeracao() {
  const epoch = process.env.SOURCE_DATE_EPOCH;
  return /^\d+$/.test(epoch ?? '') ? new Date(Number(epoch) * 1000).toISOString() : new Date().toISOString();
}

function resolverBinario() {
  if (BIN_ARG) {
    const absoluto = path.resolve(BIN_ARG);
    if (!existsSync(absoluto)) throw new Error(`--bin ${BIN_ARG}: arquivo não encontrado`);
    try { accessSync(absoluto, fsConstants.X_OK); } catch { throw new Error(`--bin ${BIN_ARG}: sem permissão de execução`); }
    return absoluto;
  }
  for (const candidato of BIN_CANDIDATES) {
    if (existsSync(candidato)) {
      try { accessSync(candidato, fsConstants.X_OK); return candidato; } catch { /* tenta o próximo */ }
    }
  }
  throw new Error(`sidecar não encontrado; compile (cargo build -p render-service --release) ou passe --bin PATH (candidatos: ${BIN_CANDIDATES.join(', ')})`);
}

/** Cópia descartável da cena com a câmera do shot (as cenas versionadas não mudam). */
function cenaDoShot(cenaDoc, shot, destino) {
  const copia = structuredClone(cenaDoc);
  const cam = shot.camera;
  copia.snapshot.camera = {
    projection: 'perspective',
    position: { x: cam.pos[0], y: cam.pos[1], z: cam.pos[2] },
    target: { x: cam.target[0], y: cam.target[1], z: cam.target[2] },
    up: { x: 0, y: 0, z: 1 },
    fovY: (cam.fovYDeg * Math.PI) / 180,
    orthoHeight: 0,
    near: cam.near,
    far: cam.far,
  };
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(destino, `${JSON.stringify(copia)}\n`);
  return destino;
}

function lerBenchResult(stdout) {
  for (const linha of stdout.split(/\r?\n/).reverse()) {
    const texto = linha.trim();
    if (!texto.startsWith('{')) continue;
    try {
      const valor = JSON.parse(texto);
      if (valor.t === 'bench.result') return valor;
    } catch { /* linha de log que começa com { */ }
  }
  throw new Error('stdout do sidecar sem linha {"t":"bench.result"}');
}

function medirShot(bin, bloco, cenaDoc, shot) {
  const { width, height } = shot.resolution;
  const arquivoCena = cenaDoShot(cenaDoc, shot, path.join(OUT_DIR, 'scenes', `bench-${bloco.scene}-${shot.id}.json`));
  const argsBin = ['--bench', '--scene-file', arquivoCena, '--bench-size', `${width}x${height}`];
  let stdout;
  try {
    stdout = execFileSync(bin, argsBin, { encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    const detalhe = `${error.stderr ?? ''}`.trim() || `${error.message}`;
    throw new Error(`sidecar falhou (${error.status ?? 'sem exit'}): ${detalhe}`);
  }
  const bruto = lerBenchResult(stdout);
  if (bruto.width !== width || bruto.height !== height) {
    throw new Error(`bench.result ${bruto.width}×${bruto.height} != shot ${width}×${height}`);
  }
  if (!Array.isArray(bruto.framesMs) || bruto.framesMs.length !== MEDICAO_PIN.runs) {
    throw new Error(`bench.result.framesMs tem ${bruto.framesMs?.length ?? '?'} amostras; esperado ${MEDICAO_PIN.runs}`);
  }
  if (bruto.framesMs.some((ms) => !Number.isFinite(ms) || ms <= 0)) throw new Error('bench.result.framesMs com valor não finito/não positivo');
  if (bruto.warmup !== MEDICAO_PIN.warmup || bruto.runs !== MEDICAO_PIN.runs) {
    throw new Error(`bench.result ${bruto.warmup}+${bruto.runs} != ${MEDICAO_PIN.warmup}+${MEDICAO_PIN.runs}`);
  }
  const framesMs = bruto.framesMs.map((ms) => +Number(ms).toFixed(3));
  const medianMs = mediana(framesMs);
  const p95Ms = p95(framesMs);
  return { bruto, framesMs, medianMs, p95Ms, fps: 1000 / medianMs, sceneFile: path.relative(ROOT, arquivoCena) };
}

function avaliarOrcamento(width, height, p95Ms, fps) {
  const gate = budgets?.preview?.['1080p'] ?? {};
  const gated = width === 1920 && height === 1080;
  if (!gated) return { gated: false, pass: true, reasons: [`${width}×${height} fora do portão de preview 1080p`] };
  const reasons = [];
  if (!(p95Ms <= gate.frameMsP95Worst)) reasons.push(`p95 ${p95Ms.toFixed(2)} ms > ${gate.frameMsP95Worst} ms`);
  if (!(fps >= gate.fpsGate)) reasons.push(`fps ${fps.toFixed(1)} < ${gate.fpsGate}`);
  return { gated, pass: reasons.length === 0, reasons };
}

function escreverRelatorio(medicoes, errosMedicao, binario) {
  const primeira = medicoes.find((m) => m.ok)?.bruto;
  const ad = primeira?.adapter ?? {};
  const gate = budgets?.preview?.['1080p'] ?? {};
  const linhas = [];
  linhas.push('# Benchmark de render — medição real (F1.18b)', '');
  linhas.push(`Gerado em: ${dataDeGeracao()}`, '');
  linhas.push('## Ambiente (BENCHMARK §5.5)', '');
  linhas.push('| Campo | Valor |', '|---|---|');
  linhas.push(`| GPU | ${ad.name ?? 'n/a'} |`);
  linhas.push(`| Driver | ${ad.driver ?? 'n/a'}${ad.driverInfo ? ` (${ad.driverInfo})` : ''} |`);
  linhas.push(`| Backend / tipo | ${ad.backend ?? 'n/a'} / ${ad.deviceType ?? 'n/a'}${ad.software ? ' (software)' : ''} |`);
  linhas.push(`| SO | ${os.type()} ${os.release()} ${os.arch()} |`);
  linhas.push(`| CPU | ${os.cpus()[0]?.model ?? 'n/a'} |`);
  linhas.push(`| Versão do sidecar | ${primeira?.version ?? 'n/a'} |`);
  linhas.push(`| gitRev | ${gitRev ?? 'n/a'} |`);
  linhas.push(`| Carga (loadavg 1/5/15 min) | ${os.loadavg().map((v) => v.toFixed(2)).join(' / ')} |`);
  linhas.push(`| Binário | ${visivel(binario)} |`);
  linhas.push(`| Warm-ups + runs | ${MEDICAO_PIN.warmup} + ${MEDICAO_PIN.runs} |`);
  linhas.push('', '## Resultados', '');
  linhas.push('| Cena | Shot | Resolução | Preset (shot / settings) | Mediana ms | p95 ms | fps | Portão 1080p | Status |', '|---|---|---|---|---:|---:|---:|---|---|');
  for (const m of medicoes) {
    if (!m.ok) {
      linhas.push(`| ${m.scene} | ${m.shot} | — | — | — | — | — | — | ERRO: ${m.erro.replace(/\|/g, '/')} |`);
      continue;
    }
    const status = m.evaluation.gated ? (m.evaluation.pass ? 'ok' : 'FALHA') : 'n/a';
    linhas.push(`| ${m.scene} | ${m.shot} | ${m.width}×${m.height} | ${m.preset} / ${PRESET_MEDIDO ?? 'n/a'} | ${m.medianMs.toFixed(2)} | ${m.p95Ms.toFixed(2)} | ${m.fps.toFixed(1)} | ${m.evaluation.gated ? 'sim' : 'não'} | ${status} |`);
  }
  linhas.push('', '## Comparação com `budgets.json` (fonte única)', '');
  linhas.push(`- Preview 1080p: p95 ≤ ${gate.frameMsP95Worst} ms e fps ≥ ${gate.fpsGate} (alvo ${gate.fpsTarget} fps / ${gate.frameMsP95Target} ms).`);
  linhas.push(`- Arquivo: \`tests/render/benchmark/budgets.json\` (version ${budgets?.version ?? '?'}); nenhum número de orçamento é hardcoded aqui.`);
  const gated = medicoes.filter((m) => m.ok && m.evaluation.gated);
  const falhas = gated.filter((m) => !m.evaluation.pass);
  linhas.push(`- Shots 1080p medidos: ${gated.length}; falhas: ${falhas.length}.`);
  for (const f of falhas) linhas.push(`  - ${f.scene}/${f.shot}: ${f.evaluation.reasons.join('; ')}`);
  if (errosMedicao.length) {
    linhas.push('', '## Erros de medição', '');
    for (const e of errosMedicao) linhas.push(`- ${e.scene}/${e.shot}: ${e.erro}`);
  }
  linhas.push('', '## Artefatos', '');
  for (const m of medicoes.filter((x) => x.ok)) linhas.push(`- \`${visivel(m.arquivoRun)}\``);
  linhas.push(`- \`${visivel(path.join(OUT_DIR, 'report.md'))}\` (este relatório; fora do git).`, '');
  const texto = `${linhas.join('\n')}\n`;
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, 'report.md'), texto);
  return texto;
}

function gravarBaseline(medicoes, binario) {
  const validos = medicoes.filter((m) => m.ok);
  const primeiro = validos[0];
  if (!primeiro) throw new Error('nenhuma medição válida para gravar baseline');
  const ad = primeiro.bruto.adapter;
  const slug = slugGpu(ad.name);
  const shots = medicoes
    .filter((m) => m.ok && m.evaluation.gated)
    .map((m) => ({
      scene: m.scene, sceneVersion: m.sceneVersion, shot: m.shot, caseId: m.caseId,
      resolution: `${m.width}×${m.height}`, preset: m.preset, settingsPreset: PRESET_MEDIDO, seed: m.seed,
      warmup: MEDICAO_PIN.warmup, runs: MEDICAO_PIN.runs,
      framesMs: m.framesMs, medianMs: +m.medianMs.toFixed(3), p95Ms: +m.p95Ms.toFixed(3), fps: +m.fps.toFixed(2),
      evaluation: m.evaluation,
    }));
  const baseline = {
    version: 1,
    kind: 'baseline',
    source: 'node tests/render/benchmark/harness.mjs --measure --baseline (F1.18b)',
    note: 'Baseline por GPU (BENCHMARK §5.5); números de orçamento vêm de budgets.json, não deste arquivo. Só shots 1080p entram no baseline de preview.',
    generatedAt: dataDeGeracao(),
    environment: {
      gpu: ad.name, driver: ad.driver, driverInfo: ad.driverInfo, backend: ad.backend, deviceType: ad.deviceType, software: ad.software,
      version: primeiro.bruto.version, os: `${os.type()} ${os.release()}`, arch: os.arch(), kernel: os.release(),
      cpu: os.cpus()[0]?.model ?? null, loadAverage: os.loadavg().map((v) => +v.toFixed(2)), gitRev, binary: visivel(binario),
    },
    budgets: { file: 'tests/render/benchmark/budgets.json', version: budgets?.version ?? null, preview1080p: budgets?.preview?.['1080p'] ?? null },
    shots,
    evaluation: { pass: shots.every((s) => s.evaluation.pass), gated: shots.length },
  };
  mkdirSync(BASELINES_DIR, { recursive: true });
  const destino = path.join(BASELINES_DIR, `${slug}.json`);
  writeFileSync(destino, `${JSON.stringify(baseline, null, 2)}\n`);
  return destino;
}

function medirTudo() {
  let binario;
  try {
    binario = resolverBinario();
  } catch (error) {
    console.error(`erro: ${error.message}`);
    return 1;
  }
  if (!shotsDoc?.scenes) {
    console.error('erro: shots.json sem scenes[]; nada a medir');
    return 1;
  }
  const medicoes = [];
  const errosMedicao = [];
  for (const bloco of shotsDoc.scenes) {
    if (FILTRO && bloco.scene !== FILTRO) continue;
    const cenaDoc = porNome.get(bloco.scene);
    if (!cenaDoc) continue;
    for (const shot of bloco.shots ?? []) {
      if (SHOT_FILTRO.length && !SHOT_FILTRO.includes(shot.id)) continue;
      const { width, height } = shot.resolution;
      try {
        const medido = medirShot(binario, bloco, cenaDoc, shot);
        const evaluation = avaliarOrcamento(width, height, medido.p95Ms, medido.fps);
        const ad = medido.bruto.adapter;
        const slug = slugGpu(ad.name);
        const arquivoRun = path.join(OUT_DIR, `run-${slug}-${bloco.scene}-${shot.id}.json`);
        const registro = {
          kind: 'run', t: 'bench.run', dryRun: false, measured: true,
          generatedAt: dataDeGeracao(),
          harness: { file: 'tests/render/benchmark/harness.mjs', mode: 'measure', command: `hestia-renderer --bench --scene-file <cena-do-shot> --bench-size ${width}x${height}` },
          case: {
            scene: bloco.scene, sceneVersion: bloco.sceneVersion, shot: shot.id, caseId: shot.caseId,
            preset: shot.preset, seed: shot.seed, resolution: { width, height }, sceneFile: medido.sceneFile,
          },
          environment: {
            gpu: ad.name, driver: ad.driver, driverInfo: ad.driverInfo, backend: ad.backend, deviceType: ad.deviceType, software: ad.software,
            version: medido.bruto.version, os: os.type(), osRelease: os.release(), arch: os.arch(), kernel: os.release(),
            cpu: os.cpus()[0]?.model ?? null, loadAverage: os.loadavg().map((v) => +v.toFixed(2)), gitRev, binary: visivel(binario),
          },
          measurement: {
            warmup: medido.bruto.warmup, runs: medido.bruto.runs,
            framesMs: medido.framesMs, medianMs: +medido.medianMs.toFixed(3), p95Ms: +medido.p95Ms.toFixed(3), fps: +medido.fps.toFixed(2),
            triangles: medido.bruto.triangles ?? null, drawCalls: medido.bruto.drawCalls ?? null, workingSetMiB: medido.bruto.workingSetMiB ?? null,
            settingsPreset: PRESET_MEDIDO, settingsSource: 'RenderSettings::default() no sidecar (preview balanced; a F1 não aplica preset de captura)',
            source: 'bench.result.framesMs (sidecar headless)',
          },
          budgets: { file: 'tests/render/benchmark/budgets.json', preview1080p: budgets?.preview?.['1080p'] ?? null },
          evaluation,
        };
        mkdirSync(OUT_DIR, { recursive: true });
        writeFileSync(arquivoRun, `${JSON.stringify(registro, null, 2)}\n`);
        medicoes.push({
          ok: true, scene: bloco.scene, sceneVersion: bloco.sceneVersion, shot: shot.id, caseId: shot.caseId,
          width, height, preset: shot.preset, seed: shot.seed, framesMs: medido.framesMs,
          medianMs: medido.medianMs, p95Ms: medido.p95Ms, fps: medido.fps, evaluation, arquivoRun,
          bruto: medido.bruto,
        });
        console.log(`  ${bloco.scene}/${shot.id} ${width}×${height}: mediana ${medido.medianMs.toFixed(2)} ms · p95 ${medido.p95Ms.toFixed(2)} ms · ${medido.fps.toFixed(1)} fps · ${evaluation.gated ? (evaluation.pass ? 'ok' : 'FALHA') : 'n/a'}`);
      } catch (error) {
        errosMedicao.push({ scene: bloco.scene, shot: shot.id, erro: error.message });
        medicoes.push({ ok: false, scene: bloco.scene, shot: shot.id, erro: error.message });
        console.error(`  ${bloco.scene}/${shot.id}: ERRO — ${error.message}`);
      }
    }
  }
  if (!medicoes.length) {
    console.error(`erro: nenhum shot selecionado${FILTRO ? ` para --scene ${FILTRO}` : ''}${SHOT_FILTRO.length ? ` com --shot ${SHOT_FILTRO.join(',')}` : ''}`);
    return 1;
  }
  const relatorioTexto = escreverRelatorio(medicoes, errosMedicao, binario);
  const relatorioPath = path.join(OUT_DIR, 'report.md');
  if (SO_BASELINE) {
    try {
      const destino = gravarBaseline(medicoes, binario);
      console.log(`Baseline: ${visivel(destino)}`);
    } catch (error) {
      console.error(`erro: baseline: ${error.message}`);
      return 1;
    }
  }
  const falhas = medicoes.filter((m) => m.ok && m.evaluation.gated && !m.evaluation.pass);
  console.log(`Relatório: ${visivel(relatorioPath)} (${relatorioTexto.split('\n').length} linhas)`);
  if (errosMedicao.length || falhas.length) {
    if (errosMedicao.length) console.error(`Medição: ${errosMedicao.length} erro(s)`);
    if (falhas.length) console.error(`Orçamento: ${falhas.length} shot(s) 1080p acima do orçamento`);
    return 1;
  }
  return 0;
}

if (SO_MEDIR) {
  if (erros.length) {
    for (const e of erros) console.error(`  ERRO: ${e}`);
    console.error('Medição recusada: valide o dry-run antes (cena/shots inválidos).');
    process.exit(1);
  }
  process.exit(medirTudo());
}

const prev = budgets?.preview?.['1080p'] ?? {};
const passes = budgets?.passesMs1080p ?? {};
const medida = shotsDoc?.defaults?.measurement ?? {};
// Sem relógio de parede: `SOURCE_DATE_EPOCH` (segundos) ou omitido — dry-run reprodutível byte a byte.
const sourceDateEpoch = process.env.SOURCE_DATE_EPOCH;
const generatedAt = /^\d+$/.test(sourceDateEpoch ?? '') ? new Date(Number(sourceDateEpoch) * 1000).toISOString() : null;
const relatorio = {
  kind: 'example',
  dryRun: true,
  measured: false,
  note: 'Relatório de EXEMPLO gerado em dry-run pela F1.18a: nenhuma medição foi feita e não há GPU neste modo. Medição real (GPU/driver/mediana/p95) é F1.18b. `generatedAt` é null para manter o dry-run reprodutível (defina SOURCE_DATE_EPOCH para datar).',
  generatedAt,
  harness: { file: 'tests/render/benchmark/harness.mjs', mode: 'dry-run', scenesDir: 'tests/render/reference/scenes' },
  environment: {
    gpu: null,
    driver: null,
    version: null,
    gitRev,
    os: `${os.type()} ${os.release()} ${os.arch()}`,
    rustc: null,
    notes: 'Registro completo de ambiente (BENCHMARK §5.5) apenas em medição real; dry-run não toca em GPU.',
  },
  config: {
    preset: shotsDoc?.defaults?.preset ?? null,
    previewPreset: medida.previewPreset ?? null,
    resolution: shotsDoc?.defaults?.resolution ?? null,
    warmup: medida.warmup ?? null,
    runs: medida.runs ?? null,
    seed: shotsDoc?.defaults?.seed ?? null,
    statistics: medida.statistics ?? null,
    measurementSource: medida.source ?? null,
  },
  budgets: {
    file: 'tests/render/benchmark/budgets.json',
    version: budgets?.version ?? null,
    source: budgets?.source ?? null,
    preview1080p: prev,
    passesMs1080p: passes,
    gates: {
      fpsGate: prev.fpsGate ?? null,
      frameMsP95Worst: prev.frameMsP95Worst ?? null,
      timeToFirstFrameSWorst: prev.timeToFirstFrameSWorst ?? null,
      vramMbWorst: prev.vramMbWorst ?? null,
      totalPreviewMs: passes.totalPreview ?? null,
    },
  },
  scenes: cenas,
  shots: shotLinhas,
  results: {
    status: 'PENDENTE',
    medianFps: null,
    p95FrameMs: null,
    vramPeakMb: null,
    runs: [],
    evaluation: `PENDENTE (dry-run): em F1.18b compara mediana ≥ fpsGate e p95 ≤ frameMsP95Worst lidos de budgets.json (fpsGate=${prev.fpsGate ?? '?'}, frameMsP95Worst=${prev.frameMsP95Worst ?? '?'})`,
  },
  validation: { errors: erros, warnings: avisos },
  pendencias: [
    'Medição real: `node tests/render/benchmark/harness.mjs --measure --baseline` roda o sidecar headless e grava run-*.json/report.md.',
    '`sceneHash` real (HSC1/SHA-256) gravado nas duas cenas e já conferido no dry-run contra o manifesto recomputado; hashes HSM1/HSC1 batem com render-core (§1.3 do parecer).',
    'S4-sol-contra: azimuth solar exato por case (T-V1-016); 292° é aproximação do case base.',
    'Baselines por GPU em tests/render/benchmark/baselines/ (gravadas por `--measure --baseline`).',
    'Estender tests/e2e/perf-browser.mjs e criar o script npm (F1.19; não faz parte da F1.18a).',
  ],
};

mkdirSync(OUT_DIR, { recursive: true });
const outFile = path.join(OUT_DIR, 'harness-dry-run.json');
writeFileSync(outFile, `${JSON.stringify(relatorio, null, 2)}\n`);

console.log(`Cenas validadas: ${cenas.length} (${nomes.join(', ') || '—'}) · shots: ${shotLinhas.length}`);
for (const c of cenas) console.log(`  ${c.scene}@${c.sceneVersion}: ${c.triangleCount} triângulos, ${c.entityCount} entidades, ${c.meshCount} malhas`);
console.log(`Validação: ${erros.length} erro(s), ${avisos.length} aviso(s)`);
console.log(`Relatório de exemplo (dry-run): ${path.relative(ROOT, outFile)}`);
if (erros.length) {
  for (const e of erros) console.error(`  ERRO: ${e}`);
  process.exit(1);
}
process.exit(0);
