#!/usr/bin/env node
// F0.23 — portão de contratos do renderizador.
//
// Checks baratos e determinísticos que impedem os atalhos combinados na F0:
//   1. fonte da cena: still nunca nasce de canvas/toDataURL/toBlob/captureStream;
//   2. protocolo sem pixels: schema/paths de render não aceitam payload de imagem;
//   3. ordem de passes: render-frame-graph.json contra a lista canônica;
//   4. constantes com proveniência: número mágico exige `fonte:`/`spec:`;
//   5. features/flags: features renderer-only têm flag anunciada;
//   6. fixtures e budgets: JSON válido, campos obrigatórios e budgets sem drift;
//   7. schemas e fixtures: `$ref` resolve, instância valida contra o JSON Schema e a
//      forma canônica de SCHEMAS.md §2 (`output` no pedido, `outputs[]` no done).
//
// Uso:
//   node scripts/check-render-contracts.mjs            # relatório; avisos não reprovam
//   node scripts/check-render-contracts.mjs --strict   # gate: aviso não isento reprova
//   node scripts/check-render-contracts.mjs --json     # saída legível + JSON no fim
//
// Regra da F0: artefato planejado que ainda não existe é `pendente`, nunca erro.
// `--strict` promove `aviso` a erro, mas mantém `pendente` como aviso (a F1 ainda não começou).
// Exceção declarada em `--strict`: aviso **isento** (débito registrado, ex. overlay legado que a F1
// substitui) fica visível no relatório e não reprova; aviso novo reprova. Ver docs/render/CI.md §3.
// Sem dependências: Node puro (fs/path/url).

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRICT = process.argv.includes('--strict');
const JSON_OUT = process.argv.includes('--json');
const HELP = process.argv.includes('--help') || process.argv.includes('-h');

if (HELP) {
  console.log(`Uso: node scripts/check-render-contracts.mjs [--strict] [--json]

  --strict  gate F0: aviso NÃO isento reprova (isenção documentada em docs/render/CI.md §3)
  --json    imprime um resumo JSON no final

Artefato planejado ausente é "pendente" e não reprova na F0.
Débito declarado como isento continua visível no relatório, mas não reprova.`);
  process.exit(0);
}

const abs = (rel) => path.join(ROOT, rel);
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const read = (relPath) => readFileSync(abs(relPath), 'utf8');

const results = [];
function add(severity, check, message, file, exempt = false) {
  results.push({ severity, check, message, file: file ?? null, exempt });
}
const ok = (check, message) => add('ok', check, message);
// `exempt` = débito declarado (ver DESVIOS.md / CI.md §3): visível no relatório, não reprova em --strict.
const warn = (check, message, file, opts) => add('warn', check, message, file, opts?.exempt === true);
const pending = (check, message, file) => add('pending', check, message, file);
const error = (check, message, file) => add('error', check, message, file);

function* walk(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name === 'target' || name === '.git') continue;
    const file = path.join(dir, name);
    const st = statSync(file);
    if (st.isDirectory()) yield* walk(file);
    else if (/\.(?:ts|tsx|rs|mjs|mts|js)$/.test(name) && !/\.(?:test|spec)\./.test(name)) yield file;
  }
}

function parseJson(relPath, check) {
  try {
    return JSON.parse(read(relPath));
  } catch (err) {
    error(check, `JSON inválido em ${relPath}: ${err.message}`, relPath);
    return null;
  }
}

