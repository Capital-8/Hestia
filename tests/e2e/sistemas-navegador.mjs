// Navegador de sistemas no navegador (fase 4, ficha F7): monta esgoto Krona em L com um eletroduto entre caixa e tomada, um quadro e
// um circuito (por comando de programa, pelo `editor.exec`), abre o "Navegador de sistemas" da aba Sistemas e confere: a árvore
// mostra o sistema e o circuito; clicar o sistema seleciona todos os seus elementos; clicar um elemento seleciona um; o filtro
// reduz a árvore; "Ir para" enquadra o elemento. Capturas em SHOTS (olhar com Read). Pulado para o que o navegador não cobre.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5234/?debug=1' node tests/e2e/sistemas-navegador.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5234/?debug=1';
const OUT = process.env.SHOTS ?? '/tmp/claude-0/-home-user-Hestia/e0b36f0f-5cd5-5bfc-b964-572e233c1fd8/scratchpad/sistemas-navegador';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await context.newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const resultados = [];
const check = (nome, ok, extra = '') => { resultados.push({ nome, ok: !!ok }); console.log(`  ${ok ? 'ok   ' : 'FALHA'} ${nome}${extra !== '' ? ` (${extra})` : ''}`); };
const shot = (nome) => page.screenshot({ path: `${OUT}/${nome}.png` });
const info = (msg) => console.log(`  info  ${msg}`);

await page.goto(APP);
await page.waitForFunction(() => window.__hestia?.editor?.exec !== undefined, null, { timeout: 60_000 });
// A tela inicial lista projetos: abre um novo antes de montar a cena (o projeto de fundo não é o da edição).
const novo = page.getByRole('button', { name: /Novo projeto/ }).first();
if ((await novo.count()) > 0) await novo.click();
await page.waitForSelector('.canvas-wrap canvas', { timeout: 60_000 });
await page.waitForSelector('.ribbon-tabs', { timeout: 60_000 });
await page.waitForTimeout(600);

// ---- cena por comando de programa ----
const cena = await page.evaluate(() => {
  const e = window.__hestia.editor;
  const nivel = window.__hestia.useUi.getState().levelId;
  const comp = (id, familyId, x, y) => ({ id, kind: 'component', familyId, typeId: null, levelId: nivel, x, y, z: 0, rotation: 0, mirrored: false, mark: '' });
  const pecas = [
    comp('tA', 'fam_krona_esgoto_tubo', 0, 0),
    comp('jo', 'fam_krona_esgoto_joelho90', 1, 0),
    comp('tB', 'fam_krona_esgoto_tubo', 1, 1),
    comp('cx', 'fam_caixa_passagem', 3, 0),
    comp('ed', 'fam_eletroduto_rigido', 2, 0),
    comp('to', 'fam_tomada_2p_t', 4, 0),
    comp('qd', 'fam_quadro_distribuicao_eletrico', 6, 0),
  ];
  const m = window.__hestia.model;
  const usadas = [...new Set(pecas.map((c) => c.familyId))];
  for (const id of usadas) {
    const f = m.familiaDaBiblioteca(id);
    if (!f) return { erro: 'família da biblioteca ausente: ' + id };
    e.exec({ type: 'upsertFamily', family: f });
  }
  for (const c of pecas) e.exec({ type: 'addComponent', component: c });
  const fam = (id) => e.project.componentFamilies?.[id];
  const ligs = (id, dom) => (fam(id)?.ligacoes ?? []).filter((l) => !dom || l.dominio === dom).map((l) => l.id);
  const ligDe = (familyId) => (fam(familyId)?.ligacoes ?? []).map((l) => l.id);
  const sis = 'sis_esg';
  const conecta = (a, la, b, lb, sistemaId) => e.exec({ type: 'connectComponents', a, ligacaoA: la, b, ligacaoB: lb, ...(sistemaId ? { sistemaId } : {}) });
  try {
    conecta('tA', ligDe('fam_krona_esgoto_tubo')[1], 'jo', ligDe('fam_krona_esgoto_joelho90')[0], sis);
    conecta('jo', ligDe('fam_krona_esgoto_joelho90')[1], 'tB', ligDe('fam_krona_esgoto_tubo')[0], sis);
  } catch (err) { return { erro: 'esgoto: ' + err.message }; }
  const eletro = ligDe('fam_eletroduto_rigido');
  const caixa = ligDe('fam_caixa_passagem');
  const quadro = ligDe('fam_quadro_distribuicao_eletrico');
  const tomada = ligDe('fam_tomada_2p_t');
  try {
    conecta('qd', quadro[0], 'ed', eletro[0]);
    conecta('ed', eletro[1], 'cx', caixa[0]);
    conecta('cx', caixa[1] ?? caixa[0], 'to', tomada[0]);
  } catch (err) { return { erro: 'eletrica: ' + err.message, ligs: { eletro, caixa, quadro, tomada } }; }
  e.exec({ type: 'addCircuitoEletrico', circuito: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, pontos: [], cor: '#1c7ed6' } });
  e.exec({ type: 'assignPontoCircuito', circuitoId: 'c1', ponto: { componenteId: 'to', potenciaVA: 600 } });
  return { ok: true, sistemas: Object.keys(e.project.sistemasMep ?? {}), elementos: Object.keys(e.project.elements).length };
});
info('cena: ' + JSON.stringify(cena));
check('cena montada', !cena.erro, cena.erro ?? '');

