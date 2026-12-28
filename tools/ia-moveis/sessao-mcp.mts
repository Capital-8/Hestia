/**
 * Sessão de prova para uma IA usar o Hestia SÓ pelo MCP: sobe o app (vite + navegador sem placa), a ponte MCP real
 * (`tools/hestia-mcp`, WebSocket) e pareia os dois. Fica aberta; os pedidos chegam por HTTP local, do `mcp.sh`.
 *   npx vite-node tools/ia-moveis/sessao-mcp.mts -- <pasta-da-sessão>
 * Cada sessão tem portas, código, navegador, cache e projeto próprios.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as servidorTcp, type AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright-core';
import { createServer as createVite } from 'vite';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pasta = path.resolve(process.argv.slice(2).filter((a) => a !== '--')[0]!);
const imagens = path.join(pasta, 'imagens');
mkdirSync(imagens, { recursive: true });
const registro = path.join(pasta, 'chamadas.jsonl');
const arquivoLog = path.join(pasta, 'sessao.log');
const arquivoProjeto = path.join(pasta, 'projeto-salvo.json');
const inicioSessaoMs = Date.now();
rmSync(path.join(pasta, 'controle'), { force: true });
writeFileSync(path.join(pasta, 'pid'), `${process.pid}\n`);
const log = (m: string): void => {
  const linha = `[sessao] ${new Date().toISOString()} pid=${process.pid} ppid=${process.ppid} uptime=${Math.round((Date.now() - inicioSessaoMs) / 1000)}s ${m}`;
  console.log(linha);
  try {
    appendFileSync(arquivoLog, `${linha}\n`);
  } catch {
    // Log em arquivo é melhor esforço.
  }
};

const portaLivre = (): Promise<number> =>
  new Promise((ok) => {
    const s = servidorTcp();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => ok(port));
    });
  });

type Resposta = { result?: Record<string, unknown>; error?: { code: number; message: string; data?: unknown } };

/** Cliente MCP de verdade: JSON-RPC por linha no stdin/stdout da ponte. */
function ponteMcp(porta: number, codigo: string) {
  const filho = spawn(process.execPath, [path.join(raiz, 'node_modules/.bin/vite-node'), 'tools/hestia-mcp/src/main.ts'], {
    cwd: raiz,
    env: { ...process.env, HESTIA_TRANSPORT: 'ws', HESTIA_AGENT_BIND: '127.0.0.1', HESTIA_AGENT_PORT: String(porta), HESTIA_AGENT_TOKEN: codigo },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  log(`ponte MCP pid ${filho.pid} porta ${porta}`);
  const espera = new Map<number, (r: Resposta) => void>();
  let resto = '';
  let n = 0;
  filho.stdout.setEncoding('utf8');
  filho.stdout.on('data', (d: string) => {
    const linhas = (resto + d).split('\n');
    resto = linhas.pop()!;
    for (const linha of linhas) {
      if (!linha.trim()) continue;
      const m = JSON.parse(linha) as Resposta & { id: number };
      espera.get(m.id)?.(m);
      espera.delete(m.id);
    }
  });
  filho.on('exit', (c) => {
    log(`ponte MCP saiu (${c})`);
    for (const ok of espera.values()) ok({ error: { code: -1, message: 'a ponte MCP caiu' } });
  });
  const pedir = (method: string, params: unknown = {}): Promise<Resposta> =>
    new Promise((ok) => {
      const id = ++n;
      espera.set(id, ok);
      filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  return { pedir, encerrar: () => filho.kill() };
}

const PORTA_APP = await portaLivre();
const vite = await createVite({
  root: path.join(raiz, 'apps/web'),
  configFile: path.join(raiz, 'apps/web/vite.config.ts'),
  // Sem recarga a quente (a página não pode perder o projeto) e com cache próprio (duas sessões não se misturam).
  cacheDir: path.join(pasta, 'vite-cache'),
  server: { port: PORTA_APP, host: '127.0.0.1', strictPort: true, hmr: false, watch: null },
  logLevel: 'warn',
});
await vite.listen();
log(`app em http://127.0.0.1:${PORTA_APP}`);

const navegador = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const pagina: Page = await navegador.newPage({ viewport: { width: 1600, height: 1000 }, bypassCSP: true });
pagina.on('pageerror', (e) => log(`erro na página: ${e.message.slice(0, 300)}`));

// O código é texto para o vite-node não reescrever os `import()` que rodam no navegador.
const no = <T,>(codigo: string): Promise<T> => pagina.evaluate(codigo) as Promise<T>;
const modulo = (arquivo: string): string => JSON.stringify(`/@fs${path.join(raiz, arquivo)}`);

async function abrirApp(): Promise<void> {
  // O vite recarrega a página quando descobre dependências novas: carrega tudo o que será usado antes de parear.
  for (let tentativa = 0; ; tentativa++) {
    try {
      await pagina.goto(`http://127.0.0.1:${PORTA_APP}/?debug=1&agent=1`, { timeout: 300000 });
      await pagina.waitForFunction('!!window.__hestia', null, { timeout: 300000 });
      await no(`Promise.all([import(${modulo('tools/ia-moveis/folha.ts')}), import('/src/actions/criador/foto.ts'), import('/src/session/store.ts')]).then(() => true)`);
      await pagina.waitForTimeout(5000);
      await no(`window.__marca = 1`);
      await pagina.waitForTimeout(3000);
      if ((await no<number>(`window.__marca ?? 0`)) === 1) break;
    } catch (e) {
      if (tentativa >= 4) throw e;
      log(`recarregando: ${(e as Error).message.slice(0, 160)}`);
    }
    if (tentativa >= 4) throw new Error('o app não parou de recarregar');
  }
  await no(`window.__hestia.useUi.setState({ tela: 'editor' })`);
  if (existsSync(arquivoProjeto)) {
    try {
      const conteudo = readFileSync(arquivoProjeto, 'utf8');
      const recuperadas = await no<number>(`(async () => {
        const dados = ${JSON.stringify(conteudo)};
        if (window.__hestia.abrirPorFases) {
          await window.__hestia.abrirPorFases(dados, 'projeto-salvo.hestia');
        } else {
          const p = window.__hestia.model.migrateProject(JSON.parse(dados));
          window.__hestia.editor.loadProject(p);
        }
        return Object.keys(window.__hestia.editor.project.componentFamilies ?? {}).length;
      })()`);
      log(`projeto recuperado de ${arquivoProjeto} (${recuperadas} família(s))`);
    } catch (e) {
      log(`falha ao recuperar projeto de ${arquivoProjeto}: ${(e as Error).message.slice(0, 240)}`);
    }
  }
}
await abrirApp();
log('app carregado');

const PORTA_MCP = await portaLivre();
const codigo = randomBytes(24).toString('hex');
const ponte = ponteMcp(PORTA_MCP, codigo);
const iniciado = await ponte.pedir('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: path.basename(pasta), version: '1' } });
if (iniciado.error) throw new Error(iniciado.error.message);

// Pareia como o usuário faria em "Conectar assistente"; o cartão de confirmação é aceito aqui, no lugar do clique.
for (let i = 0; ; i++) {
  try {
    await no(`import('/src/session/store.ts').then(async (s) => {
      await s.connectAgent(${PORTA_MCP}, ${JSON.stringify(codigo)});
      s.agentClient().subscribe((evento, dado) => {
        if (evento === 'chat.event' && dado.type === 'proposal') void s.agentClient().request('chat.decide', { proposalId: dado.proposalId, apply: true });
      });
    })`);
    break;
  } catch (e) {
    if (i >= 20) throw e;
    await pagina.waitForTimeout(1000);
  }
}
log('pareado');

let numeroImagem = 0;
let ultimaFamilia = '';

async function chamar(ferramenta: string, args: unknown): Promise<{ texto: string; erro: boolean }> {
  const r = await ponte.pedir('tools/call', { name: ferramenta, arguments: args });
  if (r.error) return { texto: JSON.stringify({ error: r.error }, null, 1), erro: true };
  const partes: string[] = [];
  for (const c of (r.result!.content ?? []) as { type: string; text?: string; data?: string }[]) {
    if (c.type === 'image') {
      const arquivo = path.join(imagens, `${String(++numeroImagem).padStart(3, '0')}.png`);
      writeFileSync(arquivo, Buffer.from(c.data!, 'base64'));
      partes.push(`IMAGEM: ${arquivo}`);
    } else partes.push(c.text ?? '');
  }
  return { texto: partes.join('\n'), erro: r.result!.isError === true };
}

/** Famílias do projeto aberto, para exportar e desenhar a folha. */
async function familiaDe(id: string): Promise<{ id: string; nome: string }> {
  const todas = await no<Record<string, { id: string; nome: string }>>(`window.__hestia.editor.project.componentFamilies ?? {}`);
  const lista = Object.values(todas);
  const escolhida = id ? todas[id] : (todas[ultimaFamilia] ?? lista[lista.length - 1]);
  if (!escolhida) throw new Error(id ? `móvel inexistente: ${id}. Há: ${lista.map((f) => f.id).join(', ') || 'nenhum'}` : 'o projeto ainda não tem móvel: crie com criador.criar (dryRun:false)');
  return escolhida;
}

async function folha(destino: string, id: string): Promise<string> {
  const familia = await familiaDe(id);
  const png = await no<string>(`Promise.all([import(${modulo('tools/ia-moveis/folha.ts')}), import('/src/actions/criador/geometria.ts')]).then(([m, g]) => {
    const f = window.__hestia.editor.project.componentFamilies[${JSON.stringify(familia.id)}];
    const c = g.uniao(g.solidosDe(f).solidos) ?? { min: [0, 0, 0], max: [1000, 1000, 1000] };
    const t = c.max.map((v, d) => v - c.min[d]);
    // Próximo: o terço da frente à esquerda e no alto, onde se vê como as peças se prendem.
    const perto = { min: [c.min[0], c.min[1], c.min[2] + t[2] * 0.5], max: [c.min[0] + t[0] * 0.45, c.min[1] + t[1] * 0.45, c.max[2]] };
    return m.folhaDe(f, {
      titulo: f.nome, frente: {}, perspectiva: {},
      recorte: { azimute: -30, elevacao: 22, recorte: perto },
      extras: [{ rotulo: 'Topo', tomada: { azimute: 0, elevacao: 89, fov: 12 } }, { rotulo: 'Costas', tomada: { azimute: 145, elevacao: 18 } }],
      materiais: Object.values(window.__hestia.editor.project.materials ?? {}),
    });
  })`);
  writeFileSync(destino, Buffer.from(png.split(',')[1]!, 'base64'));
  return destino;
}

async function salvarProjeto(motivo: string): Promise<boolean> {
  try {
    const json = await Promise.race([
      no<string>(`window.__hestia.model.serializeProject(window.__hestia.editor.project)`),
      new Promise<string>((_, falha) => setTimeout(() => falha(new Error('timeout ao serializar')), 3000)),
    ]);
    if (typeof json === 'string' && json.trim().length > 2) {
      const tmp = `${arquivoProjeto}.tmp`;
      writeFileSync(tmp, json, 'utf8');
      renameSync(tmp, arquivoProjeto);
      log(`projeto salvo (${motivo}, ${json.length} bytes)`);
      return true;
    }
  } catch (e) {
    log(`falha ao salvar projeto (${motivo}): ${(e as Error).message.slice(0, 240)}`);
  }
  return false;
}

let encerrando = false;
async function encerrar(motivo: string): Promise<void> {
  if (encerrando) return;
  encerrando = true;
  log(`encerrando — motivo: ${motivo}`);
  rmSync(path.join(pasta, 'controle'), { force: true });
  await salvarProjeto(`antes-de-fechar:${motivo}`);
  ponte.encerrar();
  await navegador.close().catch(() => undefined);
  await vite.close().catch(() => undefined);
  rmSync(path.join(pasta, 'vite-cache'), { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGTERM', () => void encerrar('sinal SIGTERM'));
process.on('SIGINT', () => void encerrar('sinal SIGINT'));
process.on('SIGHUP', () => void encerrar('sinal SIGHUP'));
process.on('uncaughtException', (e) => {
  log(`uncaughtException: ${e.message}`);
  void encerrar(`uncaughtException:${e.message.slice(0, 120)}`);
});
process.on('unhandledRejection', (e) => {
  const msg = e instanceof Error ? e.message : String(e);
  log(`unhandledRejection: ${msg}`);
});

async function atender(rota: string, corpo: string, q: URLSearchParams): Promise<{ texto: string; erro: boolean }> {
  if (rota === '/listar') {
    const r = await ponte.pedir('tools/list');
    return { texto: JSON.stringify(r.result ?? r.error, null, 1), erro: r.error !== undefined };
  }
  if (rota === '/chamar') {
    const ferramenta = q.get('ferramenta')!;
    const inicio = Date.now();
    let args: unknown = {};
    let saida: { texto: string; erro: boolean };
    try {
      args = corpo.trim() ? JSON.parse(corpo) : {};
      saida = await chamar(ferramenta, args);
    } catch (e) {
      saida = { texto: `JSON inválido no pedido: ${(e as Error).message}`, erro: true };
    }
    const id = /"familiaId": ?"([^"]+)"/.exec(saida.texto)?.[1] ?? (args as { familiaId?: string }).familiaId;
    if (id && !saida.erro) ultimaFamilia = id;
    if (!saida.erro && (ferramenta === 'action' || ferramenta === 'apply' || ferramenta === 'mutate')) {
      const dryRun = (args as { dryRun?: boolean }).dryRun;
      if (dryRun === false || ferramenta === 'apply') await salvarProjeto(`pos-${ferramenta}`);
    }
    appendFileSync(registro, `${JSON.stringify({ quando: new Date().toISOString(), ferramenta, args, ms: Date.now() - inicio, erro: saida.erro ? saida.texto.slice(0, 800) : null })}\n`);
    return saida;
  }
  if (rota === '/salvar') {
    const ok = await salvarProjeto('rota /salvar');
    return { texto: ok ? arquivoProjeto : 'falha ao salvar', erro: !ok };
  }
  if (rota === '/exportar') {
    const familia = await familiaDe(q.get('familia') ?? '');
    writeFileSync(q.get('destino')!, JSON.stringify(familia, null, 1));
    return { texto: q.get('destino')!, erro: false };
  }
  if (rota === '/folha') return { texto: await folha(q.get('destino')!, q.get('familia') ?? ''), erro: false };
  return { texto: `rota desconhecida ${rota}`, erro: true };
}

// Um pedido de cada vez, como uma IA faria.
let fila: Promise<unknown> = Promise.resolve();
const segredo = randomBytes(12).toString('hex');
const controle = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const pedacos: Buffer[] = [];
  req.on('data', (d: Buffer) => pedacos.push(d));
  req.on('end', () => {
    if (!url.pathname.startsWith(`/${segredo}/`)) return void res.writeHead(403).end();
    const rota = url.pathname.slice(segredo.length + 1);
    if (rota === '/fechar') {
      const origem = req.socket.remoteAddress ?? 'desconhecida';
      const agente = String(req.headers['user-agent'] ?? 'sem-agente').slice(0, 80);
      return void res.writeHead(200).end('fechando\n', () => void encerrar(`rota /fechar (origem=${origem}, ua=${agente})`));
    }
    fila = fila.then(async () => {
      try {
        const r = await atender(rota, Buffer.concat(pedacos).toString('utf8'), url.searchParams);
        res.writeHead(r.erro ? 422 : 200, { 'content-type': 'text/plain; charset=utf-8' }).end(`${r.texto}\n`);
      } catch (e) {
        res.writeHead(500).end(`falha: ${(e as Error).message}\n`);
      }
    });
  });
});
controle.listen(0, '127.0.0.1', () => {
  const { port } = controle.address() as AddressInfo;
  writeFileSync(path.join(pasta, 'controle'), `http://127.0.0.1:${port}/${segredo}\n`, { mode: 0o600 });
  log('pronta');
});
