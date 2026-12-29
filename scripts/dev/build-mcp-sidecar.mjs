#!/usr/bin/env node
// Compila a ponte MCP do Hestia como um executável único (sem repositório e sem runtime JavaScript instalado)
// e o copia para os binários externos do Tauri, ao lado do empacotamento do renderizador.
//
// Uso:
//   node scripts/dev/build-mcp-sidecar.mjs            # compila e copia (idempotente)
//   node scripts/dev/build-mcp-sidecar.mjs --check    # só verifica o binário e o externalBin
//
// Funciona no Linux, no Windows e no macOS: o empacotamento é nativo de cada host (o mesmo alvo do Tauri).
// O binário gerado fica em desktop/src-tauri/binaries/hestia-mcp-<triple>[.exe] e NÃO entra no git.
// Intermediários ficam no cache do usuário (HESTIA_MCP_CACHE_DIR ou ~/.cache/hestia-mcp-sidecar).

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENTRADA = path.join(RAIZ, 'tools', 'hestia-mcp', 'src', 'main.ts');
const CONF = path.join(RAIZ, 'desktop', 'src-tauri', 'tauri.conf.json');
const BINARIOS = path.join(RAIZ, 'desktop', 'src-tauri', 'binaries');
const NOME = 'hestia-mcp';
const CHECK = process.argv.includes('--check');

function erro(mensagem) {
  process.stderr.write(`[ERRO] ${mensagem}\n`);
  process.exit(1);
}

function aviso(mensagem) {
  process.stdout.write(`[AVISO] ${mensagem}\n`);
}

function ok(mensagem) {
  process.stdout.write(`[OK] ${mensagem}\n`);
}

function info(mensagem) {
  process.stdout.write(`[..] ${mensagem}\n`);
}

function cacheDir() {
  if (process.env.HESTIA_MCP_CACHE_DIR) return path.resolve(process.env.HESTIA_MCP_CACHE_DIR);
  const base = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? process.env.LOCALAPPDATA
    : path.join(homedir(), '.cache');
  return path.join(base, 'hestia-mcp-sidecar');
}

function detectarTriple() {
  const fixado = process.env.TARGET_TRIPLE?.trim();
  if (fixado) return fixado;
  const rustc = spawnSync('rustc', ['-vV'], { encoding: 'utf8' });
  if (rustc.status === 0) {
    const achado = /^host:\s*(\S+)/m.exec(rustc.stdout ?? '');
    if (achado) return achado[1];
  }
  const arq = process.arch === 'arm64' ? 'aarch64' : process.arch === 'ia32' ? 'i686' : process.arch;
  if (process.platform === 'win32') return `${arq}-pc-windows-msvc`;
  if (process.platform === 'darwin') return `${arq}-apple-darwin`;
  return `${arq}-unknown-linux-gnu`;
}

function conferirExternalBin() {
  if (!existsSync(CONF)) {
    aviso(`${CONF} não existe; pulando a checagem de externalBin`);
    return;
  }
  let conf;
  try {
    conf = JSON.parse(readFileSync(CONF, 'utf8'));
  } catch (e) {
    erro(`tauri.conf.json inválido: ${e instanceof Error ? e.message : String(e)}`);
  }
  const lista = Array.isArray(conf?.bundle?.externalBin) ? conf.bundle.externalBin : [];
  if (!lista.includes(`binaries/${NOME}`)) {
    erro(`tauri.conf.json não declara "binaries/${NOME}" em bundle.externalBin`);
  }
  ok(`tauri.conf.json declara bundle.externalBin = binaries/${NOME}`);
}

function alvoDoTriple(triple) {
  const exe = triple.includes('windows') ? '.exe' : '';
  return path.join(BINARIOS, `${NOME}-${triple}${exe}`);
}

function suportaBuildSea(nodeBin) {
  const ajuda = spawnSync(nodeBin, ['--help'], { encoding: 'utf8' });
  return ajuda.status === 0 && /--build-sea\b/.test(`${ajuda.stdout ?? ''}\n${ajuda.stderr ?? ''}`);
}

async function gerarBundle(destino) {
  let esbuild;
  try {
    esbuild = await import('esbuild');
  } catch {
    erro('esbuild não encontrado em node_modules; rode a instalação das dependências da raiz antes do build.');
  }
  await esbuild.build({
    entryPoints: [ENTRADA],
    outfile: destino,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    sourcemap: false,
    logLevel: 'silent',
  });
}

function gerarSea(nodeBin, bundle, saida) {
  if (!suportaBuildSea(nodeBin)) {
    erro(
      `o runtime em ${nodeBin} não tem --build-sea (versão ${process.version}); ` +
        'use um runtime JavaScript 26 ou mais novo para gerar o executável único da ponte.',
    );
  }
  const configPath = path.join(cacheDir(), `sea-${process.pid}.json`);
  writeFileSync(
    configPath,
    JSON.stringify({ main: bundle, output: saida, disableExperimentalSEAWarning: true }),
    'utf8',
  );
  try {
    const r = spawnSync(nodeBin, [`--build-sea=${configPath}`], { encoding: 'utf8' });
    if (r.status !== 0) {
      const detalhe = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim();
      erro(`falha ao gerar o executável único: ${detalhe || `código ${r.status}`}`);
    }
  } finally {
    rmSync(configPath, { force: true });
  }
  assinarMac(saida);
}