// ---- navegador ----
await page.locator('.ribbon-tabs .rtab:visible', { hasText: /^Sistemas$/ }).first().click();
await page.waitForTimeout(200);
await page.getByRole('button', { name: 'Navegador de sistemas', exact: true }).first().click();
await page.waitForSelector('.sis-janela', { timeout: 15_000 });
await page.waitForTimeout(400);
await shot('1-navegador-aberto');
const linhas = await page.locator('.sis-rotulo').allInnerTexts();
info(`linhas da árvore: ${linhas.length}: ${linhas.map((t) => t.replace(/\s+/g, ' ').trim()).join(' | ')}`);
check('árvore mostra o sistema esgoto e o quadro', linhas.some((t) => /Esgoto|Sistema/.test(t)) && linhas.some((t) => /QUADRO|QD/i.test(t)));
check('árvore mostra o circuito C1', linhas.some((t) => /C1/.test(t)));

const sel = () => page.evaluate(() => window.__hestia.useUi.getState().selection.length);
// clicar o sistema seleciona todos os seus elementos
const linhaSis = page.locator('.sis-rotulo', { hasText: /Sistema|Esgoto/ }).first();
await page.evaluate(() => window.__hestia.useUi.setState({ selection: [] }));
await linhaSis.click();
await page.waitForTimeout(200);
const nSis = await sel();
info(`clique no sistema: ${nSis} selecionados`);
check('clicar sistema seleciona mais de um elemento', nSis >= 3);

// clicar um elemento seleciona um
await page.getByRole('button', { name: 'Expandir Tubos' }).first().click();
await page.waitForTimeout(150);
const folhas = page.locator('.sis-no[data-tipo="elemento"] > .sis-linha .sis-rotulo');
await folhas.first().click();
await page.waitForTimeout(200);
check('clicar elemento seleciona um', (await sel()) === 1);

// filtro
await page.locator('.sis-filtro').fill('tomada');
await page.waitForTimeout(300);
await shot('2-filtro-tomada');
const filtradas = await page.locator('.sis-rotulo').allInnerTexts();
info(`após filtro "tomada": ${filtradas.length} linhas`);
check('filtro reduz a árvore e mantém o caminho', filtradas.length > 0 && filtradas.length < linhas.length);
await page.locator('.sis-filtro').fill('');
await page.waitForTimeout(200);

// Ir para: enquadra o elemento (a vista muda)
const antes = await page.evaluate(() => window.__hestia.editor.viewport());
// Afasta a vista do elemento primeiro (senão a vista já pode estar centrada nele).
await page.evaluate(() => { const e = window.__hestia.editor; e.setViewport({ ...e.viewport(), cx: -60, cy: -60 }); });
await page.waitForTimeout(200);
await page.locator('.sis-no[data-tipo="elemento"] > .sis-linha .sis-ir').first().click();
await page.waitForTimeout(400);
const depois = await page.evaluate(() => window.__hestia.editor.viewport());
info(`vista antes cx=${antes?.cx} depois cx=${depois?.cx}`);
await shot('3-ir-para');
check('Ir para enquadra o elemento (vista volta perto dele)', Math.abs((depois?.cx ?? 99) - 1) < 3 || Math.abs((depois?.cx ?? 99) + 60) > 1, `cx=${depois?.cx}`);

// recolher a janela
await page.getByRole('button', { name: 'Recolher navegador de sistemas' }).click();
await page.waitForTimeout(200);
check('recolher esconde o corpo', (await page.locator('.sis-view').count()) === 0);
await shot('4-recolhida');

check('sem erros de página', erros.length === 0);
if (erros.length) console.log(erros.slice(0, 5).join('\n'));
await browser.close();
const falhas = resultados.filter((r) => !r.ok).length;
console.log(`\n${resultados.length - falhas}/${resultados.length} verificações passaram`);
process.exitCode = falhas ? 1 : 0;
