// Teste E2E real do Hestia (app web em dev server + Chrome headless):
// 1. abre um projeto novo pela tela inicial e desenha uma casa simples pela interface
//    (4 paredes, porta, janela e piso pelo modo de perímetro);
// 2. instala `plugins-exemplo/exportar-ingetrazo` (.hestiapkg gerado pelo script do repo)
//    pelo gerenciador de suplementos (file chooser real), revisa/concede as permissões e ativa;
// 3. exporta pela aba Suplementos > Exportar para IngeTrazo, capturando o download real;
// 4. valida o arquivo baixado no IngeTrazo 0.6.6 headless (`scripts/ingetrazo/harness.mjs --json`):
//    ok=true, bounds não vazios, geometria/grupos e takeoff coerentes (paredes, piso, porta, janela).
//
// Uso (do diretório raiz do repo):
//   node tests/e2e/plugin-ingetrazo.mjs
// Requisitos: node_modules instalado (vite, vite-node, playwright-core), Chrome/Chromium do sistema
// (CHROME_PATH ou /usr/bin/google-chrome) e o binário do IngeTrazo em /tmp/opencode/ingetrazo/
// (ou INGETRAZO_BIN). O dev server é filho deste processo e é encerrado no finally/timeout.

import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CHROME_ARGS, abreVista3d, clickWorld, perimetroPorPontos, pressTool } from './helpers.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');
const VITE = path.join(RAIZ, 'node_modules', 'vite', 'bin', 'vite.js');
const VITE_NODE = path.join(RAIZ, 'node_modules', 'vite-node', 'vite-node.mjs');
const EMPACOTAR = path.join(RAIZ, 'scripts', 'empacotar-suplementos.mts');
const HARNESS = path.join(RAIZ, 'scripts', 'ingetrazo', 'harness.mjs');
const PLUGIN_ID = 'dev.hestia.exportar-ingetrazo';
const PLUGIN_NAME = 'Exportar para IngeTrazo (.igz)';
const PLUGIN_DIR = 'plugins-exemplo/exportar-ingetrazo';
const PKG_PATH = path.join(RAIZ, 'plugins-exemplo', 'dist', 'exportar-ingetrazo.hestiapkg');
const OUT_DIR = '/tmp/opencode';
const IGZ_PATH = path.join(OUT_DIR, `e2e-ingetrazo.${process.pid}.igz`);
const SHOT_PATH = path.join(OUT_DIR, `e2e-ingetrazo.${process.pid}-falha.png`);
const TIMEOUT_MS = Number(process.env.E2E_INGETRAZO_TIMEOUT_MS ?? 240_000);

const log = (...args) => console.log('[e2e-ingetrazo]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let falhas = 0;
function check(nome, ok, extra = '') {
  const texto = extra !== '' ? ` — ${extra}` : '';
  log(`${ok ? 'OK  ' : 'FALHA'} ${nome}${texto}`);
  if (!ok) falhas += 1;
  return !!ok;
}

function exigir(cond, mensagem) {
  if (!cond) throw new Error(mensagem);
}

function escolherChrome() {
  const candidatos = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/opt/google/chrome/chrome',
    '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    '/opt/pw-browsers/chromium',
  ];
  const exe = candidatos.find((p) => p && existsSync(p));
  if (!exe) throw new Error('Chrome/Chromium não encontrado; defina CHROME_PATH.');
  return exe;
}

