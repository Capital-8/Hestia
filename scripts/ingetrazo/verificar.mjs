#!/usr/bin/env node
// Verificação autocontida do harness do IngeTrazo (Node stdlib, sem binários
// nem fixtures versionados). Gera um .igz mínimo em tmp, valida abertura e
// recusa de arquivo inválido. Pode receber um exemplo externo opcional:
//   node scripts/ingetrazo/verificar.mjs [caminho/exemplo.igz]

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const harness = path.join(here, 'harness.mjs');

function runHarness(args) {
  const res = spawnSync(process.execPath, [harness, ...args], { encoding: 'utf8', timeout: 180_000 });
  let report = null;
  try { report = JSON.parse(res.stdout); } catch { /* deixa null */ }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, report };
}

function cubeDocument() {
  const V = {
    '000': [0, 0, 0], '100': [2, 0, 0], '110': [2, 3, 0], '010': [0, 3, 0],
    '001': [0, 0, 1], '101': [2, 0, 1], '111': [2, 3, 1], '011': [0, 3, 1],
  };
  // 6 quadras CCW vistas de fora (normal para fora pela regra da mão direita).
  const quads = [
    ['000', '010', '110', '100'],
    ['001', '101', '111', '011'],
    ['000', '100', '101', '001'],
    ['010', '011', '111', '110'],
    ['000', '001', '011', '010'],
    ['100', '110', '111', '101'],
  ];
  const faces = quads.map((q, i) => ({
    vertices: q.map((k) => V[k]),
    color: [0.8, 0.6, 0.4],
    mat: 'Argila',
    ...(i === 0 ? { ifc: { class: 'IfcSlab', name: 'Laje' }, layer: 'Laje' } : {}),
  }));
  const edgeKeys = [...new Set(quads.flatMap((q) => q.map((a, j) => [a, q[(j + 1) % q.length]].sort().join('|'))))];
  const edges = edgeKeys.map((k) => {
    const [a, b] = k.split('|');
    return { a: V[a], b: V[b] };
  });
  return {
    igz_format: 1,
    app_version: '0.6.6',
    scene: {
      edges,
      faces,
      layers: [{ name: 'Layer 0' }, { name: 'Laje', color: [0.7, 0.5, 0.3] }],
      materials: [{ name: 'Argila', color: [0.8, 0.6, 0.4] }],
    },
  };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hestia-ingetrazo-verify-'));
let failed = false;
try {
  const okFile = path.join(tmp, 'minimo.igz');
  fs.writeFileSync(okFile, JSON.stringify(cubeDocument(), null, 2));
  const okRes = runHarness([okFile, '--json']);
  const summary = okRes.report?.summary;
  const okChecks = [
    ['exit 0', okRes.status === 0],
    ['ok verdadeiro', okRes.report?.ok === true],
    ['6 faces', summary?.faces === 6],
    ['12 arestas', summary?.edges === 12],
    ['bounds min [0,0,0]', JSON.stringify(summary?.bounds?.min) === JSON.stringify([0, 0, 0])],
    ['bounds max [2,3,1]', JSON.stringify(summary?.bounds?.max) === JSON.stringify([2, 3, 1])],
    ['takeoff 1 elemento (IfcSlab)', summary?.takeoffElements === 1],
  ];

  const badFile = path.join(tmp, 'invalido.igz');
  fs.writeFileSync(badFile, 'isto não é um igz\n');
  const badRes = runHarness([badFile, '--json']);
  const badChecks = [
    ['exit != 0', badRes.status !== 0],
    ['ok falso', badRes.report?.ok === false],
    ['erro preenchido', Array.isArray(badRes.report?.errors) && badRes.report.errors.length > 0],
  ];

  const results = { minimo: {}, invalido: {}, exemplo: null };
  for (const [label, pass] of [...okChecks, ...badChecks.map(([l, p]) => [`inválido: ${l}`, p])]) {
    if (!pass) {
      failed = true;
      console.error(`FALHOU: ${label}`);
    }
  }
  results.minimo = okRes.report
    ? { ok: okRes.report.ok, summary: okRes.report.summary, errors: okRes.report.errors }
    : { raw: okRes.stdout, stderr: okRes.stderr };
  results.invalido = badRes.report
    ? { ok: badRes.report.ok, errors: badRes.report.errors }
    : { raw: badRes.stdout, stderr: badRes.stderr };

  const example = process.argv[2];
  if (example) {
    const exRes = runHarness([path.resolve(example), '--json']);
    if (exRes.status !== 0 || exRes.report?.ok !== true) {
      failed = true;
      console.error('FALHOU: exemplo externo não abriu');
    }
    results.exemplo = exRes.report
      ? { ok: exRes.report.ok, summary: exRes.report.summary, errors: exRes.report.errors }
      : { raw: exRes.stdout, stderr: exRes.stderr };
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