function walkJsonKeys(node, visitor, trail = '$') {
  if (Array.isArray(node)) {
    node.forEach((item, i) => walkJsonKeys(item, visitor, `${trail}[${i}]`));
    return;
  }
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    visitor(key, value, trail);
    walkJsonKeys(value, visitor, `${trail}.${key}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Fonte da cena — nenhum still pode nascer de canvas.
// ---------------------------------------------------------------------------

const SCENE_SOURCE_ROOTS = [
  { path: 'crates/render', kind: 'dir', phase: 'F1' },
  { path: 'apps/web/src/render', kind: 'dir', phase: 'F1' },
  { path: 'apps/web/src/ui/render', kind: 'dir', phase: 'atual' },
  { path: 'packages/plugin-api/src/protocol.ts', kind: 'file', phase: 'atual' },
  { path: 'packages/plugin-api/src/scene.ts', kind: 'file', phase: 'atual' },
];

const SCENE_SOURCE_PATTERNS = [
  { re: /\btoDataURL\s*\(/, label: 'toDataURL' },
  { re: /\btoBlob\s*\(/, label: 'toBlob' },
  { re: /\bcaptureStream\s*\(/, label: 'captureStream' },
  { re: /\bgetImageData\s*\(/, label: 'getImageData (cópia de pixels)' },
  { re: /\bdrawImage\s*\(/, label: 'drawImage (cópia de canvas)', needsCanvas: true },
];

function checkSceneSource() {
  const check = 'fonte-da-cena';
  let scanned = 0;
  let missing = 0;

  for (const root of SCENE_SOURCE_ROOTS) {
    const full = abs(root.path);
    if (!existsSync(full)) {
      missing++;
      pending(check, `${root.path} ainda não existe (planejado para ${root.phase}); nada a verificar`, root.path);
      continue;
    }

    const files = root.kind === 'file' ? [full] : [...walk(full)];
    for (const file of files) {
      scanned++;
      const relFile = rel(file);
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const pattern of SCENE_SOURCE_PATTERNS) {
          if (!pattern.re.test(line)) continue;
          if (pattern.needsCanvas && !/canvas|offscreen|domElement/i.test(line)) continue;
          const where = `${relFile}:${i + 1}`;
          const message = `${pattern.label} no caminho de render; still deve re-renderizar, não copiar canvas`;
          error(check, message, where);
        }
      }
    }
  }

  if (scanned > 0) {
    const errors = results.filter((r) => r.check === check && r.severity === 'error').length;
    if (errors === 0) ok(check, `${scanned} arquivo(s) varrido(s); nenhuma captura de canvas como fonte de still`);
  } else if (missing === 0) {
    pending(check, 'nenhum arquivo de render encontrado ainda');
  }
}

// ---------------------------------------------------------------------------
// 2. Protocolo sem pixels — payload de imagem é proibido.
// ---------------------------------------------------------------------------

const PROTOCOL_SCHEMAS = [
  'docs/render/schemas/render-settings.schema.json',
  'docs/render/schemas/job-request.schema.json',
  'docs/render/schemas/job-done.schema.json',
  'tests/render/benchmark/request.schema.json',
];

const PAYLOAD_KEYS = new Set([
  'png',
  'jpeg',
  'jpg',
  'image',
  'imagePayload',
  'image_payload',
  'frame',
  'pixels',
  'bitmap',
  'screenshot',
]);

function checkProtocolNoPixels() {
  const check = 'protocolo-sem-pixels';
  let schemasRead = 0;
  let found = 0;

  for (const schemaPath of PROTOCOL_SCHEMAS) {
    if (!existsSync(abs(schemaPath))) {
      pending(check, `${schemaPath} ainda não existe; nada a verificar`, schemaPath);
      continue;
    }
    const schema = parseJson(schemaPath, check);
    if (!schema) continue;
    schemasRead++;

    walkJsonKeys(schema, (key, _value, trail) => {
      if (!PAYLOAD_KEYS.has(key)) return;
      found++;
      error(
        check,
        `schema aceita "${key}" como campo${trail === '$' ? '' : ` (em ${trail})`}; pixels nunca viajam no protocolo`,
        schemaPath,
      );
    });

    const text = read(schemaPath);
    if (/data:image\//i.test(text)) {
      found++;
      error(check, 'schema cita data:image/*; imagem como payload é proibida', schemaPath);
    }
  }

  // Fixtures de request não podem carregar pixels nem "provar" o atalho.
  const requestFixtures = ['docs/render/fixtures/still.request.json', 'tests/render/fixtures/still-request.json'];
  for (const fixture of requestFixtures) {
    if (!existsSync(abs(fixture))) continue;
    const data = parseJson(fixture, check);
    if (!data) continue;
    walkJsonKeys(data, (key, _value, trail) => {
      if (!PAYLOAD_KEYS.has(key)) return;
      found++;
      error(check, `fixture carrega "${key}"${trail === '$' ? '' : ` em ${trail}`}; request não tem payload de imagem`, fixture);
    });
    if (/data:image\//i.test(read(fixture))) {
      found++;
      error(check, 'fixture cita data:image/*', fixture);
    }
  }

  if (schemasRead > 0 && found === 0) {
    ok(check, `${schemasRead} schema(s) sem png/jpeg/image/frame/pixels/bitmap/screenshot como payload`);
  } else if (schemasRead === 0 && found === 0) {
    pending(check, 'nenhum schema de render existe ainda; o check ativa na F1');
  }
}

// ---------------------------------------------------------------------------
// 3. Ordem de passes — config contra a lista canônica.
// ---------------------------------------------------------------------------

const FRAME_GRAPH_PATH = 'docs/render/render-frame-graph.json';
const EXPECTED_PASSES = [
  'gbuffer-culling',
  'shadows-csm',
  'shadows-rt',
  'sky-atmosphere',
  'direct-lighting-materials',
  'gi-trace',
  'gi-denoise',
  'ambient-ibl-ssao',
  'alpha-pass',
  'dof',
  'motion-blur',
  'taa',
  'bloom-down',
  'bloom-up',
  'sharpen',
  'exposure',
  'tonemap',
  'encode',
];

function checkPassOrder() {
  const check = 'ordem-de-passes';
  if (!existsSync(abs(FRAME_GRAPH_PATH))) {
    pending(check, `${FRAME_GRAPH_PATH} ainda não existe; criar antes da F2`, FRAME_GRAPH_PATH);
    return;
  }

  const graph = parseJson(FRAME_GRAPH_PATH, check);
  if (!graph) return;
  const actual = Array.isArray(graph.passes)
    ? graph.passes.map((p) => (typeof p === 'string' ? p : p?.id))
    : [];
  if (actual.length === 0) {
    error(check, 'render-frame-graph.json não tem passes[]', FRAME_GRAPH_PATH);
    return;
  }

  const firstDiff = EXPECTED_PASSES.findIndex((id, i) => actual[i] !== id);
  if (firstDiff !== -1 || actual.length !== EXPECTED_PASSES.length) {
    const at = firstDiff === -1 ? Math.min(actual.length, EXPECTED_PASSES.length) : firstDiff;
    error(
      check,
      `ordem diverge no passe #${at + 1}: esperado "${EXPECTED_PASSES[at] ?? '<fim>'}", encontrado "${actual[at] ?? '<fim>'}"`,
      FRAME_GRAPH_PATH,
    );
  }

  if (graph.stages && typeof graph.stages === 'object') {
    const staged = [...(graph.stages.scene ?? []), ...(graph.stages.post ?? [])];
    if (JSON.stringify(staged) !== JSON.stringify(actual)) {
      error(check, 'stages.scene + stages.post não batem com passes[]', FRAME_GRAPH_PATH);
    }
  } else {
    warn(check, 'render-frame-graph.json sem stages.scene/post; a ordem plana ainda vale', FRAME_GRAPH_PATH);
  }

  const deferred = new Set((graph.deferred ?? []).map((p) => (typeof p === 'string' ? p : p?.id)));
  const activeAndDeferred = actual.filter((id) => deferred.has(id));
  if (activeAndDeferred.length > 0) {
    error(check, `passe ativo repetido em deferred: ${activeAndDeferred.join(', ')}`, FRAME_GRAPH_PATH);
  }

  const duplicates = actual.filter((id, i) => actual.indexOf(id) !== i);
  if (duplicates.length > 0) {
    error(check, `passe duplicado: ${[...new Set(duplicates)].join(', ')}`, FRAME_GRAPH_PATH);
  }

  if (results.every((r) => !(r.check === check && r.severity === 'error'))) {
    ok(check, `${actual.length} passes na ordem canônica (v${graph.version ?? '?'})`);
  }
}

// ---------------------------------------------------------------------------
// 4. Constantes com proveniência — número mágico exige fonte/spec.
// ---------------------------------------------------------------------------

// Caminhos planejados pelo ARQUITETURA-RUST §2.3. Na F0 ainda podem não existir.
const PARAM_FILES = [
  'crates/render/render-core/src/params.rs',
  'crates/render/render-raster/src/params.rs',
  'crates/render/render-atmosphere/src/params.rs',
  'crates/render/render-post/src/params.rs',
];

