#!/usr/bin/env node
// Checagem do ambiente antes do teste manual da view Render (V1 / F1.13-F1.14).
//
// Proposito: o dono abre o Hestia, um projeto, clica em **Render** e ve o preview. Este script
// responde, em uma leitura so, se a maquina esta pronta para isso.
//
// Checagens (secoes 1..7):
//   1. Sistema      - versao do Node, SO/kernel, arquitetura, CPU, memoria.
//   2. GPU/Vulkan   - `vulkaninfo --summary` (adaptadores) e `lspci` (placas VGA/3D).
//   3. /dev/shm     - existencia, tamanho/livre (statfs) e permissao de escrita (teste real).
//   4. Build Tauri  - `pkg-config` + `libdbus-1` e o sidecar `hestia-renderer-*` em binaries/.
//   5. Git          - `git` no PATH, branch e HEAD (nunca commita: so informa).
//   6. Portas       - 40767/45897/49374 (restos de sidecar) + 5173/5174 (vite) livres ou ocupadas.
//   7. Artefatos    - `node_modules`, `apps/web/dist`, `desktop/src-tauri/target`,
//                     `crates/render/target`, `desktop/node_modules`.
//
// Severidade:
//   FALHA  -> impede o teste de qualquer caminho (Node velho, sem dependencias instaladas).
//   AVISO  -> depende do caminho escolhido (web via `npm run dev` x desktop via `tauri dev`).
//   OK     -> pronto.
// `--desktop` promove AVISO->FALHA so nas checagens do caminho desktop (GPU, Tauri, sidecar, dist).
//
// Uso:
//   node scripts/dev/check-render-env.mjs            # relatorio; exit 0 se nenhuma FALHA
//   node scripts/dev/check-render-env.mjs --desktop  # exige o caminho desktop pronto
//   node scripts/dev/check-render-env.mjs --help
//
// Sem dependencias: Node puro (node:fs, node:os, node:path, node:net, node:child_process).

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DESKTOP = process.argv.includes('--desktop');
const HELP = process.argv.includes('--help') || process.argv.includes('-h');

if (HELP) {
  console.log(`Uso: node scripts/dev/check-render-env.mjs [--desktop]

  --desktop  promove as checagens do caminho desktop (Vulkan, pkg-config/libdbus, sidecar, dist)
              de AVISO para FALHA - use antes de \`npx tauri dev\`.
  --help     esta ajuda.

Relatorio com OK/AVISO/FALHA. Exit 0 quando nao ha FALHA; exit 1 quando ha.`);
  process.exit(0);
}

const ESC = String.fromCharCode(27);
const COLORIDO = process.stdout.isTTY === true && process.env.NO_COLOR === undefined;
const pinta = (cor, texto) => (COLORIDO ? `${ESC}[${cor}m${texto}${ESC}[0m` : texto);
const VERDE = 32, AMARELO = 33, VERMELHO = 31, NEGRITO = 1;

const resultados = [];
/** @param {'ok'|'aviso'|'falha'} nivel @param {string} secao @param {string} titulo @param {string} detalhe */
function registrar(nivel, secao, titulo, detalhe = '') {
  resultados.push({ nivel, secao, titulo, detalhe });
}
const ok = (secao, titulo, detalhe) => registrar('ok', secao, titulo, detalhe);
const aviso = (secao, titulo, detalhe) => registrar('aviso', secao, titulo, detalhe);
const falha = (secao, titulo, detalhe) => registrar('falha', secao, titulo, detalhe);
/** Caminho desktop: aviso vira falha quando `--desktop`. */
const avisoOuFalha = (secao, titulo, detalhe) => registrar(DESKTOP ? 'falha' : 'aviso', secao, titulo, detalhe);

/** Executa um comando; `ENOENT` (nao instalado) vira `ausente: true`. */
function rodar(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 20_000,
    maxBuffer: 8 * 1024 * 1024,
    cwd: opts.cwd ?? ROOT,
    env: opts.env ?? process.env,
  });
  if (r.error && r.error.code === 'ENOENT') return { ausente: true, codigo: null, saida: '', erro: '' };
  if (r.error) return { ausente: false, codigo: null, saida: r.stdout ?? '', erro: String(r.error.message) };
  return {
    ausente: false,
    codigo: r.status ?? null,
    saida: (r.stdout ?? '').toString(),
    erro: (r.stderr ?? '').toString(),
  };
}

