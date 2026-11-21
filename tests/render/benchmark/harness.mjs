// Esqueleto do harness de benchmark da F1.18a — valida, NÃO mede (medição é F1.18b).
//   node tests/render/benchmark/harness.mjs                  # dry-run: valida todas as cenas de reference/scenes/
//   node tests/render/benchmark/harness.mjs --scene <nome>   # valida uma cena (descoberta no diretório, sem hardcode)
//   node tests/render/benchmark/harness.mjs --out <dir>      # diretório de saída (padrão tests/render/out/benchmark/)
//   node tests/render/benchmark/harness.mjs --measure        # ainda não implementado (F1.18b) → sai com código 2
// Regras: budgets.json é a fonte única dos números (BENCHMARK §5.1/§5.4; nunca hardcode); o relatório
// segue o registro de ambiente de BENCHMARK §5.5 (GPU/driver/versão/preset/resolução/warm-ups/runs/
// mediana/p95). Em dry-run o relatório sai marcado como exemplo (`kind: "example"`, `dryRun: true`).
// Saída: <out>/harness-dry-run.json (artefato de run, fora do git — BENCHMARK §6).
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { blake3Hex } from '../../../packages/model/src/blake3.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const SCENES_DIR = path.join(ROOT, 'tests', 'render', 'reference', 'scenes');
const SHOTS_FILE = path.join(ROOT, 'tests', 'render', 'reference', 'shots.json');
const BUDGETS_FILE = path.join(ROOT, 'tests', 'render', 'benchmark', 'budgets.json');
const DEFAULT_OUT = path.join(ROOT, 'tests', 'render', 'out', 'benchmark');

// Tolerâncias da validação de shots (regra documentada em reference/shots.json → conventions.spec).
const TOL_GRAUS = 0.5;
const TOL_METROS = 0.05;
const TOL_DIST_M = 0.1;
const PRESETS = new Set(['draft', 'medium', 'high', 'ultra', 'capture']);
const MAX_SEED = 4294967295;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

if (flag('--help') || flag('-h')) {
  console.log('Uso: node tests/render/benchmark/harness.mjs [--scene <nome>] [--out <dir>] [--measure]');
  console.log('Dry-run (padrão): valida cenas/shots e grava relatório de exemplo. --measure = F1.18b.');
  process.exit(0);
}
const SO_MEDIR = flag('--measure');
const FILTRO = opt('--scene');
const OUT_DIR = path.resolve(opt('--out') ?? DEFAULT_OUT);

if (SO_MEDIR) {
  console.error('PENDENTE: medição não implementada na F1.18a (esqueleto). Rodar em F1.18b, quando a view render existir.');
  process.exit(2);
}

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
      tris += hashesInline.get(e.mesh.hash)?.indexCount / 3 ?? 0;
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
  const cam = s.camera;
  if (!cam || cam.projection !== 'perspective' || !(cam.near > 0) || !(cam.near < cam.far) || !(cam.fovY > 0 && cam.fovY < Math.PI)) {
    push('snapshot.camera inválida (perspective, 0 < near < far, 0 < fovY < π)');
  } else if (cam.position.x === cam.target.x && cam.position.y === cam.target.y && cam.position.z === cam.target.z) {
    push('snapshot.camera: position == target');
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
  const vistos = new Set(), caseVistos = new Set();
  const linhas = [];
  for (const sh of bloco.shots) {
    if (vistos.has(sh.id)) push(`shot id duplicado: ${sh.id}`);
    vistos.add(sh.id);
    if (caseVistos.has(sh.caseId)) push(`caseId duplicado: ${sh.caseId}`);
    caseVistos.add(sh.caseId);
    const cam = sh.camera, spec = sh.spec ?? {};
    const nums = [...(cam?.pos ?? []), ...(cam?.target ?? [])];
    if (nums.length !== 6 || nums.some((x) => !Number.isFinite(x))) { push(`${sh.id}: camera.pos/target com 3 números finitos cada`); continue; }
    if (!dentroDe(cam.pos, bounds)) push(`${sh.id}: camera fora de cameraBounds (${cam.pos.join(', ')})`);
    if (cam.pos.every((v, i) => v === cam.target[i])) push(`${sh.id}: pos == target`);
    if (!(cam.near > 0) || !(cam.near < cam.far) || !(cam.fovYDeg > 0 && cam.fovYDeg < 180)) push(`${sh.id}: near/far/fovYDeg inválidos`);
    const res = sh.resolution ?? {};
    if (!(res.width >= 1) || !(res.height >= 1)) push(`${sh.id}: resolution inválida`);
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
if (shotsDoc?.defaults?.measurement) {
  const m = shotsDoc.defaults.measurement;
  if (!(m.warmup >= 1) || !(m.runs >= 1)) erros.push('shots.json: measurement.warmup/runs devem ser ≥ 1');
} else erros.push('shots.json: defaults.measurement ausente (warm-up/runs, BENCHMARK §5.3)');

// ---------------------------------------------------------------- relatório (§5.5)

let gitRev = null;
try { gitRev = execSync('git rev-parse --short HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* git indisponível no ambiente */ }

const prev = budgets?.preview?.['1080p'] ?? {};
const passes = budgets?.passesMs1080p ?? {};
const medida = shotsDoc?.defaults?.measurement ?? {};
const relatorio = {
  kind: 'example',
  dryRun: true,
  measured: false,
  note: 'Relatório de EXEMPLO gerado em dry-run pela F1.18a: nenhuma medição foi feita e não há GPU neste modo. Medição real (GPU/driver/mediana/p95) é F1.18b.',
  generatedAt: new Date().toISOString(),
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
    'Medição real: GPU/driver/versão do renderer, warm-ups/runs, mediana e p95 por shot (F1.18b).',
    'sceneHash das duas cenas em zeros: canonicalMaterial (CONTRATO-CENA §5.3) sem formato fechado — calcular com render-core (F1.3) antes da F1.18b.',
    'S4-sol-contra: azimuth solar exato por case (T-V1-016); 292° é aproximação do case base.',
    'Baselines por GPU em tests/render/benchmark/baselines/ (F1.18b).',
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