// Números puramente estruturais (0 e 1) não são "mágicos"; o resto exige proveniência.
const NUMBER_RE = /(?<![\w.])[-+]?(?:\d+\.\d+(?:[eE][-+]?\d+)?|\d{2,})(?![\w.])/g;
const PROVENANCE_RE = /\b(?:fonte|spec):\s*\S/i;

function checkConstantProvenance() {
  const check = 'constantes-com-proveniencia';
  let filesRead = 0;
  let violations = 0;

  for (const relFile of PARAM_FILES) {
    if (!existsSync(abs(relFile))) {
      pending(check, `${relFile} ainda não existe (F1/F2); nada a verificar`, relFile);
      continue;
    }
    filesRead++;
    const lines = read(relFile).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const code = raw.split('//')[0];
      if (!code.trim()) continue;
      if (PROVENANCE_RE.test(raw)) continue;

      const window = lines.slice(Math.max(0, i - 3), i).join('\n');
      if (PROVENANCE_RE.test(window)) continue;

      const numbers = code.match(NUMBER_RE) ?? [];
      const magic = numbers.filter((token) => {
        const value = Number(token.replace(/_/g, ''));
        return Number.isFinite(value) && value !== 0 && value !== 1;
      });
      if (magic.length === 0) continue;

      violations++;
      if (violations <= 20) {
        error(
          check,
          `número mágico sem "fonte:"/"spec:" (${magic.slice(0, 4).join(', ')}); comentar a origem acima da constante`,
          `${relFile}:${i + 1}`,
        );
      }
    }
  }

  if (violations > 20) {
    error(check, `... e mais ${violations - 20} linha(s) com número sem proveniência`, null);
  }
  if (filesRead > 0 && violations === 0) {
    ok(check, `${filesRead} arquivo(s) de parâmetros com proveniência em todas as constantes numéricas`);
  }
}

// ---------------------------------------------------------------------------
// 5. Features/flags — renderer-only precisa de flag anunciada.
// ---------------------------------------------------------------------------

const FEATURES_DOC = 'docs/render/FEATURES-PENDENTES-HESTIA.md';
const SCHEMAS_DOC = 'docs/render/SCHEMAS.md';
const PROTOCOL_DOC = 'docs/render/PROTOCOLO.md';
const REQUIRED_FEATURES = ['mesh.inline', 'mesh.blob', 'terrain.plane', 'layers', 'panorama', 'video'];