const bytes = (n) => {
  if (!Number.isFinite(n)) return '?';
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
};

const existe = (p) => fs.existsSync(p);

// ---------------------------------------------------------------------------
// 1. Sistema
// ---------------------------------------------------------------------------
function checarSistema() {
  const secao = '1. Sistema';
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '0', 10);
  if (major >= 20) ok(secao, `Node ${process.version}`, '>= 20 (vite 7 / ESM / fs.statfs)');
  else falha(secao, `Node ${process.version}`, 'minimo 20 para o app (vite 7) - use nvm ou atualize o Node');

  const kernel = `${os.type()} ${os.release()} - ${os.platform()}/${os.arch()}`;
  ok(secao, 'SO/kernel', `${kernel} - ${os.cpus()[0]?.model ?? 'CPU?'} - ${os.cpus().length} nucleos - ${bytes(os.totalmem())} RAM`);

  if (os.platform() === 'linux') ok(secao, 'Plataforma', 'Linux - caminho suportado para o teste');
  else aviso(secao, 'Plataforma', `${os.platform()} - o roteiro foi escrito para Linux`);
}

// ---------------------------------------------------------------------------
// 2. GPU / Vulkan
// ---------------------------------------------------------------------------
function checarGpu() {
  const secao = '2. GPU/Vulkan';
  const vulkan = rodar('vulkaninfo', ['--summary'], { timeoutMs: 30_000 });
  if (vulkan.ausente) {
    avisoOuFalha(secao, 'vulkaninfo ausente', 'instale `vulkan-tools` (sem ele nao da para confirmar a GPU Vulkan do wgpu)');
  } else {
    const texto = `${vulkan.saida}\n${vulkan.erro}`;
    const adaptadores = [...texto.matchAll(/^\s*(?:GPU id|deviceName|name of device)\s*[:=]\s*(.+)$/gim)]
      .map((m) => (m[1] ?? '').trim())
      .filter(Boolean);
    if (adaptadores.length > 0) {
      ok(secao, `Vulkan: ${adaptadores.length} adaptador(es)`, adaptadores.slice(0, 3).join(' | '));
    } else if (vulkan.codigo === 0) {
      ok(secao, 'vulkaninfo respondeu', 'sem lista de adaptadores no `--summary` - confirme a GPU manualmente');
    } else {
      avisoOuFalha(secao, `vulkaninfo saiu com codigo ${vulkan.codigo}`, texto.trim().split('\n').slice(-3).join(' / '));
    }
  }

  const pci = rodar('lspci');
  if (pci.ausente) {
    aviso(secao, 'lspci ausente', 'nao da para listar a GPU por PCI (instale pciutils)');
  } else {
    const placas = pci.saida.split('\n').filter((l) => /VGA|3D controller|Display controller/i.test(l));
    if (placas.length > 0) ok(secao, 'GPU por lspci', placas.join(' | '));
    else aviso(secao, 'nenhuma VGA/3D no lspci', 'confira `lspci -nn` e o driver amdgpu/radeon');
  }
}

// ---------------------------------------------------------------------------
// 3. /dev/shm
// ---------------------------------------------------------------------------
function checarShm() {
  const secao = '3. /dev/shm';
  const caminho = '/dev/shm';
  if (!existe(caminho)) {
    aviso(secao, '/dev/shm nao existe', 'o canal de previa cai para `ws` (DV-71) - nao bloqueia o teste');
    return;
  }

  let total = null;
  let livre = null;
  try {
    if (typeof fs.statfsSync === 'function') {
      const s = fs.statfsSync(caminho);
      total = Number(s.blocks) * Number(s.bsize);
      livre = Number(s.bavail) * Number(s.bsize);
    }
  } catch { /* cai para o df abaixo */ }
  if (total === null) {
    const df = rodar('df', ['-k', caminho]);
    const campos = (df.saida.split('\n')[1] ?? '').trim().split(/\s+/);
    if (campos.length >= 4) {
      total = Number(campos[1]) * 1024;
      livre = Number(campos[3]) * 1024;
    }
  }

  const modo = fs.statSync(caminho).mode & 0o7777;
  const rotuloModo = `0${modo.toString(8)}`;
  const escrita = (() => {
    const alvo = path.join(caminho, `.hestia-check-${process.pid}`);
    try {
      fs.writeFileSync(alvo, 'ok');
      fs.unlinkSync(alvo);
      return true;
    } catch (e) {
      return String(e.code ?? e.message);
    }
  })();

  const detalhe = `${total !== null ? `total ${bytes(total)} - livre ${bytes(livre)}` : 'tamanho indisponivel'} - modo ${rotuloModo}`;
  if (escrita === true) ok(secao, '/dev/shm legivel e gravavel', detalhe);
  else aviso(secao, `/dev/shm sem escrita (${escrita})`, `${detalhe} - o preview cai para \`ws\``);
}

