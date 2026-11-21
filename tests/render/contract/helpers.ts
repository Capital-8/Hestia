/**
 * Helpers de `tests/render/contract/parity.test.ts` (F1.5).
 *
 * As fixtures são cópias byte a byte de `docs/render/fixtures/` (ou vêm de `tests/render/fixtures/`)
 * mais os `hello.render.*` desta task. `rust.oracle.json` é o **oráculo** produzido pelo lado Rust
 * (`render-protocol` + `render-core`): canônico/hash, re-encode tipado e códigos de erro. O teste
 * decodifica/re-serializa os MESMOS JSON no TS e compara com esse oráculo — não é comparação de
 * string consigo mesma.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSettingsHash, type RenderSettings as ModelRenderSettings } from '@hestia/model';

export const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
/** Fixtures deliberadamente inválidas (prova de dente: o codec tem de recusá-las). */
export const INVALID_FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'invalid');
/** Fonte normativa das fixtures copiadas (`docs/render/fixtures`), relativa à raiz do repo. */
export const DOCS_FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/render/fixtures');
/** Fixtures de cena/câmera/benchmark compartilhadas em `tests/render/fixtures`. */
export const SHARED_FIXTURES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

/** Nome estável das fixtures de protocolo compartilhadas. */
export const FIXTURES = {
  settings: 'settings.default.json',
  stillRequest: 'still.request.json',
  stillDone: 'still.done.json',
  stillBench: 'still-request.json',
  camera: 'camera.json',
  sceneSnapshot: 'scene-snapshot.small.json',
  caseExample: 'case.example.json',
  helloFeatures: 'hello.render.features.json',
  helloMinimal: 'hello.render.minimal.json',
  helloWeb: 'hello.render.web.json',
  oracle: 'rust.oracle.json',
} as const;

export function fixtureText(name: string): string {
  return readFileSync(path.join(FIXTURES_DIR, name), 'utf8');
}

/** Byte a byte da cópia em `tests/render/contract/fixtures` e da fonte em `docs/render/fixtures`. */
export function docsFixtureText(name: string): string {
  return readFileSync(path.join(DOCS_FIXTURES_DIR, name), 'utf8');
}

/** Byte a byte da fonte em `tests/render/fixtures` (câmera, snapshot, benchmark). */
export function sharedFixtureText(name: string): string {
  return readFileSync(path.join(SHARED_FIXTURES_DIR, name), 'utf8');
}

/** Fixture inválida de `tests/render/contract/invalid` (prova de dente, R4). */
export function invalidFixtureText(name: string): string {
  return readFileSync(path.join(INVALID_FIXTURES_DIR, name), 'utf8');
}

export function fixtureJson<T = unknown>(name: string): T {
  return JSON.parse(fixtureText(name)) as T;
}

/** Names das fixtures decodificadas no oráculo Rust. */
export interface OracleFixture { decoded: string; reencoded: Record<string, unknown> }

/** Oráculo do lado Rust; gerado com `ProtocolLimits::desktop()` e `settings_hash()`. */
export interface RustOracle {
  settingsCanonical: string;
  settingsHash: string;
  settingsHashInteger: string;
  settingsHashVersionFloat: string;
  fixtures: Record<string, OracleFixture>;
  errorCases: Record<string, { ok: boolean; kind?: string; code?: string; fatal?: boolean }>;
  featureCases: Record<string, { ok: boolean; code?: string }>;
  helloFeatures: { features: string[]; texture: boolean; web: boolean; shm: boolean; preview: string };
  helloMinimal: { features: string[]; texture: boolean; web: boolean; shm: boolean; preview: string };
}

export const ORACLE = fixtureJson<RustOracle>(FIXTURES.oracle);

/** `settings.default.json` sem o `$schema` (metadado de fixture; o serde o ignora). */
export function defaultSettings(): Record<string, unknown> {
  const raw = fixtureJson<Record<string, unknown>>(FIXTURES.settings);
  delete raw.$schema;
  return raw;
}

/** Quadro `render.settings.set` canônico usado nos dois lados. */
export function settingsSetFrame(settings: Record<string, unknown> = defaultSettings(), seq = 11): string {
  return JSON.stringify({ t: 'render.settings.set', seq, settingsRev: 7, settings });
}

/** `render.still.request` base (docs) sem `$schema`, opcionalmente alterado por um caso. */
export function stillRequestFrame(mutate?: (value: Record<string, unknown>) => void, options: { refreshHash?: boolean } = {}): string {
  const raw = fixtureJson<Record<string, unknown>>(FIXTURES.stillRequest);
  delete raw.$schema;
  mutate?.(raw);
  // O hash do fixture acompanha o settings mutado; casos que provam hash errado passam
  // `refreshHash:false` e escrevem o valor depois.
  if (options.refreshHash !== false && typeof raw.settings === 'object' && raw.settings !== null) {
    try {
      raw.settingsHash = renderSettingsHash(raw.settings as unknown as ModelRenderSettings);
    } catch {
      // Settings inválido é recusado pelo validador; não mascarar com erro de hash.
    }
  }
  return JSON.stringify(raw);
}

/** `render.job.done` base (docs) sem `$schema`, opcionalmente alterado por um caso. */
export function stillDoneFrame(mutate?: (value: Record<string, unknown>) => void): string {
  const raw = fixtureJson<Record<string, unknown>>(FIXTURES.stillDone);
  delete raw.$schema;
  mutate?.(raw);
  return JSON.stringify(raw);
}

/** Ordena objetos recursivamente para comparar JSON sem depender da ordem das chaves. */
export function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(obj).sort().map((key) => [key, sortDeep(obj[key])]));
  }
  return value;
}

/** Caminhos de todas as folhas de um objeto (`a.b[0].c`) — prova que nenhum campo se perdeu. */
export function leafPaths(value: unknown, prefix = '$'): string[] {
  if (Array.isArray(value)) return value.flatMap((item, i) => leafPaths(item, `${prefix}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leafPaths(child, `${prefix}.${key}`));
  }
  return [prefix];
}