function protocolFeatures() {
  if (!existsSync(abs(PROTOCOL_DOC))) return null;
  const match = read(PROTOCOL_DOC).match(/"features"\s*:\s*\[([^\]]*)\]/);
  if (!match) return null;
  return [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

function checkFeaturesAndFlags() {
  const check = 'features-e-flags';

  if (!existsSync(abs(SCHEMAS_DOC))) {
    pending(check, `${SCHEMAS_DOC} ainda não existe; taxonomia/presets sem fonte`, SCHEMAS_DOC);
  }

  const features = protocolFeatures();
  if (!features) {
    pending(check, `${PROTOCOL_DOC} sem lista "features" legível; nada a verificar`, PROTOCOL_DOC);
  } else {
    const missing = REQUIRED_FEATURES.filter((f) => !features.includes(f));
    if (missing.length > 0) {
      error(check, `hello.render.features sem flag para: ${missing.join(', ')}`, PROTOCOL_DOC);
    } else {
      ok(check, `hello.render.features anuncia ${features.length} flags; ${REQUIRED_FEATURES.length} obrigatórias presentes`);
    }
  }

  if (!existsSync(abs(FEATURES_DOC))) {
    pending(
      check,
      `${FEATURES_DOC} não existe. A F0.22 registrou o backlog em CHECKLIST-IMPLEMENTACAO.md; criar a tabela de features renderer-only + flag na F1`,
      FEATURES_DOC,
    );
    return;
  }

  const lines = read(FEATURES_DOC).split(/\r?\n/);
  let headerIndex = -1;
  let flagColumn = -1;
  let checkedRows = 0;
  let badRows = 0;

  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i])) continue;
    const cells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
    const hasFeature = cells.some((c) => /feature/i.test(c));
    const hasFlag = cells.some((c) => /flag/i.test(c));
    if (hasFeature && hasFlag) {
      headerIndex = i;
      flagColumn = cells.findIndex((c) => /flag/i.test(c));
      break;
    }
  }
  if (headerIndex === -1) {
    warn(check, `${FEATURES_DOC} sem tabela "Feature | ... | Flag"; formato não reconhecido`, FEATURES_DOC);
    return;
  }

  for (let i = headerIndex + 2; i < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i])) break;
    const cells = lines[i].split('|').slice(1, -1).map((c) => c.trim());
    if (!/renderer[- ]only/i.test(cells.join(' '))) continue;
    checkedRows++;
    const flag = (cells[flagColumn] ?? '').replace(/[`*]/g, '').trim();
    if (!flag || /^(?:—|-|n\/a|nenhuma?)$/i.test(flag)) {
      badRows++;
      error(check, `feature renderer-only sem flag: ${cells[0] ?? `linha ${i + 1}`}`, FEATURES_DOC);
    }
  }

  if (checkedRows > 0 && badRows === 0) {
    ok(check, `${checkedRows} feature(s) renderer-only com flag declarada`);
  } else if (checkedRows === 0) {
    warn(check, `${FEATURES_DOC} não declara feature "renderer-only"; revisar se o escopo mudou`, FEATURES_DOC);
  }
}

// ---------------------------------------------------------------------------
// 6. Fixtures e budgets — JSON válido, campos mínimos, budgets sem drift.
// ---------------------------------------------------------------------------

const STILL_REQUEST_REQUIRED = ['t', 'seq', 'jobId', 'sceneRevision', 'camera', 'settings', 'output'];
const CAMERA_REQUIRED = ['position', 'target', 'up', 'fovY'];
const BUDGET_SECTIONS = ['preview', 'sync', 'still', 'atmosphereMs1080p', 'passesMs1080p', 'panorama', 'video', 'web'];

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// 6.4.1 A soma dos passes tem de fechar com o total declarado (BENCHMARK §5.4: "soma dos passes").
// Pegou o caso real em que `uiCompositionSubmit` ficou em 1,0 com `totalPreview` 16,7 (soma 17,0).
function checkPassesArithmetic(data, relPath, check) {
  const passes = data?.passesMs1080p;
  if (!passes || typeof passes !== 'object') return;
  const total = passes.totalPreview;
  if (typeof total !== 'number') {
    error(check, 'passesMs1080p sem `totalPreview` numérico', relPath);
    return;
  }
  const entries = Object.entries(passes).filter(([key, value]) => key !== 'totalPreview' && typeof value === 'number');
  const sum = entries.reduce((acc, [, value]) => acc + value, 0);
  if (Math.abs(sum - total) > 1e-9) {
    error(
      check,
      `soma dos passes = ${Number(sum.toFixed(3))} ms, mas totalPreview = ${total} ms (passesMs1080p; BENCHMARK §5.4)`,
      relPath,
    );
  }
}

function checkFixturesAndBudgets() {
  const check = 'fixtures-e-budgets';

  // 6.1 Parse de todo JSON versionado de benchmark/fixtures.
  const jsonFiles = [
    'docs/render/fixtures/settings.default.json',
    'docs/render/fixtures/still.request.json',
    'docs/render/fixtures/still.done.json',
    'docs/render/fixtures/case.example.json',
    'tests/render/benchmark/budgets.json',
    'tests/render/benchmark/case.schema.json',
    'tests/render/benchmark/request.schema.json',
    'tests/render/fixtures/still-request.json',
    'tests/render/fixtures/camera.json',
    'tests/render/fixtures/scene-snapshot.small.json',
    'tests/render/reference/scenes/REF-praca-v1.json',
    'tests/render/reference/scenes/REF-praca-heavy.json',
    'tests/render/reference/shots.json',
  ];
  const parsed = new Map();
  for (const file of jsonFiles) {
    if (!existsSync(abs(file))) {
      pending(check, `${file} ainda não existe`, file);
      continue;
    }
    const data = parseJson(file, check);
    if (data) parsed.set(file, data);
  }

  // 6.2 Campos mínimos dos fixtures.
  const still = parsed.get('tests/render/fixtures/still-request.json');
  if (still) {
    const missing = STILL_REQUEST_REQUIRED.filter((k) => !(k in still));
    if (missing.length) error(check, `still-request.json sem: ${missing.join(', ')}`, 'tests/render/fixtures/still-request.json');
    if (still.t !== 'render.still.request') error(check, 'still-request.json com t diferente de render.still.request', 'tests/render/fixtures/still-request.json');
    if (still.output?.samples === 1) error(check, 'output.samples=1 não é válido (C21); usar 0 ou 32+', 'tests/render/fixtures/still-request.json');
    const formats = still.output?.formats ?? [];
    if (!formats.length || formats.some((f) => !['png', 'exr'].includes(f))) {
      error(check, 'output.formats deve conter png/exr na v1 (jpeg é v2)', 'tests/render/fixtures/still-request.json');
    }
  }

  const camera = parsed.get('tests/render/fixtures/camera.json');
  if (camera) {
    const missing = CAMERA_REQUIRED.filter((k) => !(k in camera));
    if (missing.length) error(check, `camera.json sem: ${missing.join(', ')}`, 'tests/render/fixtures/camera.json');
  }

  const snapshot = parsed.get('tests/render/fixtures/scene-snapshot.small.json');
  if (snapshot) {
    if (snapshot.t !== 'scene.snapshot') error(check, 'scene-snapshot.small.json com t diferente de scene.snapshot', 'tests/render/fixtures/scene-snapshot.small.json');
    if (snapshot.snapshot?.contract !== 'render-scene/1.2') {
      error(check, 'snapshot.contract deve ser render-scene/1.2', 'tests/render/fixtures/scene-snapshot.small.json');
    }
    for (const key of ['revision', 'entities', 'materials', 'camera']) {
      if (!(key in (snapshot.snapshot ?? {}))) {
        error(check, `snapshot sem "${key}"`, 'tests/render/fixtures/scene-snapshot.small.json');
      }
    }
  }

  // 6.2b Cenas de referência e shots do benchmark (F1.18a): o que a medição vai consumir.
  const PRESETS = ['draft', 'medium', 'high', 'ultra', 'capture'];
  const shotsDoc = parsed.get('tests/render/reference/shots.json');
  const cenasRef = [
    'tests/render/reference/scenes/REF-praca-v1.json',
    'tests/render/reference/scenes/REF-praca-heavy.json',
  ];
  for (const file of cenasRef) {
    const doc = parsed.get(file);
    if (!doc) continue;
    const expected = file.split('/').pop().replace(/\.json$/, '');
    const ref = doc.reference ?? {};
    const snap = doc.snapshot ?? {};
    if (doc.t !== 'scene.snapshot') error(check, 'cena de referência sem t=scene.snapshot', file);
    if (snap.contract !== 'render-scene/1.2') error(check, 'snapshot.contract != render-scene/1.2', file);
    if (ref.scene !== expected) error(check, `reference.scene "${ref.scene}" != "${expected}"`, file);
    if (!Number.isInteger(ref.sceneVersion) || ref.sceneVersion < 1) error(check, 'reference.sceneVersion inválido', file);
    if (Array.isArray(snap.entities) && ref.entityCount !== snap.entities.length) {
      error(check, `entityCount ${ref.entityCount} != ${snap.entities.length}`, file);
    }
    // Malhas `shared` são instâncias: contam triângulos, mas não entram na contagem de malhas únicas.
    const porHash = new Map();
    let triangulos = 0;
    for (const e of snap.entities ?? []) {
      const m = e.mesh;
      if (!m) continue;
      if (!/^blake3:[0-9a-f]{64}$/.test(m.hash ?? '')) {
        error(check, `entity ${e.id}: hash não é blake3:<64 hex>`, file);
        continue;
      }
      if (m.shared) {
        const inline = porHash.get(m.hash);
        if (!inline) error(check, `entity ${e.id}: mesh.shared referencia hash inexistente`, file);
        else triangulos += Math.floor(inline.indexCount / 3);
        continue;
      }
      porHash.set(m.hash, m);
      triangulos += Math.floor((m.indices?.length ?? 0) / 3);
      if (m.vertexCount !== m.positions?.length / 3) error(check, `entity ${e.id}: vertexCount != positions/3`, file);
      if (m.indexCount !== m.indices?.length) error(check, `entity ${e.id}: indexCount != indices.length`, file);
    }
    if (ref.meshCount !== porHash.size) error(check, `meshCount ${ref.meshCount} != ${porHash.size}`, file);
    if (ref.triangleCount !== triangulos) error(check, `triangleCount ${ref.triangleCount} != ${triangulos}`, file);
    if (snap.sceneHash?.value === '0'.repeat(64)) error(check, 'sceneHash zerado (64 zeros) é recusado pelo render-core', file);
  }
  if (shotsDoc) {
    if (!(shotsDoc.version >= 2)) error(check, 'shots.json version < 2', 'tests/render/reference/shots.json');
    const vistos = new Set();
    for (const cena of shotsDoc.scenes ?? []) {
      const prefixo = `${cena.scene}@${cena.sceneVersion}/`;
      if (!existsSync(abs('tests/render/reference/' + cena.file))) {
        error(check, `shots.json aponta cena ausente: ${cena.file}`, 'tests/render/reference/shots.json');
      }
      for (const shot of cena.shots ?? []) {
        if (shot.caseId !== `${prefixo}${shot.id}`) error(check, `caseId ${shot.caseId} != ${prefixo}${shot.id}`, 'tests/render/reference/shots.json');
        if (vistos.has(shot.caseId)) error(check, `caseId duplicado: ${shot.caseId}`, 'tests/render/reference/shots.json');
        vistos.add(shot.caseId);
        if (!PRESETS.includes(shot.preset)) error(check, `preset inválido em ${shot.caseId}: ${shot.preset}`, 'tests/render/reference/shots.json');
        const r = shot.resolution ?? {};
        if (!(r.width >= 320 && r.height >= 320)) error(check, `resolução inválida em ${shot.caseId}`, 'tests/render/reference/shots.json');
        if (!Number.isInteger(shot.seed)) error(check, `seed ausente em ${shot.caseId}`, 'tests/render/reference/shots.json');
      }
    }
    if (vistos.size === 0) error(check, 'shots.json sem shots', 'tests/render/reference/shots.json');
  }

  // 6.3 case.schema.json e request.schema.json têm `required` e `$defs` coerentes.
  const caseSchema = parsed.get('tests/render/benchmark/case.schema.json');
  if (caseSchema) {
    for (const key of ['caseId', 'scene', 'sceneVersion', 'shot', 'renderer', 'camera', 'preset', 'output', 'machine']) {
      if (!(caseSchema.required ?? []).includes(key)) {
        warn(check, `case.schema.json sem "${key}" em required (F0.22 exige)`, 'tests/render/benchmark/case.schema.json');
      }
    }
  }
  const requestSchema = parsed.get('tests/render/benchmark/request.schema.json');
  if (requestSchema) {
    for (const key of ['t', 'seq', 'jobId', 'sceneRevision', 'camera', 'settings', 'output']) {
      if (!(requestSchema.required ?? []).includes(key)) {
        error(check, `request.schema.json sem "${key}" em required`, 'tests/render/benchmark/request.schema.json');
      }
    }
  }

  // 6.4 budgets: estrutura + espelho de docs/render/schemas/budgets.json.
  const budgets = parsed.get('tests/render/benchmark/budgets.json');
  if (budgets) {
    if (budgets.version !== 1) error(check, 'budgets.json com version != 1', 'tests/render/benchmark/budgets.json');
    for (const section of BUDGET_SECTIONS) {
      if (!(section in budgets)) error(check, `budgets.json sem seção "${section}"`, 'tests/render/benchmark/budgets.json');
    }
    const web = budgets.web ?? {};
    const webSeparate = /separad/i.test(`${web.note ?? ''} ${budgets.scopes?.web ?? ''}`);
    if (!webSeparate) {
      warn(check, 'budgets.json não declara que os orçamentos web são medidos separadamente', 'tests/render/benchmark/budgets.json');
    }

    const docsBudgetsPath = 'docs/render/schemas/budgets.json';
    if (!existsSync(abs(docsBudgetsPath))) {
      pending(check, `${docsBudgetsPath} não existe; sem espelho para comparar`, docsBudgetsPath);
    } else {
      const docsBudgets = parseJson(docsBudgetsPath, check);
      if (docsBudgets) {
        for (const section of BUDGET_SECTIONS) {
          if (!(section in docsBudgets)) {
            warn(check, `docs budgets sem seção "${section}"; atualizar a fonte F0.22`, docsBudgetsPath);
            continue;
          }
          if (!deepEqual(budgets[section], docsBudgets[section])) {
            error(check, `drift em budgets.${section}: tests/render/benchmark difere de docs/render/schemas`, 'tests/render/benchmark/budgets.json');
          }
        }
        checkPassesArithmetic(docsBudgets, docsBudgetsPath, check);
      }
    }
    checkPassesArithmetic(budgets, 'tests/render/benchmark/budgets.json', check);
  }

  if (parsed.size > 0 && results.every((r) => !(r.check === check && r.severity === 'error'))) {
    ok(check, `${parsed.size} JSON(s) válidos; fixtures mínimos e budgets em sincronia`);
  }
}

// ---------------------------------------------------------------------------
// 7. Schemas e fixtures — $ref resolvível, instância válida e forma canônica (SCHEMAS §2).
// ---------------------------------------------------------------------------

const SCHEMAS_DIR = 'docs/render/schemas';

// Pares fixture → schema. O par é explícito (e não derivado do `$schema`) porque
// scene-snapshot.small.json aponta para case.schema.json só como referência de formato
// (ver o `_comment` do próprio arquivo) e não é um case.json.
const INSTANCE_PAIRS = [
  ['docs/render/fixtures/settings.default.json', 'docs/render/schemas/render-settings.schema.json'],
  ['docs/render/fixtures/still.request.json', 'docs/render/schemas/job-request.schema.json'],
  ['docs/render/fixtures/still.done.json', 'docs/render/schemas/job-done.schema.json'],
  ['docs/render/fixtures/case.example.json', 'docs/render/schemas/case.schema.json'],
  ['docs/render/fixtures/case.example.json', 'tests/render/benchmark/case.schema.json'],
  ['tests/render/fixtures/still-request.json', 'tests/render/benchmark/request.schema.json'],
  ['docs/render/schemas/budgets.json', 'docs/render/schemas/budgets.schema.json'],
  ['tests/render/benchmark/budgets.json', 'docs/render/schemas/budgets.schema.json'],
];

// Prova de dente (T-V1-057/T-R19): estas instâncias têm de ser **recusadas** pelo schema. Se alguma
// validar, o gate falha — é o que impede um validador permissivo de passar despercebido.
const INVALID_INSTANCE_PAIRS = [
  ['tests/render/contract/invalid/render-settings.invalid-quality.json', 'docs/render/schemas/render-settings.schema.json'],
];

const REQUEST_FIXTURES = ['docs/render/fixtures/still.request.json', 'tests/render/fixtures/still-request.json'];const DONE_FIXTURES = ['docs/render/fixtures/still.done.json'];
// SCHEMAS §2.1: `t`, `seq`, `jobId`, `sceneRevision`, `camera`, `settings`, `output` (+ pins opcionais).
const REQUEST_REQUIRED_CANON = ['t', 'seq', 'jobId', 'sceneRevision', 'camera', 'settings', 'output'];
const DONE_OUTPUT_ITEM_REQUIRED = ['kind', 'format', 'width', 'height', 'bytes', 'hash'];

const schemaCache = new Map();
function schemaEntry(relPath) {
  const key = path.isAbsolute(relPath) ? relPath : abs(relPath);
  if (schemaCache.has(key)) return schemaCache.get(key);
  const entry = { file: rel(key), dir: path.dirname(key), schema: JSON.parse(readFileSync(key, 'utf8')) };
  schemaCache.set(key, entry);
  return entry;
}

function deref(entry, ref) {
  if (ref.startsWith('#')) return { entry, pointer: ref.slice(1) };
  const [file, pointer = ''] = ref.split('#');
  return { entry: schemaEntry(path.resolve(entry.dir, file)), pointer };
}

function pointerGet(entry, pointer) {
  if (!pointer || pointer === '/' || pointer === '#/') return entry.schema;
  let cur = entry.schema;
  for (const raw of pointer.replace(/^\//, '').split('/')) {
    const token = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur === null || typeof cur !== 'object' || !(token in cur)) return undefined;
    cur = cur[token];
  }
  return cur;
}

// `null` se o $ref resolve; senão a explicação do problema.
function refProblem(entry, ref) {
  let target;
  let pointer;
  try {
    ({ entry: target, pointer } = deref(entry, ref));
  } catch (err) {
    return `não resolve (${err.code ?? err.message})`;
  }
  if (pointerGet(target, pointer) === undefined) return `não resolve (ponteiro "${pointer || '/'}" ausente em ${target.file})`;
  return null;
}

function collectRefs(schema) {
  const refs = [];
  walkJsonKeys(schema, (key, value) => {
    if (key === '$ref' && typeof value === 'string') refs.push(value);
  });
  return refs;
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value) || value instanceof Uint8Array) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

// Subconjunto draft 2020-12 usado pelos schemas do projeto: type/enum/const, required,
// properties/additionalProperties, items, faixas, pattern, allOf/anyOf/oneOf/if-then-else e $ref.
// `format` é ignorado de propósito (sem dependência externa); o resto do formato é checado pelos checks 1–6.
function validateInstance(entry, value, schema = entry.schema, at = '$') {
  const errs = [];
  if (schema === true || schema === undefined) return errs;
  if (schema === false) {
    errs.push(`${at}: schema "false" rejeita qualquer valor`);
    return errs;
  }
  const add = (m) => errs.push(`${at}: ${m}`);

  if (typeof schema.$ref === 'string') {
    const problem = refProblem(entry, schema.$ref);
    if (problem) {
      add(`$ref "${schema.$ref}" ${problem}`);
      return errs;
    }
    const target = deref(entry, schema.$ref);
    return validateInstance(target.entry, value, pointerGet(target.entry, target.pointer), at);
  }

  if (Array.isArray(schema.allOf)) for (const sub of schema.allOf) errs.push(...validateInstance(entry, value, sub, at));
  if (Array.isArray(schema.anyOf) && !schema.anyOf.some((sub) => validateInstance(entry, value, sub, at).length === 0)) {
    add('nenhuma alternativa de anyOf aceita o valor');
  }
  if (Array.isArray(schema.oneOf)) {
    const valid = schema.oneOf.filter((sub) => validateInstance(entry, value, sub, at).length === 0).length;
    if (valid !== 1) add(`oneOf com ${valid} alternativas válidas (esperado 1)`);
  }
  if (schema.if) {
    const branch = validateInstance(entry, value, schema.if, at).length === 0 ? schema.then : schema.else;
    if (branch) errs.push(...validateInstance(entry, value, branch, at));
  }

  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) {
    add(`esperado ${JSON.stringify(schema.const)}, achou ${JSON.stringify(value)}`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((opt) => JSON.stringify(opt) === JSON.stringify(value))) {
    add(`${JSON.stringify(value)} fora do enum ${JSON.stringify(schema.enum)}`);
  }

  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = typeOf(value);
    const okType = types.some((t) => (t === 'number' ? actual === 'number' || actual === 'integer' : t === actual));
    if (!okType) {
      add(`tipo ${types.join('|')} esperado, achou ${actual}`);
      return errs;
    }
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) add(`comprimento ${value.length} < minLength ${schema.minLength}`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) add(`comprimento ${value.length} > maxLength ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) add(`${JSON.stringify(value)} não casa com ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) add(`${value} < minimum ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) add(`${value} > maximum ${schema.maximum}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) add(`${value} <= exclusiveMinimum ${schema.exclusiveMinimum}`);
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) add(`${value} >= exclusiveMaximum ${schema.exclusiveMaximum}`);
    if (schema.multipleOf !== undefined && value % schema.multipleOf !== 0) add(`${value} não é múltiplo de ${schema.multipleOf}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) add(`${value.length} itens < minItems ${schema.minItems}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) add(`${value.length} itens > maxItems ${schema.maxItems}`);
    if (schema.uniqueItems && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) add('uniqueItems violado');
    if (schema.items) value.forEach((item, i) => errs.push(...validateInstance(entry, item, schema.items, `${at}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) add(`falta o campo obrigatório "${key}"`);
    }
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (!(key in value)) continue;
      if (sub === false) add(`campo "${key}" proibido pela forma canônica`);
      else errs.push(...validateInstance(entry, value[key], sub, `${at}.${key}`));
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in (schema.properties ?? {}))) add(`propriedade extra "${key}"`);
      }
    } else if (schema.additionalProperties && schema.additionalProperties !== true) {
      for (const key of Object.keys(value)) {
        if (key in (schema.properties ?? {})) continue;
        errs.push(...validateInstance(entry, value[key], schema.additionalProperties, `${at}.${key}`));
      }
    }
  }
  return errs;
}