// ---------------------------------------------------------------------------
// 4. Build Tauri (pkg-config + libdbus-1) e sidecar
// ---------------------------------------------------------------------------
function checarTauri() {
  const secao = '4. Build Tauri';
  const pkg = rodar('pkg-config', ['--version']);
  if (pkg.ausente) {
    avisoOuFalha(secao, 'pkg-config ausente', '`npx tauri dev/build` nao compila - `sudo apt install pkg-config`');
  } else {
    ok(secao, `pkg-config ${pkg.saida.trim()}`, 'presente no PATH');
    const dbus = rodar('pkg-config', ['--exists', 'dbus-1']);
    if (dbus.codigo === 0) ok(secao, 'libdbus-1 encontrado', 'dependencia de build do Tauri OK');
    else avisoOuFalha(secao, 'libdbus-1 ausente', '`sudo apt install libdbus-1-dev` (bloqueia o build desktop)');
  }

  const pasta = path.join(ROOT, 'desktop/src-tauri/binaries');
  if (!existe(pasta)) {
    avisoOuFalha(secao, 'pasta binaries/ ausente', 'esperada em desktop/src-tauri/binaries');
  } else {
    const lados = fs.readdirSync(pasta).filter((n) => n.startsWith('hestia-renderer'));
    if (lados.length > 0) {
      ok(secao, 'sidecar hestia-renderer presente', lados.join(', '));
    } else {
      avisoOuFalha(
        secao,
        'sidecar hestia-renderer nao compilado',
        'cargo build --release -p render-service --bin hestia-renderer e copie para desktop/src-tauri/binaries/hestia-renderer-<triple> (ver LEIA-ME.md)',
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Git
// ---------------------------------------------------------------------------
function checarGit() {
  const secao = '5. Git';
  const git = rodar('git', ['--version']);
  if (git.ausente) {
    aviso(secao, 'git fora do PATH', 'sem git nao ha branch/HEAD para anexar ao relatorio (nao bloqueia o teste)');
    return;
  }
  ok(secao, 'git disponivel', git.saida.trim());
  const branch = rodar('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  const head = rodar('git', ['rev-parse', '--short', 'HEAD']);
  const sujo = rodar('git', ['status', '--porcelain']);
  if (branch.codigo === 0 && head.codigo === 0) {
    const alterados = sujo.codigo === 0 ? sujo.saida.split('\n').filter(Boolean).length : 0;
    ok(secao, 'branch/HEAD', `${branch.saida.trim()} @ ${head.saida.trim()} - ${alterados} arquivo(s) alterado(s)`);
  } else {
    aviso(secao, 'branch/HEAD indisponivel', `${branch.saida || branch.erro || ''} ${head.saida || head.erro || ''}`.trim());
  }
}

// ---------------------------------------------------------------------------
// 6. Portas locais
// ---------------------------------------------------------------------------
const PORTAS = [
  { porta: 40767, nota: 'app OpenCode (Electron) - nao e sidecar' },
  { porta: 45897, nota: 'app OpenCode (Electron) - nao e sidecar' },
  { porta: 49374, nota: 'servico do OpenCode - NAO matar' },
  { porta: 5173, nota: 'vite dev (npm run dev)' },
  { porta: 5174, nota: 'vite dev (segunda aba)' },
];

function testarPorta(porta) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', (e) => resolve(e.code === 'EADDRINUSE' ? 'ocupada' : `erro:${e.code}`));
    srv.once('listening', () => srv.close(() => resolve('livre')));
    try {
      srv.listen({ port: porta, host: '127.0.0.1', exclusive: true });
    } catch (e) {
      resolve(`erro:${e.code ?? e.message}`);
    }
  });
}

async function checarPortas() {
  const secao = '6. Portas locais';
  const linhas = [];
  let ocupadas = 0;
  for (const { porta, nota } of PORTAS) {
    const estado = await testarPorta(porta);
    if (estado === 'ocupada') ocupadas += 1;
    linhas.push(`${porta}=${estado} (${nota})`);
  }
  if (ocupadas === 0) ok(secao, 'nenhuma porta do teste em uso', linhas.join(' - '));
  else aviso(secao, `${ocupadas} porta(s) ocupada(s)`, `${linhas.join(' - ')} - mate o processo antigo antes de comecar`);
}

// ---------------------------------------------------------------------------
// 7. Artefatos
// ---------------------------------------------------------------------------
function checarArtefatos() {
  const secao = '7. Artefatos';
  const checar = (rel, titulo, { obrigatorio = false, nota = '' } = {}) => {
    const tem = existe(path.join(ROOT, rel));
    const detalhe = `${rel}${nota ? ` - ${nota}` : ''}`;
    if (tem) ok(secao, titulo, detalhe);
    else if (obrigatorio) falha(secao, `${titulo} ausente`, `${detalhe} - rode \`npm ci\` na raiz`);
    else avisoOuFalha(secao, `${titulo} ausente`, `${detalhe} - gere antes de usar o caminho correspondente`);
  };

  checar('node_modules', 'node_modules (raiz)', { obrigatorio: true, nota: '`npm ci`' });
  checar('apps/web/dist', 'dist do app web', { nota: 'necessario para `tauri dev` (frontendDist); `npm run dev` nao precisa' });
  checar('desktop/node_modules', 'node_modules do desktop', { nota: 'necessario para o CLI do Tauri (`cd desktop && npm ci`)' });
  checar('desktop/src-tauri/target', 'target do Tauri', { nota: '1a compilacao ~ 47 min' });
  checar('crates/render/target', 'target do render-service', { nota: 'casa o binario `hestia-renderer`' });
}

// ---------------------------------------------------------------------------
// Relatorio
// ---------------------------------------------------------------------------
function imprimir() {
  console.log(pinta(NEGRITO, 'Hestia - checagem do ambiente do teste manual da view Render (V1)'));
  console.log(`Repo: ${ROOT}${DESKTOP ? pinta(NEGRITO, ' - modo --desktop') : ''}`);
  console.log('');

  const secoes = [];
  for (const r of resultados) {
    let s = secoes.find((x) => x.nome === r.secao);
    if (!s) { s = { nome: r.secao, itens: [] }; secoes.push(s); }
    s.itens.push(r);
  }

  for (const secao of secoes) {
    console.log(pinta(NEGRITO, `[${secao.nome}]`));
    for (const item of secao.itens) {
      const rotulo = item.nivel === 'ok' ? pinta(VERDE, 'OK    ')
        : item.nivel === 'aviso' ? pinta(AMARELO, 'AVISO ')
          : pinta(VERMELHO, 'FALHA ');
      console.log(`  ${rotulo} ${item.titulo}${item.detalhe ? ` - ${item.detalhe}` : ''}`);
    }
    console.log('');
  }

  const cont = (n) => resultados.filter((r) => r.nivel === n).length;
  const nOk = cont('ok');
  const nAv = cont('aviso');
  const nFal = cont('falha');
  const resumo = `Resumo: ${nOk} OK - ${nAv} aviso - ${nFal} falha - exit ${nFal > 0 ? 1 : 0}`;
  console.log(nFal > 0 ? pinta(VERMELHO, resumo) : nAv > 0 ? pinta(AMARELO, resumo) : pinta(VERDE, resumo));
  if (nFal > 0) console.log('Corrija as FALHAS antes de abrir o Hestia; AVISOS so bloqueiam o caminho indicado.');
}

async function main() {
  checarSistema();
  checarGpu();
  checarShm();
  checarTauri();
  checarGit();
  await checarPortas();
  checarArtefatos();
  imprimir();
  process.exit(resultados.some((r) => r.nivel === 'falha') ? 1 : 0);
}

await main();
