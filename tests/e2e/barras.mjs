// Barras com comprimento máximo e emenda automática, e nó de desvio (fase 4, ficha F6b), em Chrome real.
// Esgoto Krona DN 100 de 10 m em um clique vira 2 barras com luva (o tubo cortado da Krona não tem bolsa); Verificar rede limpa; eletroduto
// DN 25 de 10 m e a tabela de Quantitativos elétricos (2 barras + 1 luva); Unir dois trechos paralelos deslocados cria o desvio; um
// Ctrl+Z desfaz tudo. Traçado e Unir pelo mouse; atalhos de programa, anotados: enquadramento da vista, leitura do estado e o desfazer pelo store.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5232/?debug=1' node tests/e2e/barras.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, clickWorld, makeReporter, worldToPage } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5232/?debug=1';
const OUT = process.env.SHOTS ?? '/tmp/claude-0/-home-user-Hestia/e0b36f0f-5cd5-5bfc-b964-572e233c1fd8/scratchpad/barras';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
const ESG = 'fam_krona_esgoto_tubo_corte';
const ETUBO = 'fam_krona_eletrica_tubo_corte';
const CORR = 'fam_tigre_tigreflex_amarelo';
const comps = () => page.evaluate(() => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component').map((e) => ({ id: e.id, f: e.familyId, DN: e.values?.DN, L: e.values?.L, x: e.x, y: e.y, z: e.z })));
const extremos = (id) => page.evaluate((id) => {
  const { engine, editor } = window.__hestia; const p = editor.store.project; const c = p.elements[id];
  const l = [...engine.resolverComponente(p, c).ligacoes].sort((a, b) => a.posicao[2] - b.posicao[2]);
  return { a: [...engine.ligacaoNoMundo(l[0], c).posicaoMundo], b: [...engine.ligacaoNoMundo(l[l.length - 1], c).posicaoMundo] };
}, id);
const rede = () => page.evaluate(() => window.__hestia.engine.diagnosticarRede(window.__hestia.editor.store.project).filter((d) => ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexao_invalida', 'conexoes_coladas', 'curvatura_fechada'].includes(d.codigo)).map((d) => d.codigo));
const status = () => page.evaluate(() => { const s = window.__hestia.useUi.getState().status; return typeof s === 'string' ? s : JSON.stringify(s ?? ''); });
const vista = (cx, cy, zoom) => page.evaluate(([cx, cy, zoom]) => { const e = window.__hestia.editor; e.setViewport({ ...e.viewport(), cx, cy, zoom }); }, [cx, cy, zoom]);
const aba = async (n) => { await page.evaluate(() => window.__hestia.useUi.setState({ selection: [] })); await page.keyboard.press('Escape'); await page.locator('.ribbon-tabs .rtab:visible', { hasText: new RegExp(`^${n}$`) }).first().click(); await page.waitForTimeout(150); };
const botao = (n) => page.getByRole('button', { name: n, exact: true }).first();
const cota = async (z) => { await page.locator('#place-tubo-z').fill(String(z)); await page.locator('#place-tubo-z').press('Enter'); await page.waitForTimeout(120); };
const ativar = async (ferramenta, familia, dn, z) => {
  await page.keyboard.press('Escape');
  await botao(ferramenta).click();
  await page.waitForSelector('#place-tubo-dn', { timeout: 15_000 });
  await page.locator('#place-tubo-familia').selectOption(familia);
  await page.locator('#place-tubo-dn').selectOption(String(dn));
  await cota(z);
};
const traco = async (pts) => { for (const [x, y] of pts) await clickWorld(page, x, y); await page.keyboard.press('Escape'); await page.waitForTimeout(250); };
const selecionar = async (id) => { await page.evaluate((id) => { window.__hestia.editor.setTool('select'); window.__hestia.useUi.setState({ selection: [id] }); }, id); await page.waitForTimeout(200); };
const arrastar = async (de, para, { ctrl = false, alt = false } = {}) => {
  const a = await worldToPage(page, de[0], de[1]); const b = await worldToPage(page, para[0], para[1]);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  if (ctrl) await page.keyboard.down('Control');
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 6 });
  await shot(`drag-${Date.now() % 100000}`);
  await page.mouse.up();
  if (ctrl) await page.keyboard.up('Control');
  if (alt) await page.keyboard.up('Alt');
  await page.waitForTimeout(300);
};
const tubos = async (f) => (await comps()).filter((c) => c.f === f);

const nComps = async () => (await comps()).length;
const desfazer = async () => { await page.evaluate(() => window.__hestia.editor.store.undo()); await page.waitForTimeout(250); };
const selecionarVarios = async (ids) => { await page.evaluate((ids) => { window.__hestia.editor.setTool('select'); window.__hestia.useUi.setState({ selection: ids }); }, ids); await page.waitForTimeout(200); };
const ferramenta = async (nome, ids = null, nth = 0) => {
  await aba('Modificar');
  await page.keyboard.press('Escape');
  if (ids) await selecionarVarios(ids); // a aba limpa a seleção: seleciona depois dela
  await page.getByRole('button', { name: nome, exact: true }).nth(nth).click();
  await page.waitForTimeout(150);
};
const nLig = async () => page.evaluate(() => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component').reduce((n, c) => n + Object.keys(c.ligacoes ?? {}).length, 0));
const idsDoNivel = async () => (await comps()).map((c) => c.id);
const mover = async (x, y) => page.mouse.move(...Object.values(await worldToPage(page, x, y)));


const luvas = async (f) => (await comps()).filter((c) => c.f === f);
const abrirQuantitativos = async () => {
  await aba('Sistemas');
  await page.getByRole('button', { name: 'Quantitativos elétricos', exact: true }).first().click();
  await page.waitForSelector('.circ-quant', { timeout: 15_000 });
  await page.waitForTimeout(300);
};
const linhas = () => page.locator('table.circ-quant tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent.trim())));
const verificarRede = async () => {
  await aba('Sistemas');
  await botao('Verificar rede').click();
  await page.waitForFunction(() => document.querySelector('[role="dialog"]') !== null, null, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return (await page.locator('[role="dialog"] li, [role="dialog"] tr').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
};

try {
  await rep.step('1. esgoto Krona DN 100: 10 m em um clique viram 2 barras com a luva do tipo; rede limpa; um Ctrl+Z desfaz tudo', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    await aba('Sistemas');
    await ativar('Tubo', ESG, 100, 0.5);
    await vista(5, 0, 70);
    await clickWorld(page, 0, 0);
    await clickWorld(page, 10, 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    console.log('  status:', (await status()).slice(0, 220));
    const t = (await tubos(ESG)).sort((a, b) => a.x - b.x);
    const lv = await luvas('fam_krona_esgoto_luva');
    rep.check('2 barras de tubo', t.length === 2, `${t.length}`);
    rep.check('1 luva de emenda', lv.length === 1, `${lv.length}`);
    rep.check('1ª barra de 6 m (L = 6000)', t.length === 2 && Math.abs(Number(t[0].L) - 6000) < 1, `L=${t.map((x) => x.L).join(' + ')}`);
    rep.check('as barras cabem no máximo da família (L <= 6000)', t.every((x) => Number(x.L) <= 6000 + 1e-6), '');
    rep.check('diagnóstico do motor: rede sem afastada, colada nem incompatível', (await rede()).length === 0, (await rede()).join(','));
    await shot('01-esgoto-10m-duas-barras');
    await vista(6, 0, 400);
    await shot('02-emenda-luva-detalhe');
    await vista(5, 0, 70);
    const itens = await verificarRede();
    rep.check('Verificar rede (tela): sem afastada, incompatível nem colada', !itens.some((x) => /afastad|incompat|colad/i.test(x)), itens.filter((x) => /afastad|incompat|colad/i.test(x)).join(' | ').slice(0, 200) || 'sem esses avisos');
    await shot('03-verificar-rede');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await desfazer();
    rep.check('um Ctrl+Z remove as barras e a luva (nenhum componente)', (await nComps()) === 0, `${await nComps()}`);
  });

  await rep.step('2. eletroduto DN 25 de 10 m e Quantitativos elétricos: 2 barras + 1 luva', async () => {
    await aba('Sistemas');
    await ativar('Eletroduto', ETUBO, 25, 0.5);
    await vista(5, 0, 70);
    await clickWorld(page, 0, 0);
    await clickWorld(page, 10, 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    console.log('  status:', (await status()).slice(0, 220));
    rep.check('2 trechos de eletroduto e 1 luva', (await tubos(ETUBO)).length === 2 && (await luvas('fam_krona_eletrica_luva')).length === 1, `${(await tubos(ETUBO)).length} trechos, ${(await luvas('fam_krona_eletrica_luva')).length} luva(s)`);
    await shot('04-eletroduto-10m');
    await abrirQuantitativos();
    const l = await linhas();
    console.log('  linhas:', JSON.stringify(l.filter((x) => /Eletroduto|Barra|Luva/.test(x.join(' ')))));
    const barra = l.find((x) => x[1] === 'Barra');
    const luva = l.find((x) => x[1] === 'Luva');
    rep.check('linha Barra: DN 25, barra de 6 m, quantidade 2', !!barra && /DN 25/.test(barra[2]) && /6/.test(barra[2]) && barra[3] === '2', JSON.stringify(barra));
    rep.check('linha Luva: DN 25, quantidade 1', !!luva && /DN 25/.test(luva[2]) && luva[3] === '1', JSON.stringify(luva));
    await shot('05-quantitativos-eletricos');
    await page.locator('[role="dialog"]').last().locator('button.btn', { hasText: /^Fechar$/ }).click();
    await page.waitForTimeout(250);
  });

  await rep.step('3. Unir dois trechos de esgoto paralelos e deslocados cria o desvio com duas curvas de 45°; um Ctrl+Z desfaz tudo', async () => {
    await aba('Sistemas');
    await ativar('Tubo', ESG, 100, 0.5);
    await vista(1.5, 5.25, 130);
    await traco([[0, 5], [1, 5]]);
    await ativar('Tubo', ESG, 100, 0.5);
    await traco([[2, 5.5], [3, 5.5]]);
    const antes = await nComps();
    await shot('06-paralelos-antes');
    await ferramenta('Unir geometria');
    await clickWorld(page, 0.9, 5);
    await mover(2.1, 5.5);
    await shot('07-previa-unir-desvio');
    await clickWorld(page, 2.1, 5.5);
    await page.waitForTimeout(300);
    console.log('  status:', (await status()).slice(0, 220));
    const j45 = await luvas('fam_krona_esgoto_joelho45');
    rep.check('duas curvas de 45° no desvio', j45.length === 2, `${j45.length}`);
    rep.check('trechos novos entre as curvas (tubo curto)', (await nComps()) >= antes + 3, `${antes} -> ${await nComps()}`);
    rep.check('rede sem afastada, colada nem incompatível', (await rede()).length === 0, (await rede()).join(','));
    await shot('08-desvio-criado');
    await desfazer();
    rep.check('um Ctrl+Z desfaz o desvio inteiro', (await nComps()) === antes && (await luvas('fam_krona_esgoto_joelho45')).length === 0, `${antes} -> ${await nComps()}`);
    await shot('09-desvio-desfeito');
  });
} finally {
  rep.check('sem erros de console', erros.length === 0, erros.slice(0, 3).join(' | '));
  await browser.close();
  rep.summary();
  process.exitCode = rep.steps.every((s) => s.status === 'PASS') ? 0 : 1;
}
