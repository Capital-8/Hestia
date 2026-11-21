#!/usr/bin/env node
// F1.1 — fronteiras do workspace `crates/render` (ARQUITETURA-RUST §2.4).
//
// Confere as oito regras de dependência verificáveis do documento, usando `cargo metadata`
// para a matriz de dependências (fonte única, sem parser de TOML caseiro) e varrendo o código
// Rust para as regras que não são só de manifest:
//
//   1. `render-core` não depende de nenhum outro crate do workspace;
//   2. `render-protocol` só depende de `render-core` (e de crates de serialização);
//   3. `render-raster`/`render-atmosphere`/`render-post` não dependem de `render-service`;
//   4. `render-atmosphere` e `render-post` não dependem um do outro;
//   5. só `render-service` conhece todos os passes e fala com o host;
//   6. nenhum tipo de `wgpu` aparece em `render-protocol`;
//   7. `render-wasm` não liga a feature `native` de `render-service`;
//   8. `render-rt` não é dependência obrigatória da v1.
//
// Uso: `node scripts/check-render-boundaries.mjs` (exit 0 = ok; exit 1 = violação).
// Sem dependências npm: Node puro + `cargo` no PATH (o gate Rust já exige cargo).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE = path.join(ROOT, 'crates/render');
const MANIFEST = path.join(WORKSPACE, 'Cargo.toml');

// Ordem e composição da ARQUITETURA-RUST §2.1. `render-rt` é v2/F6 e não entra agora.
const EXPECTED = [
  'render-core',
  'render-protocol',
  'render-raster',
  'render-atmosphere',
  'render-post',
  'render-service',
  'render-wasm',
];
const WORKSPACE_CRATES = new Set(EXPECTED);
// Regra 2: serialização/erro são a exceção declarada do `render-protocol`.
const PROTOCOL_EXTERNAL_ALLOW = new Set(['serde', 'serde_json', 'serde_bytes', 'thiserror']);
// Regra 5: nada além do serviço pode abrir socket/falar o protocolo de host.
const HOST_ACCESS_RE = /\b(?:std::net|tungstenite|TcpListener|TcpStream|WebSocket|tokio::net)\b/;
// Regra 6: qualquer menção a `wgpu` no protocolo (tipo, caminho ou dependência).
const WGPU_RE = /\bwgpu\b/;

const errors = [];
const passes = [];

function fail(rule, message) {
  errors.push({ rule, message });
}

function pass(rule, message) {
  passes.push({ rule, message });
}

function crateDir(name) {
  return path.join(WORKSPACE, name);
}

function readCrateFile(name, rel) {
  return readFileSync(path.join(crateDir(name), rel), 'utf8');
}

function* walkRust(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir).sort()) {
    const file = path.join(dir, entry);
    const st = statSync(file);
    if (st.isDirectory()) yield* walkRust(file);
    else if (entry.endsWith('.rs')) yield file;
  }
}

