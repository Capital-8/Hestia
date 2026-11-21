#!/usr/bin/env node
/**
 * Regenera `tests/render/contract/fixtures/rust.oracle.json` a partir do **Rust de verdade**.
 *
 * Uso: `npx vite-node scripts/gen-render-oracle.mts`
 *
 * Os quadros são construídos pelo mesmo módulo TS que o teste usa (`oracleCases.ts`), então o
 * oráculo cobre exatamente os casos comparados. O gerador cria um crate descartável fora do
 * repositório, compila contra `render-protocol`/`render-core` por `path` e grava o JSON.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorCaseFrames, featureCaseFrames } from '../tests/render/contract/oracleCases.ts';
import { FIXTURES, fixtureText, settingsSetFrame } from '../tests/render/contract/helpers.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const ORACLE_PATH = path.join(ROOT, 'tests/render/contract/fixtures/rust.oracle.json');
const TMP_ROOT = existsSync('/tmp/opencode') ? '/tmp/opencode' : tmpdir();

interface FixtureEntry { name: string; frame: string }

const FIXTURE_NAMES = [
  FIXTURES.helloFeatures,
  FIXTURES.helloMinimal,
  FIXTURES.helloWeb,
  FIXTURES.stillRequest,
  FIXTURES.stillDone,
  'still.request.unknown.json',
] as const;

const fixtures: FixtureEntry[] = FIXTURE_NAMES.map((name) => ({ name, frame: fixtureText(name) }));
// `settings.set.json` não existe em disco: o quadro sintético é construído por `settingsSetFrame`.
fixtures.push({ name: 'settings.set.json', frame: settingsSetFrame() });

const baseSettings = fixtureText(FIXTURES.settings);
const input = {
  settings: {
    base: baseSettings,
    integer: baseSettings.replace('"timeOfDay": 14.0', '"timeOfDay": 14'),
    versionFloat: baseSettings.replace('"version": 1', '"version": 1.0'),
  },
  fixtures,
  errorCases: errorCaseFrames(),
  featureCases: featureCaseFrames(),
};

const work = mkdtempSync(path.join(TMP_ROOT, 'hestia-f15-oracle-'));
mkdirSync(path.join(work, 'src'), { recursive: true });
const cargo = `[package]
name = "f15-oracle"
version = "0.1.0"
edition = "2021"

[dependencies]
render-protocol = { path = ${JSON.stringify(path.join(ROOT, 'crates/render/render-protocol'))} }
render-core = { path = ${JSON.stringify(path.join(ROOT, 'crates/render/render-core'))} }
serde = { version = "1.0.229", features = ["derive"] }
serde_json = "1.0.154"

[workspace]
`;
writeFileSync(path.join(work, 'Cargo.toml'), cargo);
writeFileSync(path.join(work, 'src/main.rs'), readFileSync(path.join(HERE, 'render-oracle/main.rs'), 'utf8'));
writeFileSync(path.join(work, 'input.json'), JSON.stringify(input));
const outputPath = path.join(work, 'output.json');

console.log(`oráculo: compilando harness Rust em ${work}`);
execFileSync('cargo', ['run', '--quiet', '--manifest-path', path.join(work, 'Cargo.toml'), '--', path.join(work, 'input.json'), outputPath], {
  stdio: 'inherit',
  env: { ...process.env, CARGO_TARGET_DIR: path.join(TMP_ROOT, 'hestia-f15-oracle-target') },
});

const generated = JSON.parse(readFileSync(outputPath, 'utf8')) as {
  settingsCanonical: string;
  settingsHash: string;
  settingsHashInteger: string;
  settingsHashVersionFloat: string;
  fixtures: Record<string, { decoded: string; reencoded: Record<string, unknown> }>;
  errorCases: Record<string, unknown>;
  featureCases: Record<string, unknown>;
};

const helloSummary = (name: string): { features: string[]; texture: boolean; web: boolean; shm: boolean; preview: string } => {
  const render = (generated.fixtures[name]?.reencoded.render ?? {}) as Record<string, unknown>;
  return {
    features: render.features as string[],
    texture: render.texture !== undefined,
    web: render.web !== undefined,
    shm: render.shm !== undefined,
    preview: render.preview as string,
  };
};

const oracle = {
  _source:
    'Gerado pelo Rust real por `npx vite-node scripts/gen-render-oracle.mts` (render-protocol decode_str + render-core settings_hash) sobre os quadros de `tests/render/contract/oracleCases.ts`. Não editar à mão: rode o gerador e revise o diff.',
  settingsCanonical: generated.settingsCanonical,
  settingsHash: generated.settingsHash,
  settingsHashInteger: generated.settingsHashInteger,
  settingsHashVersionFloat: generated.settingsHashVersionFloat,
  fixtures: generated.fixtures,
  errorCases: generated.errorCases,
  featureCases: generated.featureCases,
  helloFeatures: helloSummary(FIXTURES.helloFeatures),
  helloMinimal: helloSummary(FIXTURES.helloMinimal),
};

writeFileSync(ORACLE_PATH, `${JSON.stringify(oracle, null, 2)}\n`);
console.log(`oráculo gravado: ${path.relative(ROOT, ORACLE_PATH)} (${Object.keys(generated.errorCases).length} casos de erro, ${Object.keys(generated.featureCases).length} de feature)`);
