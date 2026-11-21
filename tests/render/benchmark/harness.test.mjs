// Testes do harness de benchmark (F1.18b): exit codes, relatório e recusas, sem GPU.
// Rodar: node --test tests/render/benchmark/harness.test.mjs
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HARNESS = path.join(HERE, 'harness.mjs');

function fakeBin(dir, corpo) {
  const arquivo = path.join(dir, 'fake-sidecar.sh');
  writeFileSync(arquivo, `#!/bin/sh\n${corpo}\n`);
  chmodSync(arquivo, 0o755);
  return arquivo;
}

function rodar(args, env = {}) {
  return spawnSync(process.execPath, [HARNESS, ...args], {
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, ...env },
  });
}

const FAKE_OK = `
size=""
while [ $# -gt 0 ]; do
  case "$1" in
    --bench-size) size="$2"; shift 2 ;;
    *) shift ;;
  esac
done
w=\${size%x*}; h=\${size#*x}
mode=\${FAKE_MODE:-ok}
if [ "$mode" = "bad" ]; then echo "sem resultado"; exit 0; fi
ms=\${FAKE_FRAME_MS:-10}
if [ "$ms" = "50" ]; then fps=20; else fps=100; fi
echo '{"t":"bench.result","adapter":{"name":"Fake GPU","backend":"vulkan","deviceType":"discretegpu","driver":"fake-1","driverInfo":"fake","software":false},"width":'$w',"height":'$h',"triangles":123,"warmup":5,"runs":10,"framesMs":['$ms','$ms','$ms','$ms','$ms','$ms','$ms','$ms','$ms','$ms'],"medianMs":'$ms',"p95Ms":'$ms',"fps":'$fps',"drawCalls":1,"culled":0,"workingSetMiB":1,"version":"9.9.9"}'
`;

test('dry-run sai 0 e mede sem GPU não roda', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'hestia-harness-dry-'));
  const r = rodar(['--out', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Validação: 0 erro/);
  assert.ok(existsSync(path.join(out, 'harness-dry-run.json')));
});

test('cena inexistente sai 1', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'hestia-harness-scene-'));
  const r = rodar(['--scene', 'NAO-EXISTE', '--out', out]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /não existe em scenes/);
});

test('--measure sem binário válido sai 1 com mensagem útil', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'hestia-harness-bin-'));
  const r = rodar(['--measure', '--bin', path.join(out, 'nao-existe'), '--out', out]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /arquivo não encontrado/);
});

test('--measure grava run/report e sai 0 dentro do orçamento', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-harness-ok-'));
  const bin = fakeBin(dir, FAKE_OK);
  const out = path.join(dir, 'out');
  const r = rodar(['--measure', '--bin', bin, '--scene', 'REF-praca-v1', '--shot', 'S1-frontal', '--out', out]);
  assert.equal(r.status, 0, r.stderr);
  const run = path.join(out, 'run-fake-gpu-REF-praca-v1-S1-frontal.json');
  assert.ok(existsSync(run), 'run bruto por GPU/cena/shot');
  const registro = JSON.parse(readFileSync(run, 'utf8'));
  assert.equal(registro.kind, 'run');
  assert.equal(registro.case.preset, 'capture');
  assert.equal(registro.measurement.runs, 10);
  assert.equal(registro.measurement.framesMs.length, 10);
  assert.equal(registro.environment.version, '9.9.9');
  assert.equal(registro.evaluation.pass, true);
  const relatorio = readFileSync(path.join(out, 'report.md'), 'utf8');
  assert.match(relatorio, /Fake GPU/);
  assert.match(relatorio, /budgets\.json/);
  assert.match(relatorio, /S1-frontal/);
});

test('--measure sai 1 quando p95/fps estouram o orçamento', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-harness-fail-'));
  const bin = fakeBin(dir, FAKE_OK);
  const out = path.join(dir, 'out');
  const r = rodar(['--measure', '--bin', bin, '--scene', 'REF-praca-v1', '--shot', 'S1-frontal', '--out', out], { FAKE_FRAME_MS: '50' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /acima do orçamento/);
  const relatorio = readFileSync(path.join(out, 'report.md'), 'utf8');
  assert.match(relatorio, /FALHA/);
  assert.match(relatorio, /p95 50\.00 ms > 33\.3 ms/);
});

test('--measure sai 1 quando o sidecar não emite bench.result', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'hestia-harness-bad-'));
  const bin = fakeBin(dir, FAKE_OK);
  const out = path.join(dir, 'out');
  const r = rodar(['--measure', '--bin', bin, '--scene', 'REF-praca-v1', '--shot', 'S1-frontal', '--out', out], { FAKE_MODE: 'bad' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bench\.result/);
});
