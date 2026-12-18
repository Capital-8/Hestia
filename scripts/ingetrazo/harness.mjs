#!/usr/bin/env node
// Harness local para abrir/validar arquivos .igz no IngeTrazo headless.
// Autocontido: apenas Node stdlib. O binário do IngeTrazo vive FORA do repo
// (por padrão em /tmp/opencode/ingetrazo/IngeTrazo-0.6.6/ingetrazo, ou no
// caminho indicado por INGETRAZO_BIN / --bin).
//
// Uso:
//   node scripts/ingetrazo/harness.mjs <arquivo.igz> [--json]
//        [--export-arquivo=<saida.ifc|.glb|...>] [--timeout=<ms>] [--bin=<caminho>]

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_BINARY_CANDIDATES = [
  '/tmp/opencode/ingetrazo/IngeTrazo-0.6.6/ingetrazo',
  '/tmp/opencode/ingetrazo/ingetrazo',
];

function parseArgs(argv) {
  const opts = {
    file: null,
    json: false,
    exports: [],
    timeoutMs: Number(process.env.INGETRAZO_HARNESS_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
    binary: process.env.INGETRAZO_BIN || null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      opts.json = true;
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--export-arquivo' || arg.startsWith('--export-arquivo=')) {
      const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      if (!value) throw new Error('--export-arquivo exige um caminho de saída');
      opts.exports.push(value);
    } else if (arg === '--timeout' || arg.startsWith('--timeout=')) {
      const raw = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      const ms = Number(raw);
      if (!Number.isFinite(ms) || ms <= 0) throw new Error(`timeout inválido: ${raw}`);
      opts.timeoutMs = ms;
    } else if (arg === '--bin' || arg.startsWith('--bin=')) {
      const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      if (!value) throw new Error('--bin exige um caminho');
      opts.binary = value;
    } else if (arg.startsWith('-')) {
      throw new Error(`opção desconhecida: ${arg}`);
    } else if (!opts.file) {
      opts.file = arg;
    } else {
      throw new Error(`argumento inesperado: ${arg}`);
    }
  }
  return opts;
}

function usage() {
  return [
    'Uso: node scripts/ingetrazo/harness.mjs <arquivo.igz> [opções]',
    '',
    'Opções:',
    '  --json                 imprime o relatório em uma linha JSON compacta',
    '  --export-arquivo=ARQ    exporta via export_file (repetível: .ifc, .glb, .stl, .obj, .dae, .usdz...)',
    '  --timeout=MS           tempo máximo total (padrão 120000; env INGETRAZO_HARNESS_TIMEOUT_MS)',
    '  --bin=CAMINHO          binário do IngeTrazo (padrão env INGETRAZO_BIN ou /tmp/opencode/ingetrazo/...)',
    '  -h, --help             mostra esta ajuda',
    '',
    'Saída: JSON em stdout com "ok" verdadeiro/falso. Exit 0 se abriu e respondeu; != 0 caso contrário.',
  ].join('\n');
}

function resolveBinary(explicit) {
  const candidates = [];
  if (explicit) candidates.push(explicit);
  candidates.push(...DEFAULT_BINARY_CANDIDATES);
  for (const candidate of candidates) {
    let p = candidate;
    try {
      if (fs.statSync(p).isDirectory()) {
        const nested = path.join(p, 'IngeTrazo-0.6.6', 'ingetrazo');
        p = fs.existsSync(nested) ? nested : path.join(p, 'ingetrazo');
      }
      const st = fs.statSync(p);
      if (st.isFile() && (st.mode & 0o111) !== 0) return path.resolve(p);
    } catch {
      // tenta o próximo candidato
    }
  }
  throw new Error(
    `binário do IngeTrazo não encontrado (testei: ${candidates.join(', ')}). ` +
      'Defina INGETRAZO_BIN ou use --bin=CAMINHO.',
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve) => {
    let timer = null;
    const done = (code, signal) => {
      if (timer) clearTimeout(timer);
      child.removeListener('exit', onExit);
      resolve({ code, signal });
    };
    const onExit = (code, signal) => done(code, signal);
    child.once('exit', onExit);
    timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      resolve(null);
    }, timeoutMs);
    timer.unref?.();
  });
}

function tail(text, limit = 4000) {
  if (!text) return '';
  const trimmed = text.trim();
  return trimmed.length > limit ? `…${trimmed.slice(-limit)}` : trimmed;
}