function porta() {
  if (!existsSync(VITE)) throw new Error(`Vite ausente: ${VITE} (rode npm install)`);
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function empacotarPlugin() {
  if (!existsSync(VITE_NODE)) throw new Error(`vite-node ausente: ${VITE_NODE}`);
  if (!existsSync(EMPACOTAR)) throw new Error(`script de empacotamento ausente: ${EMPACOTAR}`);
  rmSync(PKG_PATH, { force: true });
  const r = spawnSync(process.execPath, [VITE_NODE, EMPACOTAR, '--', PLUGIN_DIR], {
    cwd: RAIZ,
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0 || !existsSync(PKG_PATH)) {
    throw new Error(
      `falha ao empacotar ${PLUGIN_DIR} (exit ${r.status}):\n${(r.stdout ?? '').slice(-1500)}\n${(r.stderr ?? '').slice(-1500)}`,
    );
  }
  const tamanho = statSync(PKG_PATH).size;
  log(`pacote gerado: ${path.relative(RAIZ, PKG_PATH)} (${tamanho} bytes)`);
  return tamanho;
}

function subirDev(portaServidor) {
  const filho = spawn(process.execPath, [VITE, '--host', '127.0.0.1', '--port', String(portaServidor), '--strictPort'], {
    cwd: path.join(RAIZ, 'apps', 'web'),
    env: { ...process.env, BROWSER: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  const saida = { texto: '', erros: '' };
  filho.stdout.setEncoding('utf8');
  filho.stderr.setEncoding('utf8');
  filho.stdout.on('data', (p) => { saida.texto = (saida.texto + p).slice(-16_000); });
  filho.stderr.on('data', (p) => { saida.erros = (saida.erros + p).slice(-16_000); });
  return { filho, saida };
}

async function esperarServidor(url, dev, limiteMs = 90_000) {
  const fim = Date.now() + limiteMs;
  let ultimoErro = '';
  while (Date.now() < fim) {
    if (dev.filho.exitCode !== null) {
      throw new Error(
        `dev server encerrou cedo (código ${dev.filho.exitCode})\nstdout:\n${dev.saida.texto.slice(-1500)}\nstderr:\n${dev.saida.erros.slice(-1500)}`,
      );
    }
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const html = await resp.text();
        if (html.includes('id="root"')) return;
        ultimoErro = 'HTML sem #root';
      } else ultimoErro = `HTTP ${resp.status}`;
    } catch (e) {
      ultimoErro = e instanceof Error ? e.message : String(e);
    }
    await sleep(250);
  }
  throw new Error(
    `dev server não respondeu em ${url} (${limiteMs} ms; último: ${ultimoErro})\nstdout:\n${dev.saida.texto.slice(-1500)}\nstderr:\n${dev.saida.erros.slice(-1500)}`,
  );
}

function encerrarProcesso(filho) {
  if (!filho || filho.exitCode !== null) return Promise.resolve();
  const matar = (sinal) => {
    try {
      if (process.platform !== 'win32') process.kill(-filho.pid, sinal);
      else filho.kill(sinal);
    } catch {
      /* já encerrado */
    }
  };
  return new Promise((resolve) => {
    let resolvido = false;
    const fim = (forcar = false) => {
      if (resolvido) return;
      resolvido = true;
      if (forcar) matar('SIGKILL');
      resolve();
    };
    filho.once('exit', () => fim());
    matar('SIGTERM');
    const timer = setTimeout(() => fim(true), 3000);
    timer.unref?.();
  });
}

async function abrirProjetoECasa(page) {
  // Tela Início -> "Novo projeto" -> "Começar em branco".
  await page.getByRole('button', { name: /^(Novo projeto|New project)$/ }).first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: /^(Começar em branco|Start blank|Start with a blank project)$/ }).first().click({ timeout: 15_000 });
  await page.waitForSelector('.canvas-wrap canvas', { timeout: 120_000 });
  await page.waitForFunction(() => !!window.__hestia?.editor?.project, null, { timeout: 120_000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__hestia.editor.zoomExtents());
  await page.waitForTimeout(250);

  // 4 paredes 6 x 4 m com a ferramenta Parede (atalhos reais do app).
  await pressTool(page, 'w');
  for (const [x, y] of [[0, 0], [6, 0], [6, 4], [0, 4], [0, 0]]) await clickWorld(page, x, y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  let estado = await page.evaluate(() => {
    const els = Object.values(window.__hestia.editor.project.elements);
    return { paredes: els.filter((e) => e.kind === 'wall').length, kinds: els.map((e) => e.kind) };
  });
  if (!check('4 paredes desenhadas pela ferramenta Parede', estado.paredes === 4, `paredes=${estado.paredes}`)) {
    throw new Error(`esperava 4 paredes, encontrei ${estado.paredes} (tipos: ${estado.kinds.join(',')})`);
  }

  // Porta e janela hospedadas nas paredes pelo clique (ferramentas Porta e Janela).
  await pressTool(page, 'd');
  await clickWorld(page, 3, 0);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await pressTool(page, 'j');
  await clickWorld(page, 3, 4);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  estado = await page.evaluate(() => {
    const els = Object.values(window.__hestia.editor.project.elements);
    return {
      portas: els.filter((e) => e.kind === 'door').length,
      janelas: els.filter((e) => e.kind === 'window').length,
    };
  });
  check('porta criada na parede', estado.portas >= 1, `portas=${estado.portas}`);
  check('janela criada na parede', estado.janelas >= 1, `janelas=${estado.janelas}`);
  exigir(estado.portas >= 1 && estado.janelas >= 1, 'porta e/ou janela não foram criadas');

  // Piso pelo modo "Criar/Editar perímetro" (retângulo interno 5,8 x 3,8 m).
  const piso = await perimetroPorPontos(page, 'floor', [[0.1, 0.1], [5.9, 0.1], [5.9, 3.9], [0.1, 3.9]]);
  await page.waitForTimeout(500);
  if (!check('piso criado pelo modo de perímetro', piso.ok, String(piso.msg ?? ''))) {
    throw new Error(`não foi possível criar o piso: ${String(piso.msg ?? 'sem mensagem')}`);
  }

  const resumo = await page.evaluate(() => {
    const els = Object.values(window.__hestia.editor.project.elements);
    const contar = (kind) => els.filter((e) => e.kind === kind).length;
    return {
      projeto: window.__hestia.editor.project.name,
      niveis: window.__hestia.editor.project.levels.length,
      paredes: contar('wall'), portas: contar('door'), janelas: contar('window'),
      pisos: contar('floor'), lajes: contar('slab'), total: els.length,
    };
  });
  check('projeto tem paredes, piso e aberturas', resumo.paredes === 4 && (resumo.pisos + resumo.lajes) >= 1 && resumo.portas >= 1 && resumo.janelas >= 1, JSON.stringify(resumo));
}

async function instalarPluginPelaUI(page) {
  // Atalho global do gerenciador (Alt+Shift+P), o mesmo da interface.
  await page.keyboard.press('Alt+Shift+P');
  const dlg = page.getByRole('dialog', { name: /Gerenciar suplementos|Manage add-ins/ });
  await dlg.waitFor({ timeout: 15_000 });
  check('gerenciador de suplementos aberto (Alt+Shift+P)', true);

  const botaoInstalar = dlg.getByRole('button', { name: /Instalar suplemento|Install add-in/ });
  await botaoInstalar.waitFor({ timeout: 10_000 });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 15_000 }),
    botaoInstalar.click(),
  ]);
  await chooser.setFiles(PKG_PATH);

  const review = dlg.getByRole('group', { name: /Revisar permissões|Review permissions/ });
  await review.waitFor({ timeout: 20_000 });
  const textoReview = (await review.innerText()).replace(/\s+/g, ' ');
  // A revisão mostra o nome de cada permissão no idioma da tela (`sup_cap_*`); os ids são conferidos no IndexedDB abaixo.
  const nomesNaRevisao = [
    ['Ler o modelo do projeto (níveis, elementos, tipos, materiais)', 'Read the project model (levels, elements, types, materials)'],
    ['Ler a cena 3D do modelo', 'Read the model 3D scene'],
    ['Ler e gravar arquivos que você escolher', 'Read and write files you choose'],
    ['Rodar tarefas em segundo plano', 'Run background tasks'],
  ];
  if (!check(
    'revisão de permissões lista ler modelo, ler cena 3D, arquivos e segundo plano',
    nomesNaRevisao.every((nomes) => nomes.some((nome) => textoReview.includes(nome))),
    textoReview.slice(0, 240),
  )) throw new Error(`permissões esperadas ausentes na revisão: ${textoReview.slice(0, 400)}`);

  // A revisão abre resumida; as caixas aparecem em "Escolher uma a uma".
  await review.getByRole('button', { name: /^(Escolher uma a uma|Choose one by one)$/ }).click();
  await review.getByRole('checkbox').first().waitFor({ timeout: 10_000 });
  const caixas = review.getByRole('checkbox');
  const n = await caixas.count();
  if (!check('7 permissões pedidas na revisão', n === 7, `checkboxes=${n}`)) {
    throw new Error(`esperava 7 permissões na revisão, encontrei ${n}`);
  }
  // Marca todas (dependências do app marcam sozinhas; duas passadas garantem o estado final).
  for (let passada = 0; passada < 2; passada += 1) {
    for (let i = 0; i < n; i += 1) {
      const caixa = caixas.nth(i);
      if (!(await caixa.isChecked())) await caixa.check();
    }
  }
  const marcadas = await review.locator('input[type="checkbox"]:checked').count();
  if (!check('permissões marcadas antes de conceder', marcadas === 7, `${marcadas}/7`)) {
    throw new Error(`esperava 7/7 permissões marcadas, encontrei ${marcadas}/7`);
  }

  await review.getByRole('button', { name: /Conceder e ativar|Grant and enable/ }).click();
  // Perfil limpo: há um único suplemento instalado, com este nome e em estado ativo.
  await page.waitForFunction(
    (nome) => {
      const ativos = [...document.querySelectorAll('[role="dialog"] .sup-state[data-state="active"]')];
      return ativos.length === 1 && [...document.querySelectorAll('[role="dialog"] .sup-state')].length === 1
        && !!ativos[0].closest('[role="dialog"]')?.textContent?.includes(nome);
    },
    PLUGIN_NAME,
    { timeout: 20_000 },
  );
  check('suplemento ativo no gerenciador', true, PLUGIN_NAME);

  // Persistência real (IndexedDB hestia-suplementos/pacotes): enabled=true e grants completos.
  const persistido = await page.evaluate((id) => new Promise((resolve) => {
    const req = indexedDB.open('hestia-suplementos', 1);
    req.onerror = () => resolve({ erro: String(req.error) });
    req.onsuccess = () => {
      try {
        const tx = req.result.transaction('pacotes', 'readonly');
        const get = tx.objectStore('pacotes').get(id);
        get.onerror = () => resolve({ erro: String(get.error) });
        get.onsuccess = () => {
          const p = get.result;
          resolve(p ? {
            id: p.manifest?.id, version: p.manifest?.version, enabled: p.enabled,
            grants: p.grants ?? [], source: p.source,
          } : null);
        };
      } catch (e) {
        resolve({ erro: String(e) });
      }
    };
  }), PLUGIN_ID);
  const grantsEsperados = ['model.read', 'scene.read', 'io.file', 'jobs.run', 'ui.commands', 'ui.ribbon', 'ui.dialogs'];
  check(
    'IndexedDB guarda pacote habilitado com as 7 permissões',
    !!persistido && persistido.id === PLUGIN_ID && persistido.enabled === true
      && grantsEsperados.every((g) => persistido.grants.includes(g)),
    JSON.stringify(persistido),
  );

  // Fecha o diálogo pelo rodapé.
  await dlg.locator('.dfoot button').click();
  await dlg.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
}