// Remove comentários para não acusar documentação que apenas cita o termo proibido.
function codeOnly(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

function matchingLines(name, regex) {
  const hits = [];
  for (const file of walkRust(path.join(crateDir(name), 'src'))) {
    const lines = codeOnly(readFileSync(file, 'utf8')).split(/\r?\n/);
    lines.forEach((line, i) => {
      if (regex.test(line)) hits.push(`${path.relative(ROOT, file)}:${i + 1} (${line.trim()})`);
    });
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Pré-condição 0: workspace completo e legível.
// ---------------------------------------------------------------------------

if (!existsSync(MANIFEST)) {
  console.error(`ERRO  workspace: não existe ${path.relative(ROOT, MANIFEST)}`);
  process.exit(1);
}

let metadata;
try {
  metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--no-deps', '--format-version', '1', '--manifest-path', MANIFEST], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }),
  );
} catch (err) {
  const detail = err?.code === 'ENOENT' ? '`cargo` não está no PATH' : String(err?.stderr ?? err?.message ?? err).trim();
  console.error(`ERRO  workspace: cargo metadata falhou (${detail})`);
  process.exit(1);
}

const packages = new Map(metadata.packages.map((pkg) => [pkg.name, pkg]));
const members = [...packages.keys()].sort();
const missing = EXPECTED.filter((name) => !packages.has(name));
const extra = members.filter((name) => !WORKSPACE_CRATES.has(name));

if (missing.length > 0) fail(0, `membros ausentes: ${missing.join(', ')}`);
if (extra.length > 0) fail(0, `membros não previstos na v1: ${extra.join(', ')}`);
for (const name of EXPECTED) {
  if (!packages.has(name)) continue;
  for (const rel of ['Cargo.toml', 'src/lib.rs', 'src/params.rs']) {
    if (!existsSync(path.join(crateDir(name), rel))) fail(0, `${name}/${rel} não existe`);
  }
}
if (!existsSync(path.join(crateDir('render-service'), 'src/main.rs'))) {
  fail(0, 'render-service/src/main.rs não existe');
}
if (errors.length === 0) pass(0, `workspace com os ${EXPECTED.length} membros da §2.1 (sem render-rt)`);

function depsOf(name) {
  const pkg = packages.get(name);
  return pkg ? pkg.dependencies : [];
}

function depNames(name) {
  return [...new Set(depsOf(name).map((dep) => dep.name))].sort();
}

function workspaceDepsOf(name) {
  return depNames(name).filter((dep) => WORKSPACE_CRATES.has(dep));
}

// ---------------------------------------------------------------------------
// Regra 1: render-core não depende de nenhum outro crate do workspace.
// ---------------------------------------------------------------------------

{
  const rule = 1;
  if (!packages.has('render-core')) {
    fail(rule, 'render-core ausente; regra não verificável');
  } else {
    const bad = workspaceDepsOf('render-core');
    if (bad.length > 0) fail(rule, `render-core depende de ${bad.join(', ')}; deve ser folha`);
    else pass(rule, 'render-core não depende de outro crate do workspace');
  }
}

// ---------------------------------------------------------------------------
// Regra 2: render-protocol só depende de render-core (+ serialização).
// ---------------------------------------------------------------------------

{
  const rule = 2;
  if (!packages.has('render-protocol')) {
    fail(rule, 'render-protocol ausente; regra não verificável');
  } else {
    const badWorkspace = workspaceDepsOf('render-protocol').filter((dep) => dep !== 'render-core');
    const badExternal = depNames('render-protocol').filter(
      (dep) => !WORKSPACE_CRATES.has(dep) && !PROTOCOL_EXTERNAL_ALLOW.has(dep),
    );
    if (badWorkspace.length > 0) fail(rule, `render-protocol depende de ${badWorkspace.join(', ')}`);
    if (badExternal.length > 0) fail(rule, `render-protocol depende de crate externo não declarado: ${badExternal.join(', ')}`);
    if (badWorkspace.length === 0 && badExternal.length === 0) {
      pass(rule, 'render-protocol depende só de render-core (e da allowlist de serialização)');
    }
  }
}

// ---------------------------------------------------------------------------
// Regra 3: raster/atmosphere/post não dependem de render-service.
// ---------------------------------------------------------------------------

{
  const rule = 3;
  const leaves = ['render-raster', 'render-atmosphere', 'render-post'];
  const bad = [];
  for (const name of leaves) {
    if (!packages.has(name)) {
      bad.push(`${name} ausente`);
      continue;
    }
    if (depNames(name).includes('render-service')) bad.push(`${name} → render-service`);
  }
  if (bad.length > 0) fail(rule, bad.join('; '));
  else pass(rule, 'raster, atmosphere e post não dependem de render-service');
}

// ---------------------------------------------------------------------------
// Regra 4: atmosphere × post não se conhecem.
// ---------------------------------------------------------------------------

{
  const rule = 4;
  const bad = [];
  if (depNames('render-atmosphere').includes('render-post')) bad.push('render-atmosphere → render-post');
  if (depNames('render-post').includes('render-atmosphere')) bad.push('render-post → render-atmosphere');
  if (bad.length > 0) fail(rule, bad.join('; '));
  else pass(rule, 'atmosphere e post não dependem um do outro');
}

// ---------------------------------------------------------------------------
// Regra 5: só o serviço conhece todos os passes e fala com o host.
// ---------------------------------------------------------------------------

{
  const rule = 5;
  const passes3 = ['render-raster', 'render-atmosphere', 'render-post'];
  const owners = members.filter((name) => passes3.every((dep) => depNames(name).includes(dep)));
  const badOwners = owners.filter((name) => name !== 'render-service');
  if (badOwners.length > 0) fail(rule, `conhecem todos os passes fora do serviço: ${badOwners.join(', ')}`);
  if (!owners.includes('render-service')) fail(rule, 'render-service não depende de raster+atmosphere+post');

  const badAccess = [];
  for (const name of EXPECTED) {
    if (name === 'render-service' || !packages.has(name)) continue;
    for (const hit of matchingLines(name, HOST_ACCESS_RE)) badAccess.push(`${name}: ${hit}`);
  }
  if (badAccess.length > 0) fail(rule, `acesso a host fora de render-service:\n  ${badAccess.join('\n  ')}`);
  if (badOwners.length === 0 && owners.includes('render-service') && badAccess.length === 0) {
    pass(rule, 'só render-service conhece todos os passes e fala com o host');
  }
}

// ---------------------------------------------------------------------------
// Regra 6: nenhum tipo de wgpu em render-protocol.
// ---------------------------------------------------------------------------

{
  const rule = 6;
  if (!packages.has('render-protocol')) {
    fail(rule, 'render-protocol ausente; regra não verificável');
  } else {
    const hits = matchingLines('render-protocol', WGPU_RE);
    const dep = depNames('render-protocol').filter((name) => name === 'wgpu' || name === 'render-raster');
    if (hits.length > 0) fail(rule, `wgpu no protocolo:\n  ${hits.join('\n  ')}`);
    if (dep.length > 0) fail(rule, `render-protocol depende de ${dep.join(', ')} (que traz GPU)`);
    if (hits.length === 0 && dep.length === 0) pass(rule, 'render-protocol não menciona wgpu nem depende de GPU');
  }
}

// ---------------------------------------------------------------------------
// Regra 7: render-wasm não liga native em render-service.
// ---------------------------------------------------------------------------

{
  const rule = 7;
  const wasm = packages.get('render-wasm');
  let ok = true;
  if (!wasm) {
    fail(rule, 'render-wasm ausente; regra não verificável');
    ok = false;
  } else {
    const dep = depsOf('render-wasm').find((entry) => entry.name === 'render-service');
    if (!dep) {
      fail(rule, 'render-wasm não depende de render-service');
      ok = false;
    } else {
      const features = dep.features ?? [];
      if (dep.uses_default_features !== false) {
        fail(rule, 'render-wasm liga as features padrão de render-service (native)');
        ok = false;
      }
      if (!features.includes('web')) {
        fail(rule, 'render-wasm não pede a feature web de render-service');
        ok = false;
      }
      if (features.includes('native')) {
        fail(rule, 'render-wasm pede a feature native de render-service');
        ok = false;
      }
    }
    const service = packages.get('render-service');
    const webFeature = service?.features?.web ?? [];
    const nativeLeak = webFeature.filter((entry) => entry === 'native' || entry.endsWith('/native'));
    if (nativeLeak.length > 0) {
      fail(rule, `render-service/web liga native: ${nativeLeak.join(', ')}`);
      ok = false;
    }
  }
  if (ok) pass(rule, 'render-wasm usa render-service/web e não liga native');
}

// ---------------------------------------------------------------------------
// Regra 8: render-rt não é dependência obrigatória da v1.
// ---------------------------------------------------------------------------

{
  const rule = 8;
  const required = [];
  for (const name of members) {
    for (const dep of depsOf(name)) {
      if (dep.name === 'render-rt' && dep.optional !== true) required.push(`${name} → render-rt`);
    }
  }
  if (packages.has('render-rt')) required.push('render-rt está nos membros do workspace');
  if (required.length > 0) fail(rule, required.join('; '));
  else pass(rule, 'render-rt ausente da v1 e nenhuma dependência obrigatória');
}

// ---------------------------------------------------------------------------
// Relatório.
// ---------------------------------------------------------------------------

for (const item of passes.sort((a, b) => a.rule - b.rule)) {
  console.log(`OK    regra ${item.rule}/8: ${item.message}`);
}
for (const item of errors) {
  console.error(`ERRO  regra ${item.rule}/8: ${item.message}`);
}

if (errors.length > 0) {
  console.error(`\nFronteiras: ${errors.length} erro(s) — reprovado.`);
  process.exit(1);
}
console.log(`\nFronteiras: ${passes.filter((item) => item.rule >= 1).length}/8 regras ok, 0 erro(s).`);