// Fala com o bridge (127.0.0.1) como em scripts/ingetrazo_mcp.py: uma
// conexão TCP por chamada, uma linha JSON de requisição e uma de resposta.
function bridgeCall(port, request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let settled = false;
    let buffer = '';
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      fn(value);
    };
    const timer = setTimeout(() => {
      finish(reject, new Error(`timeout de ${timeoutMs}ms em ${request.tool}`));
    }, timeoutMs);
    timer.unref?.();

    socket.setEncoding('utf8');
    socket.on('connect', () => {
      socket.write(`${JSON.stringify(request)}\n`);
    });
    socket.on('data', (chunk) => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      clearTimeout(timer);
      const line = buffer.slice(0, newline);
      let reply;
      try {
        reply = JSON.parse(line);
      } catch {
        finish(reject, new Error(`resposta inválida do bridge em ${request.tool}: ${line.slice(0, 200)}`));
        return;
      }
      if (!reply || typeof reply !== 'object') {
        finish(reject, new Error(`resposta vazia do bridge em ${request.tool}`));
        return;
      }
      if (reply.id !== request.id) {
        finish(reject, new Error(`id de resposta divergente em ${request.tool}`));
        return;
      }
      if (typeof reply.ok !== 'boolean') {
        finish(reject, new Error(`resposta sem "ok" booleano em ${request.tool}`));
        return;
      }
      if (reply.ok && (!reply.result || typeof reply.result !== 'object')) {
        finish(reject, new Error(`resultado inválido do bridge em ${request.tool}`));
        return;
      }
      finish(resolve, reply);
    });
    socket.on('error', (err) => {
      clearTimeout(timer);
      finish(reject, err);
    });
    socket.on('close', () => {
      if (!settled) {
        clearTimeout(timer);
        finish(reject, new Error(`bridge fechou a conexão antes de responder ${request.tool}`));
      }
    });
  });
}

async function waitReady({ child, readyFile, deadline, logs }) {
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        `IngeTrazo encerrou antes do bridge ficar pronto (código ${child.exitCode ?? child.signalCode})` +
          (logs.stderrTail ? `\n${logs.stderrTail}` : ''),
      );
    }
    try {
      const text = fs.readFileSync(readyFile, 'utf8').trim();
      if (text) {
        const port = Number.parseInt(text, 10);
        if (Number.isInteger(port) && port > 0 && port < 65536) return port;
      }
    } catch {
      // ainda não existe
    }
    await sleep(75);
  }
  throw new Error('IngeTrazo não ficou pronto dentro do timeout');
}

function compactSummary({ documentInfo, queryModel, sceneInfo, takeoff }) {
  const source = queryModel || sceneInfo || {};
  const info = documentInfo || {};
  const scene = sceneInfo || {};
  const summary = {
    documentId: info.document_id ?? scene.document_id ?? null,
    instanceId: info.instance_id ?? scene.instance_id ?? null,
    modified: info.modified ?? scene.modified ?? null,
    saveFormat: info.save_format ?? scene.save_format ?? null,
    faces: source.faces ?? scene.faces ?? null,
    edges: source.edges ?? scene.edges ?? null,
    groups: source.groups ?? scene.groups ?? null,
    componentInstances: source.component_instances ?? scene.component_instances ?? null,
    groupNames: source.group_names ?? scene.group_names ?? [],
    materials: source.materials ?? scene.materials ?? [],
    layers: Array.isArray(scene.layers)
      ? scene.layers.map((l) => (typeof l === 'string' ? l : l.name))
      : (source.layers ?? []),
    dimensions: source.dimensions ?? scene.dimensions ?? null,
    sectionPlanes: source.section_planes ?? scene.section_planes ?? null,
    bounds: source.bounds ?? scene.bounds ?? null,
    sheets: Array.isArray(scene.sheets)
      ? scene.sheets.map((s) => ({ name: s.name, number: s.number, paper: s.paper }))
      : (info.sheets ?? []),
    scenes: scene.scenes ?? info.views ?? [],
    sceneShown: scene.scene_shown ?? null,
    georef: scene.georef ?? null,
    canRender: scene.can_render ?? null,
    takeoffElements: Array.isArray(takeoff?.elements) ? takeoff.elements.length : null,
  };
  return summary;
}