// Embutir o programa invalida a assinatura do runtime, e o macOS encerra na abertura um executável assim:
// refaz a assinatura local (ad hoc), sem certificado.
function assinarMac(arquivo) {
  if (process.platform !== 'darwin') return;
  const r = spawnSync('codesign', ['--force', '--sign', '-', arquivo], { encoding: 'utf8' });
  if (r.status !== 0) erro(`falha ao assinar ${arquivo}: ${(r.stderr ?? '').trim() || `código ${r.status}`}`);
}

// No macOS o pacote universal pede as duas arquiteturas, e o runtime embutido tem de ser o da arquitetura do alvo.
function runtimeDoTriple(triple) {
  if (process.platform !== 'darwin') return process.execPath;
  const arq = triple.startsWith('x86_64') ? 'x64' : 'arm64';
  if (arq === process.arch) return process.execPath;
  const variavel = arq === 'x64' ? 'HESTIA_MCP_NODE_X64' : 'HESTIA_MCP_NODE_ARM64';
  const runtime = process.env[variavel];
  if (!runtime || !existsSync(runtime)) erro(`para gerar ${triple} informe ${variavel} com o runtime dessa arquitetura`);
  return runtime;
}

function versaoDe(nodeBin) {
  const r = spawnSync(nodeBin, ['--version'], { encoding: 'utf8' });
  return r.status === 0 ? (r.stdout ?? '').trim() : 'desconhecida';
}

function gerarUniversalMac(bundle) {
  const arm = runtimeDoTriple('aarch64-apple-darwin');
  const x64 = runtimeDoTriple('x86_64-apple-darwin');
  const tmpArm = path.join(cacheDir(), `${NOME}-arm64`);
  const tmpX64 = path.join(cacheDir(), `${NOME}-x64`);
  gerarSea(arm, bundle, tmpArm);
  gerarSea(x64, bundle, tmpX64);
  const universal = path.join(cacheDir(), `${NOME}-universal`);
  const lipo = spawnSync('lipo', ['-create', '-output', universal, tmpArm, tmpX64], { encoding: 'utf8' });
  if (lipo.status !== 0) erro(`falha ao montar o binário universal: ${(lipo.stderr ?? '').trim()}`);
  return universal;
}

async function principal() {
  const triple = detectarTriple();
  const alvo = alvoDoTriple(triple);
  const cache = cacheDir();
  info(`triple: ${triple}`);
  info(`alvo:   ${alvo}`);
  conferirExternalBin();

  if (CHECK) {
    if (!existsSync(alvo)) erro(`sidecar ausente: ${alvo} — rode node scripts/dev/build-mcp-sidecar.mjs`);
    try {
      accessSync(alvo, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
    } catch {
      erro(`sidecar sem permissão de execução: ${alvo}`);
    }
    ok(`sidecar presente e executável: ${alvo} (${(statSync(alvo).size / (1024 * 1024)).toFixed(1)} MiB)`);
    return;
  }

  mkdirSync(cache, { recursive: true });
  mkdirSync(BINARIOS, { recursive: true });

  const bundle = path.join(cache, `${NOME}.cjs`);
  await gerarBundle(bundle);
  const hash = createHash('sha256').update(readFileSync(bundle)).update(triple).digest('hex');
  const metaPath = path.join(cache, `meta-${triple}.json`);
  const universal = triple === 'universal-apple-darwin';
  const runtime = universal ? process.execPath : runtimeDoTriple(triple);
  const meta = { hash, versao: process.version, node: runtime };
  if (existsSync(alvo) && existsSync(metaPath)) {
    try {
      const anterior = JSON.parse(readFileSync(metaPath, 'utf8'));
      if (anterior.hash === meta.hash && anterior.versao === meta.versao && anterior.node === meta.node) {
        ok(`já atualizado: ${alvo}`);
        return;
      }
    } catch {
      // Metadados antigos/corrompidos: reconstrói.
    }
  }

  let tmpSaida = universal && process.platform === 'darwin'
    ? gerarUniversalMac(bundle)
    : undefined;
  if (!tmpSaida) {
    const arquivoSaida = path.join(cache, `${NOME}-${triple}${triple.includes('windows') ? '.exe' : ''}`);
    gerarSea(runtime, bundle, arquivoSaida);
    tmpSaida = arquivoSaida;
  }

  const temporarioNoAlvo = `${alvo}.tmp-${process.pid}`;
  copyFileSync(tmpSaida, temporarioNoAlvo);
  if (process.platform !== 'win32') {
    // chmod via fs nativo para não depender de shell no Windows.
    chmodSync(temporarioNoAlvo, 0o755);
  }
  try {
    rmSync(alvo, { force: true });
    renameSync(temporarioNoAlvo, alvo);
  } catch (e) {
    rmSync(temporarioNoAlvo, { force: true });
    erro(`não foi possível gravar ${alvo}: ${e instanceof Error ? e.message : String(e)}`);
  }
  writeFileSync(metaPath, `${JSON.stringify(meta)}\n`, 'utf8');
  const bytes = statSync(alvo).size;
  ok(`copiado para ${alvo} (${(bytes / (1024 * 1024)).toFixed(1)} MiB, runtime ${versaoDe(runtime)})`);
  ok('ponte MCP pronta para o pacote do app (externalBin)');
}

principal().catch((e) => erro(e instanceof Error ? e.message : String(e)));