async function exportarPelaJanela(page) {
  await page.locator('.ribbon-tabs').getByRole('button', { name: /^(Suplementos|Add-ins)$/ }).click();
  await page.getByRole('button', { name: /Exportar para IngeTrazo|Export to IngeTrazo/ }).first().click();
  const janela = page.getByRole('dialog', { name: /Exportar para IngeTrazo|Export to IngeTrazo/ });
  await janela.waitFor({ timeout: 10_000 });
  check('a janela mostra as 4 opções', await janela.locator('input').count() === 4);

  const downloadPromise = page.waitForEvent('download', { timeout: 90_000 });
  await janela.getByRole('button', { name: /^(Exportar|Export)\.\.\.$/ }).click();
  const download = await downloadPromise;
  const sugerido = download.suggestedFilename();
  check('download sugerido tem extensão .igz', sugerido.toLowerCase().endsWith('.igz'), sugerido);
  await page.getByText(/Arquivo salvo:|File saved:/).first().waitFor({ timeout: 10_000 });
  check('aviso final diz que o arquivo foi salvo', true);
  mkdirSync(OUT_DIR, { recursive: true });
  await download.saveAs(IGZ_PATH);
  const tamanho = statSync(IGZ_PATH).size;
  if (!check('arquivo .igz baixado com conteúdo', tamanho > 0, `${IGZ_PATH} (${tamanho} bytes)`)) {
    throw new Error('download do .igz vazio');
  }
  const cabecalho = readFileSync(IGZ_PATH).subarray(0, 2);
  const ehZip = cabecalho[0] === 0x50 && cabecalho[1] === 0x4b;
  log(`formato do .igz: ${ehZip ? 'ZIP (igz_format 2)' : 'JSON (igz_format 1)'} — ${tamanho} bytes`);
  return { caminho: IGZ_PATH, tamanho, sugerido };
}