async function run(argv) {
  const started = Date.now();
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    return {
      report: { ok: false, errors: [String(err.message || err)], warnings: [] },
      exitCode: 2,
    };
  }
  if (opts.help) {
    process.stdout.write(`${usage()}\n`);
    return { report: null, exitCode: 0 };
  }
  if (!opts.file) {
    return {
      report: { ok: false, errors: ['informe o arquivo .igz', 'Uso: node scripts/ingetrazo/harness.mjs <arquivo.igz> [--json]'], warnings: [] },
      exitCode: 2,
    };
  }

  const file = path.resolve(opts.file);
  const report = {
    ok: false,
    file,
    binary: null,
    durationMs: 0,
    summary: null,
    documentInfo: null,
    queryModel: null,
    sceneInfo: null,
    takeoff: null,
    exports: [],
    warnings: [],
    errors: [],
    process: null,
  };

  const errors = report.errors;
  const warnings = report.warnings;
  let child = null;
  let tmpDir = null;

  const onSignal = (signal) => {
    if (child && child.exitCode === null) {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      throw new Error(`arquivo não encontrado: ${file}`);
    }
    const binary = resolveBinary(opts.binary);
    report.binary = binary;
    const deadline = started + opts.timeoutMs;

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hestia-ingetrazo-'));
    const readyFile = path.join(tmpDir, 'port');
    const logs = { stdout: '', stderr: '', stderrTail: '' };
    const args = [
      '--headless',
      '--ai-bridge',
      '--open', file,
      '--allow-save',
      '--save-format', 'json',
      '--allow-shutdown',
      '--port', '0',
      '--ready-file', readyFile,
      '--exit-on-stdin-eof',
    ];
    child = spawn(binary, args, { stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    child.stdin.on('error', () => { /* o filho pode encerrar antes; --exit-on-stdin-eof cuida */ });
    child.stdout.on('data', (d) => {
      logs.stdout += d.toString();
      if (logs.stdout.length > 100_000) logs.stdout = logs.stdout.slice(-50_000);
    });
    child.stderr.on('data', (d) => {
      logs.stderr += d.toString();
      if (logs.stderr.length > 100_000) logs.stderr = logs.stderr.slice(-50_000);
      logs.stderrTail = tail(logs.stderr, 4000);
    });

    let port;
    try {
      port = await waitReady({ child, readyFile, deadline, logs });
    } catch (err) {
      if (logs.stderrTail) err.message += `\n${logs.stderrTail}`;
      throw err;
    }

    let seq = 0;
    const call = async (tool, args = {}, extra = {}, callTimeoutMs = Math.max(1000, deadline - Date.now())) => {
      const request = { id: ++seq, tool, args, ...extra };
      const reply = await bridgeCall(port, request, callTimeoutMs);
      if (!reply.ok) {
        throw new Error(`bridge recusou ${tool}: ${reply.error ?? 'erro sem mensagem'}`);
      }
      return reply.result;
    };
    const callOptional = async (tool, args = {}, extra = {}) => {
      try {
        return { ok: true, result: await call(tool, args, extra) };
      } catch (err) {
        return { ok: false, error: String(err.message || err) };
      }
    };

    // list_documents não exige document_id; identifica a janela headless.
    const docsResult = await call('list_documents', {});
    const docs = Array.isArray(docsResult.documents) ? docsResult.documents : [];
    const doc = docs.find((d) => {
      if (!d?.path) return false;
      try { return path.resolve(d.path) === file || fs.realpathSync(d.path) === fs.realpathSync(file); } catch { return false; }
    }) || (docs.length === 1 ? docs[0] : null);
    if (!doc || !doc.instance_id || !doc.document_id) {
      throw new Error(`documento aberto não apareceu em list_documents (${docs.length} documento(s))`);
    }
    const extra = { instance_id: doc.instance_id, document_id: doc.document_id };

    const documentInfo = await call('document_info', {}, extra);
    report.documentInfo = documentInfo;

    const queryModel = await call('query_model', {}, extra);
    report.queryModel = queryModel;

    const sceneInfoRes = await callOptional('get_scene_info', {}, extra);
    if (sceneInfoRes.ok) report.sceneInfo = sceneInfoRes.result;
    else warnings.push(`get_scene_info falhou: ${sceneInfoRes.error}`);

    const takeoffRes = await callOptional('get_takeoff', {}, extra);
    if (takeoffRes.ok) report.takeoff = takeoffRes.result;
    else warnings.push(`get_takeoff falhou: ${takeoffRes.error}`);

    // Exportações opcionais: feitas enquanto o documento está aberto.
    for (const exportPath of opts.exports) {
      const abs = path.resolve(exportPath);
      const entry = { path: abs, ok: false, result: null, error: null };
      try {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        const result = await call('export_file', { path: abs }, extra);
        entry.ok = true;
        entry.result = result;
      } catch (err) {
        entry.error = String(err.message || err);
        errors.push(`export_file ${abs} falhou: ${entry.error}`);
      }
      report.exports.push(entry);
    }

    report.summary = compactSummary({
      documentInfo,
      queryModel,
      sceneInfo: report.sceneInfo,
      takeoff: report.takeoff,
    });

    // Encerramento limpo pelo protocolo (shutdown) quando permitido.
    try {
      const shutdown = await call('shutdown', {}, extra, Math.min(30_000, Math.max(2000, deadline - Date.now())));
      report.process = { ...(report.process || {}), shutdown };
    } catch (err) {
      warnings.push(`shutdown falhou: ${err.message || err}`);
    }

    report.ok = errors.length === 0;
  } catch (err) {
    errors.push(String(err.message || err));
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      try { child.stdin?.end(); } catch { /* ignore */ }
      const exited = await waitForExit(child, 3000);
      if (!exited) {
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
        const term = await waitForExit(child, 1500);
        if (!term) {
          try { child.kill('SIGKILL'); } catch { /* ignore */ }
          await waitForExit(child, 1000);
        }
      }
    }
    if (child) {
      report.process = {
        ...(report.process || {}),
        exitCode: child.exitCode,
        signal: child.signalCode,
      };
    }
    if (tmpDir) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }

  report.durationMs = Date.now() - started;
  return { report, exitCode: report.ok ? 0 : 1 };
}

const { report, exitCode } = await run(process.argv.slice(2));
if (report !== null) {
  const compact = process.argv.includes('--json');
  process.stdout.write(`${JSON.stringify(report, null, compact ? 0 : 2)}\n`);
}
process.exitCode = exitCode;
