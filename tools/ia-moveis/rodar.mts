/**
 * Monta as peças SÓ por chamadas das ações do criador (escritas aqui à mão, não por um modelo de IA) e grava uma folha
 * por peça (3/4, frente, lado e recorte próximo), desenhada por CPU.
 *   npx vite-node tools/ia-moveis/rodar.mts -- <pasta-saida> [peça ...]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createActionRegistry } from '../../packages/action-api/src/index.ts';
import { applyCommand, createEmptyProject, type Command, type Familia } from '../../packages/model/src/index.ts';
import { criadorActions } from '../../apps/web/src/actions/criador/index.ts';
import { PECAS, type Peca, type Retorno } from './pecas.mts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const pasta = path.resolve(args[0]!);
const so = args.slice(1);
mkdirSync(pasta, { recursive: true });
// Só as folhas vão para a pasta de saída; o registro das chamadas fica no temporário.
const rascunho = path.join(process.env.TMPDIR ?? '/tmp', 'ia-moveis-chamadas');
mkdirSync(rascunho, { recursive: true });
const raiz = path.resolve('.');
const registro = createActionRegistry(criadorActions);

async function montar(peca: Peca): Promise<{ familia: Familia; chamadas: unknown[] }> {
  const projeto = createEmptyProject(peca.arquivo);
  let n = 0;
  const chamadas: unknown[] = [];
  const contexto = { sessionId: 'folha', pluginId: null, rev: 1, read: () => projeto as never, newId: (p: string) => `${p}_${++n}` };
  let familiaId = '';
  const chamar = async (acao: string, params: Record<string, unknown>): Promise<Retorno> => {
    const p = acao === 'criador.criar' ? params : { familiaId, ...params };
    chamadas.push({ acao, params: p });
    const r = await registro.run(acao, p, contexto);
    for (const c of r.commands ?? []) applyCommand(projeto, c as Command);
    if (acao === 'criador.criar') familiaId = (r.result as { familiaId: string }).familiaId;
    return r.result as unknown as Retorno;
  };
  await peca.montar(chamar);
  const lido = (await chamar('criador.ler', {})) as unknown as { triangulos: number; erros: string[] };
  const conferencia = (await chamar('criador.conferir', peca.intencionais ? { intencionais: peca.intencionais } : {})) as unknown as { avisos: { mensagem: string }[] };
  console.log(conferencia.avisos.map((a) => `  aviso: ${a.mensagem}`).join('\n') || '  conferência sem avisos');
  console.log(peca.arquivo, `chamadas=${chamadas.length}`, `triangulos=${lido.triangulos}`, lido.erros.join(';'));
  return { familia: projeto.componentFamilies![familiaId]!, chamadas };
}

const PORTA = Number(process.env.FOTO_PORTA ?? 5263);
const vite = spawn(process.execPath, [path.join(raiz, 'node_modules/.bin/vite'), '--port', String(PORTA), '--host', '127.0.0.1', '--strictPort'], { cwd: path.join(raiz, 'apps/web'), stdio: ['ignore', 'pipe', 'pipe'] });
console.log(`vite pid ${vite.pid}`);
let navegador: Awaited<ReturnType<typeof chromium.launch>> | null = null;
try {
  await new Promise<void>((ok, falha) => {
    const t = setTimeout(() => falha(new Error('vite não subiu')), 120000);
    vite.stdout.on('data', (d) => { if (String(d).includes('Local')) { clearTimeout(t); ok(); } });
    vite.stderr.on('data', (d) => process.stderr.write(d));
  });
  navegador = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pagina = await navegador.newPage({ viewport: { width: 1600, height: 1200 } });
  pagina.on('pageerror', (e) => console.error('pagina', e.message));
  await pagina.goto(`http://127.0.0.1:${PORTA}/@vite/client`, { timeout: 180000 });
  for (const peca of PECAS.filter((p) => so.length === 0 || so.some((s) => p.arquivo.includes(s)))) {
    const { familia, chamadas } = await montar(peca);
    writeFileSync(path.join(rascunho, `${peca.arquivo}.chamadas.json`), JSON.stringify(chamadas, null, 1));
    let folha: string | null = null;
    for (let tentativa = 0; folha === null; tentativa++) {
      try {
        const pedido = { titulo: peca.titulo, recorte: peca.recorte, frente: peca.frente ?? {}, perspectiva: peca.perspectiva ?? {}, extras: peca.extras ?? [] };
        const modulo = `/@fs${path.join(raiz, 'tools/ia-moveis/folha.ts')}`;
        // Texto, para o vite-node não reescrever o import dinâmico que roda no navegador.
        folha = (await pagina.evaluate(`import(${JSON.stringify(modulo)}).then((m) => m.folhaDe(${JSON.stringify(familia)}, ${JSON.stringify(pedido)}))`)) as string;
      } catch (e) {
        // O servidor de desenvolvimento recarrega a página uma vez ao otimizar dependências.
        if (tentativa >= 2) throw e;
        await pagina.waitForTimeout(3000);
        await pagina.goto(`http://127.0.0.1:${PORTA}/@vite/client`, { timeout: 180000 });
      }
    }
    writeFileSync(path.join(pasta, `${peca.arquivo}.png`), Buffer.from(folha.split(',')[1]!, 'base64'));
    console.log(path.join(pasta, `${peca.arquivo}.png`));
  }
} finally {
  await navegador?.close();
  vite.kill();
}