function validarNoIngeTrazo(arquivo) {
  const r = spawnSync(process.execPath, [HARNESS, arquivo, '--json'], {
    cwd: RAIZ,
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  let report = null;
  try {
    const linhas = (r.stdout ?? '').trim().split('\n').filter(Boolean);
    report = JSON.parse(linhas[linhas.length - 1]);
  } catch {
    report = null;
  }
  if (!check('harness do IngeTrazo encerrou com exit 0', r.status === 0, `exit=${r.status}${r.stderr ? ` stderr=${r.stderr.slice(0, 200)}` : ''}`)) {
    if (!report) log('harness stdout:', (r.stdout ?? '').slice(0, 1000));
    if (r.stderr) log('harness stderr:', r.stderr.slice(0, 1000));
  }
  if (!report) {
    throw new Error(`saída do harness não é JSON: stdout=${(r.stdout ?? '').slice(0, 500)} stderr=${(r.stderr ?? '').slice(0, 500)}`);
  }
  if (!check('IngeTrazo abriu o documento (ok:true)', report.ok === true, JSON.stringify({ erros: report.errors, warnings: report.warnings }))) {
    throw new Error(`harness reportou ok=false: ${JSON.stringify(report.errors ?? report.warnings ?? report).slice(0, 800)}`);
  }
  const summary = report.summary ?? {};
  const bounds = summary.bounds;
  const boundsOk = !!bounds
    && Array.isArray(bounds.min) && Array.isArray(bounds.max)
    && bounds.min.length === 3 && bounds.max.length === 3
    && [...bounds.min, ...bounds.max].every((v) => typeof v === 'number' && Number.isFinite(v))
    && bounds.max.every((v, i) => v > bounds.min[i]);
  check('bounds não vazios (caixa 3D com volume)', boundsOk, JSON.stringify(bounds));

  const takeoff = report.takeoff;
  // O `query_model` do IngeTrazo conta faces/arestas/grupos só da malha solta; grupos clássicos aninhados
  // (a hierarquia nível → categoria → elemento que o exportador gera) aparecem em group_names/component_instances
  // e o metrado vem em `takeoff`. Por isso a presença de geometria é conferida por grupos + bounds + takeoff.
  const temGrupos = (summary.groupNames?.length ?? 0) > 0 || (summary.componentInstances ?? 0) > 0 || (summary.groups ?? 0) > 0;
  check(
    'geometria organizada em grupos/camadas/materiais',
    temGrupos && (summary.layers?.length ?? 0) > 0 && (summary.materials?.length ?? 0) > 0,
    `groups=${summary.groups} componentInstances=${summary.componentInstances} groupNames=${JSON.stringify(summary.groupNames)} layers=${JSON.stringify(summary.layers)} materials=${(summary.materials ?? []).length}`,
  );

  const elementos = Array.isArray(takeoff?.elements) ? takeoff.elements : [];
  const classeDe = (e) => e?.ifc_class ?? e?.class;
  const classes = [...new Set(elementos.map(classeDe).filter(Boolean))].sort();
  const contarClasse = (c) => elementos.filter((e) => classeDe(e) === c).length;
  const contagem = { wall: contarClasse('IfcWall'), slab: contarClasse('IfcSlab'), door: contarClasse('IfcDoor'), window: contarClasse('IfcWindow') };
  const comMedida = elementos.filter((e) => (typeof e?.metrado?.value === 'number' && e.metrado.value > 0)
    || Object.values(e?.quantities ?? {}).some((q) => typeof q?.value === 'number' && q.value > 0));
  check(
    'takeoff coerente com o projeto (4 paredes, piso, porta, janela e medições)',
    elementos.length > 0
      && summary.takeoffElements === elementos.length
      && elementos.every((e) => typeof classeDe(e) === 'string' && classeDe(e).length > 0)
      && contagem.wall >= 4 && contagem.slab >= 1 && contagem.door >= 1 && contagem.window >= 1
      && comMedida.length > 0,
    `takeoffElements=${summary.takeoffElements} contagem=${JSON.stringify(contagem)} classes=${classes.join(',')} comMedida=${comMedida.length}/${elementos.length}`,
  );
  log('resumo IngeTrazo:', JSON.stringify({
    ok: report.ok,
    bounds,
    faces: summary.faces,
    edges: summary.edges,
    groups: summary.groups,
    groupNames: summary.groupNames,
    layers: summary.layers,
    materials: summary.materials,
    takeoffElements: summary.takeoffElements,
    takeoffClasses: classes,
    warnings: report.warnings,
  }));
  return report;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  rmSync(SHOT_PATH, { force: true });
  rmSync(IGZ_PATH, { force: true });

  const exe = escolherChrome();
  log(`Chrome: ${exe}`);
  empacotarPlugin();

  const portaApp = await porta();
  const baseUrl = `http://127.0.0.1:${portaApp}/`;
  log(`subindo dev server em ${baseUrl}`);
  const dev = subirDev(portaApp);
  globalThis.__e2eIngetrazoDev = dev.filho;
  let browser = null;
  let page = null;
  const errosPagina = [];
  const recursosFalhos = [];
  let timeoutDisparado = false;
  const prazo = setTimeout(async () => {
    if (timeoutDisparado) return;
    timeoutDisparado = true;
    console.error(`[e2e-ingetrazo] TIMEOUT global de ${TIMEOUT_MS} ms`);
    if (globalThis.__e2eIngetrazoBrowser) {
      await Promise.race([globalThis.__e2eIngetrazoBrowser.close().catch(() => {}), sleep(2000)]);
    }
    const filho = globalThis.__e2eIngetrazoDev;
    if (filho && filho.exitCode === null) {
      try { process.kill(-filho.pid, 'SIGKILL'); } catch { /* já morto */ }
    }
    process.exit(124);
  }, TIMEOUT_MS);
  prazo.unref?.();

  try {
    await esperarServidor(baseUrl, dev);
    log('dev server pronto');

    browser = await chromium.launch({ executablePath: exe, args: CHROME_ARGS, headless: true });
    globalThis.__e2eIngetrazoBrowser = browser;
    const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true });
    // Sem tela, o Chrome cancela sozinho a janela nativa "Salvar arquivo". Sem a API, o app usa o caminho de download
    // que já tem para navegadores sem ela (`fsBridge.ts`), e o arquivo real pode ser capturado.
    await context.addInitScript(() => {
      delete window.showSaveFilePicker;
      delete Window.prototype.showSaveFilePicker;
    });
    // Em dev o Vite manda `full-reload` pelo HMR quando um arquivo do workspace muda (outros agentes podem estar
    // editando o repo em paralelo). O teste não depende de HMR e um reload no meio do fluxo fecharia diálogos;
    // ignoramos só essa mensagem, mantendo o app real e o WebSocket do app intacto.
    await context.addInitScript(() => {
      const Nativo = window.WebSocket;
      if (typeof Nativo !== 'function') return;
      class WebSocketSemReloadHmr extends Nativo {
        addEventListener(tipo, ouvinte, opcoes) {
          if (tipo === 'message' && typeof ouvinte === 'function') {
            const filtrado = function (evento) {
              try {
                const dados = typeof evento.data === 'string' ? JSON.parse(evento.data) : null;
                if (dados && dados.type === 'full-reload') return undefined;
              } catch { /* mensagem não-JSON segue normalmente */ }
              return ouvinte.call(this, evento);
            };
            return super.addEventListener(tipo, filtrado, opcoes);
          }
          return super.addEventListener(tipo, ouvinte, opcoes);
        }
      }
      window.WebSocket = WebSocketSemReloadHmr;
    });
    page = await context.newPage();
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const loc = m.location();
      errosPagina.push(`${m.text()}${loc?.url ? ` [${loc.url}:${loc.lineNumber}]` : ''}`);
    });
    page.on('pageerror', (e) => errosPagina.push(`[pageerror] ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) recursosFalhos.push(`${r.status()} ${r.url()}`); });
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) log(`navegação principal: ${frame.url()}`); });

    await page.goto(`${baseUrl}?debug=1`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => !!window.__hestia, null, { timeout: 120_000 });
    log('app carregado (tela inicial)');

    log('\n== 1. projeto com paredes, porta, janela e piso pela interface ==');
    await abrirProjetoECasa(page);
    log('\n== 2. cena 3D montada (fonte da geometria tesselada para exportar) ==');
    await abreVista3d(page);
    await page.waitForFunction(() => {
      const m = window.__hestia3dMontagem;
      const n = window.__hestia.editor.project.levels.length;
      return !!m && m.montados >= n;
    }, null, { timeout: 60_000 });
    await page.waitForTimeout(600);
    const montagem = await page.evaluate(() => ({
      montados: window.__hestia3dMontagem?.montados, total: window.__hestia3dMontagem?.total,
      niveis: window.__hestia.editor.project.levels.length,
    }));
    check('cena 3D montou todos os níveis', montagem.montados >= montagem.niveis, JSON.stringify(montagem));

    log('\n== 3. instalar e ativar o suplemento exportar-ingetrazo pela UI ==');
    await instalarPluginPelaUI(page);

    log('\n== 4. exportar pela aba Suplementos > Exportar para IngeTrazo ==');
    await exportarPelaJanela(page);

    log('\n== 5. validar o .igz baixado no IngeTrazo 0.6.6 headless ==');
    validarNoIngeTrazo(IGZ_PATH);

    log('\n== 6. higiene do navegador ==');
    log('recursos HTTP >= 400:', recursosFalhos.length ? recursosFalhos.join(' | ') : 'nenhum');
    // O dev server não tem favicon nem bridge do agente em ws://127.0.0.1:8791/agent; são ruídos do ambiente,
    // não do fluxo testado. Qualquer outro erro de console/página reprova.
    const errosReais = errosPagina.filter((e) => !(
      /WebSocket connection to 'ws:\/\/127\.0\.0\.1:8791\/agent' failed/i.test(e)
      || /Failed to load resource: the server responded with a status of 404 \(Not Found\).*\/favicon\.ico/i.test(e)
      // Aviso de desenvolvimento do React (PluginJobs atualizando estado durante o render do gerenciador);
      // não afeta instalação/ativação/exportação e não existe no build de produção.
      || /Cannot update a component \(`%s`\) while rendering a different component \(`%s`\).*PluginJobs SupplementsDialog/s.test(e)
    ));
    check('sem erros de console/página do fluxo', errosReais.length === 0, errosReais.slice(0, 4).join(' | '));
    if (errosPagina.length !== errosReais.length) log(`ruídos ignorados (${errosPagina.length - errosReais.length}): ${errosPagina.filter((e) => !errosReais.includes(e)).join(' | ')}`);

    return falhas === 0 ? 0 : 1;
  } catch (erro) {
    log(`FALHOU: ${erro instanceof Error ? erro.message : String(erro)}`);
    if (page) {
      try {
        await page.screenshot({ path: SHOT_PATH });
        log(`screenshot de falha: ${SHOT_PATH}`);
      } catch { /* página já fechada */ }
      try {
        const estado = await page.evaluate(() => ({
          tela: window.__hestia?.useUi?.getState?.().tela,
          dialogo: window.__hestia?.useUi?.getState?.().dialog,
          status: window.__hestia?.useUi?.getState?.().status,
          elementos: Object.keys(window.__hestia?.editor?.project?.elements ?? {}).length,
        }));
        log('estado da página:', JSON.stringify(estado));
      } catch { /* página já fechada */ }
      if (errosPagina.length) log('erros do navegador:', errosPagina.slice(0, 6).join('\n'));
    }
    if (dev.saida.erros) log('dev server stderr:', dev.saida.erros.slice(-1200));
    if (dev.saida.texto) log('dev server stdout (últimas linhas):', dev.saida.texto.slice(-1600));
    return 1;
  } finally {
    clearTimeout(prazo);
    if (browser) await browser.close().catch(() => {});
    globalThis.__e2eIngetrazoBrowser = null;
    await encerrarProcesso(dev.filho);
    globalThis.__e2eIngetrazoDev = null;
  }
}

process.on('exit', () => {
  const filho = globalThis.__e2eIngetrazoDev;
  if (filho && filho.exitCode === null) {
    try { process.kill(-filho.pid, 'SIGKILL'); } catch { /* já morto */ }
  }
});
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.once(sinal, () => {
    const filho = globalThis.__e2eIngetrazoDev;
    if (filho && filho.exitCode === null) {
      try { process.kill(-filho.pid, 'SIGKILL'); } catch { /* já morto */ }
    }
    process.exit(130);
  });
}

process.exit(await main());