function checkSchemasAndFixtures() {
  const check = 'validacao-de-schemas';

  // 7.1 Meta: todo `docs/render/schemas/*.schema.json` abre, declara draft 2020-12 e tem $ref resolvível.
  let schemaCount = 0;
  if (!existsSync(abs(SCHEMAS_DIR))) {
    pending(check, `${SCHEMAS_DIR} ainda não existe (planejado F1); nada a verificar`, SCHEMAS_DIR);
  } else {
    for (const name of readdirSync(abs(SCHEMAS_DIR)).sort()) {
      if (!name.endsWith('.schema.json')) continue;
      const relPath = `${SCHEMAS_DIR}/${name}`;
      let entry;
      try {
        entry = schemaEntry(relPath);
      } catch (err) {
        error(check, `JSON inválido em ${relPath}: ${err.message}`, relPath);
        continue;
      }
      schemaCount++;
      if (entry.schema.$schema !== 'https://json-schema.org/draft/2020-12/schema') {
        warn(check, `${name} sem "$schema" draft 2020-12 (achou ${JSON.stringify(entry.schema.$schema ?? null)})`, relPath);
      }
      if (!entry.schema.type && !entry.schema.properties && !entry.schema.required) {
        warn(check, `${name} sem type/properties/required na raiz; forma não verificável`, relPath);
      }
      for (const ref of collectRefs(entry.schema)) {
        const problem = refProblem(entry, ref);
        if (problem) error(check, `$ref "${ref}" ${problem}`, relPath);
      }
    }
  }

  // 7.2 Instância: cada fixture é validada contra o JSON Schema do seu par.
  let pairsOk = 0;
  for (const [fixture, schema] of INSTANCE_PAIRS) {
    if (!existsSync(abs(fixture))) {
      pending(check, `${fixture} ainda não existe`, fixture);
      continue;
    }
    if (!existsSync(abs(schema))) {
      pending(check, `${schema} ainda não existe`, schema);
      continue;
    }
    let entry;
    let data;
    try {
      entry = schemaEntry(schema);
      data = JSON.parse(readFileSync(abs(fixture), 'utf8'));
    } catch (err) {
      error(check, `não consegui ler ${fixture} × ${schema}: ${err.message}`, fixture);
      continue;
    }
    const errs = validateInstance(entry, data);
    if (errs.length > 0) {
      const head = errs.slice(0, 3).join(' | ');
      const more = errs.length > 3 ? ` (+${errs.length - 3})` : '';
      error(check, `${fixture} não valida contra ${schema}: ${head}${more}`, fixture);
    } else {
      pairsOk++;
    }
  }

  // 7.2.b Prova de dente: instância inválida precisa FALHAR de forma observável.
  let invalidOk = 0;
  for (const [fixture, schema] of INVALID_INSTANCE_PAIRS) {
    if (!existsSync(abs(fixture))) {
      pending(check, `${fixture} ainda não existe`, fixture);
      continue;
    }
    if (!existsSync(abs(schema))) {
      pending(check, `${schema} ainda não existe`, schema);
      continue;
    }
    let entry;
    let data;
    try {
      entry = schemaEntry(schema);
      data = JSON.parse(readFileSync(abs(fixture), 'utf8'));
    } catch (err) {
      error(check, `não consegui ler ${fixture} × ${schema}: ${err.message}`, fixture);
      continue;
    }
    const errs = validateInstance(entry, data);
    if (errs.length === 0) {
      error(check, `${fixture} deveria ser RECUSADA por ${schema} (prova de dente), mas validou`, fixture);
    } else {
      invalidOk++;
    }
  }

  // 7.3 Forma canônica de SCHEMAS §2: `output` singular no pedido, `outputs[]` no done.
  for (const relPath of REQUEST_FIXTURES) {
    if (!existsSync(abs(relPath))) {
      pending(check, `${relPath} ainda não existe`, relPath);
      continue;
    }
    const data = parseJson(relPath, check);
    if (!data) continue;
    const missing = REQUEST_REQUIRED_CANON.filter((key) => !(key in data));
    if (missing.length) error(check, `pedido sem campo canônico de SCHEMAS §2.1: ${missing.join(', ')}`, relPath);
    if ('outputs' in data) error(check, 'pedido com "outputs"; SCHEMAS §2.1 usa "output" singular', relPath);
    if (data.output !== undefined && (typeof data.output !== 'object' || Array.isArray(data.output))) {
      error(check, '"output" do pedido não é objeto', relPath);
    }
  }
  for (const relPath of DONE_FIXTURES) {
    if (!existsSync(abs(relPath))) {
      pending(check, `${relPath} ainda não existe`, relPath);
      continue;
    }
    const data = parseJson(relPath, check);
    if (!data) continue;
    if ('output' in data) error(check, 'done com "output" singular; SCHEMAS §2.2 usa outputs[]', relPath);
    if (!Array.isArray(data.outputs) || data.outputs.length === 0) {
      error(check, 'done sem outputs[] (pelo menos um item)', relPath);
      continue;
    }
    data.outputs.forEach((item, i) => {
      const missing = DONE_OUTPUT_ITEM_REQUIRED.filter((key) => !(key in (item ?? {})));
      if (missing.length) error(check, `outputs[${i}] sem: ${missing.join(', ')}`, relPath);
    });
  }

  // 7.3.b Os próprios schemas declaram a forma canônica.
  const schemaRequired = [
    ['docs/render/schemas/job-request.schema.json', 'output', 'outputs'],
    ['tests/render/benchmark/request.schema.json', 'output', 'outputs'],
    ['docs/render/schemas/job-done.schema.json', 'outputs', 'output'],
  ];
  for (const [relPath, mustHave, mustNotHave] of schemaRequired) {
    if (!existsSync(abs(relPath))) {
      pending(check, `${relPath} ainda não existe`, relPath);
      continue;
    }
    let entry;
    try {
      entry = schemaEntry(relPath);
    } catch {
      continue; // JSON inválido já reportado em 7.1/6.x
    }
    if (!(entry.schema.required ?? []).includes(mustHave)) {
      error(check, `schema sem "${mustHave}" em required (forma canônica de SCHEMAS §2)`, relPath);
    }
    const forbidden = entry.schema.properties?.[mustNotHave];
    if (forbidden !== undefined && forbidden !== false) {
      error(check, `schema aceita "${mustNotHave}" como objeto; SCHEMAS §2 proíbe no ${mustHave === 'output' ? 'done' : 'pedido'}`, relPath);
    }
  }

  // 7.4 Espelho case.schema.json: docs × tests, ignorando $id/$schema/description.
  const mirror = ['docs/render/schemas/case.schema.json', 'tests/render/benchmark/case.schema.json'];
  if (mirror.every((f) => existsSync(abs(f)))) {
    const normalize = (relPath) => {
      const copy = { ...schemaEntry(relPath).schema };
      delete copy.$id;
      delete copy.$schema;
      delete copy.description;
      return JSON.stringify(copy);
    };
    try {
      if (normalize(mirror[0]) !== normalize(mirror[1])) {
        error(check, 'case.schema.json difere de docs/render/schemas/case.schema.json (espelho sem sincronia)', mirror[1]);
      }
    } catch (err) {
      error(check, `não consegui comparar os espelhos de case.schema.json: ${err.message}`, mirror[1]);
    }
  }

  // 7.5 Cópias docs × tests: as duas famílias do benchmark têm de concordar na forma.
  const COPY_PAIRS = [
    {
      what: 'required do request',
      docs: 'docs/render/schemas/job-request.schema.json',
      tests: 'tests/render/benchmark/request.schema.json',
      pick: (data) => [...(data.required ?? [])].sort(),
    },
    {
      what: 'required do case',
      docs: 'docs/render/schemas/case.schema.json',
      tests: 'tests/render/benchmark/case.schema.json',
      pick: (data) => [...(data.required ?? [])].sort(),
    },
    {
      what: 'chaves de topo do still request',
      docs: 'docs/render/fixtures/still.request.json',
      tests: 'tests/render/fixtures/still-request.json',
      pick: (data) => Object.keys(data).sort(),
    },
  ];
  let copiesOk = 0;
  for (const copy of COPY_PAIRS) {
    if (!existsSync(abs(copy.docs)) || !existsSync(abs(copy.tests))) {
      pending(check, `cópia incompleta (${copy.docs} × ${copy.tests}); nada a comparar`, copy.tests);
      continue;
    }
    let fromDocs;
    let fromTests;
    try {
      fromDocs = copy.pick(JSON.parse(readFileSync(abs(copy.docs), 'utf8')));
      fromTests = copy.pick(JSON.parse(readFileSync(abs(copy.tests), 'utf8')));
    } catch (err) {
      error(check, `não consegui comparar as cópias de ${copy.what}: ${err.message}`, copy.tests);
      continue;
    }
    if (JSON.stringify(fromDocs) !== JSON.stringify(fromTests)) {
      error(
        check,
        `cópias divergem em ${copy.what}: docs=[${fromDocs.join(', ')}] × tests=[${fromTests.join(', ')}]`,
        copy.tests,
      );
    } else {
      copiesOk++;
    }
  }

  const clean = results.every((r) => !(r.check === check && r.severity === 'error'));
  if (clean && schemaCount > 0 && pairsOk > 0) {
    ok(
      check,
      `${schemaCount} schema(s) com $ref resolvível; ${pairsOk}/${INSTANCE_PAIRS.length} fixture(s) válido(s); ${invalidOk}/${INVALID_INSTANCE_PAIRS.length} inválida(s) recusada(s) (prova de dente); forma canônica §2 e ${copiesOk}/${COPY_PAIRS.length} cópia(s) docs×tests conferida(s)`,
    );
  }
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

checkSceneSource();
checkProtocolNoPixels();
checkPassOrder();
checkConstantProvenance();
checkFeaturesAndFlags();
checkFixturesAndBudgets();
checkSchemasAndFixtures();

const order = { error: 0, warn: 1, pending: 2, ok: 3 };
results.sort((a, b) => order[a.severity] - order[b.severity]);

const label = { error: 'ERRO ', warn: 'AVISO', pending: 'PEND ', ok: 'OK   ' };
console.log('check-render-contracts — F0.23 (governança, CI e benchmark)');
console.log(`raiz: ${ROOT}`);
console.log(`modo: ${STRICT ? 'strict (gate)' : 'relatório'}\n`);

for (const result of results) {
  const file = result.file ? ` [${result.file}]` : '';
  console.log(`${label[result.severity]} ${result.check}: ${result.message}${file}`);
}

const counts = {
  error: results.filter((r) => r.severity === 'error').length,
  warn: results.filter((r) => r.severity === 'warn' && !r.exempt).length,
  warnExempt: results.filter((r) => r.severity === 'warn' && r.exempt).length,
  pending: results.filter((r) => r.severity === 'pending').length,
  ok: results.filter((r) => r.severity === 'ok').length,
};
const failed = counts.error > 0 || (STRICT && counts.warn > 0);

const warnTotal = counts.warn + counts.warnExempt;
const warnLabel = counts.warnExempt > 0 ? `${warnTotal} (isento ${counts.warnExempt})` : `${warnTotal}`;
console.log(`\nResumo: ${counts.error} erro(s), ${warnLabel} aviso(s), ${counts.pending} pendente(s), ${counts.ok} ok.`);
if (counts.pending > 0) {
  console.log('Pendente = artefato planejado que ainda não existe; não reprova na F0.');
}
if (counts.warnExempt > 0) {
  console.log(`Isento = débito declarado (${counts.warnExempt}); visível no relatório e não reprova no --strict (ver docs/render/CI.md §3).`);
}
if (STRICT && counts.warn > 0) {
  console.log('Modo strict: aviso NÃO isento conta como reprovação.');
}
console.log(failed ? 'RESULTADO: REPROVADO' : 'RESULTADO: APROVADO');

if (JSON_OUT) {
  console.log(JSON.stringify({ strict: STRICT, failed, counts, results }, null, 2));
}

process.exit(failed ? 1 : 0);
