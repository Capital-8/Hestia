// Emenda automática em TODAS as edições, desvio no traçado novo e quantitativos hidráulicos (fase 4, ficha F6c), em Chrome real.
// Esgoto Krona DN 100 de 10 m (2 barras): arrastar a ponta para 14 m (3 barras) e para 5 m (1 barra); comprimento digitado no painel; Dividir no
// meio de uma barra e na emenda; desvio no traçado novo (clique na porta de outro tubo, paralelo e deslocado); Quantitativos hidráulicos; Verificar
// rede limpa; um Ctrl+Z por gesto. Traçado e edição pelo mouse e pelos campos; atalhos de programa, anotados: enquadramento da vista, leitura do
// estado e o desfazer pelo store.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5233/?debug=1' node tests/e2e/barras-edicao.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, clickWorld, makeReporter, worldToPage } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5233/?debug=1';
const OUT = process.env.SHOTS ?? '/tmp/claude-0/-home-user-Hestia/e0b36f0f-5cd5-5bfc-b964-572e233c1fd8/scratchpad/barras-edicao';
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
  await page.getByRole('button', { name: 'Quantitativos hidráulicos', exact: true }).first().click();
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

const ordem = async () => (await tubos(ESG)).sort((a, b) => a.x - b.x);
const nLuvas = async () => (await luvas('fam_krona_esgoto_luva')).length;
const foto = () => page.evaluate(() => JSON.stringify(window.__hestia.editor.store.project.elements));
const pontaFinal = async () => { const t = await ordem(); const e = await extremos(t[t.length - 1].id); return e.a[0] > e.b[0] ? e.a : e.b; };

try {
  await rep.step('1. esgoto Krona DN 100 de 10 m em um clique: 2 barras e 1 luva; rede limpa', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    await aba('Sistemas');
    await ativar('Tubo', ESG, 100, 0.5);
    await vista(6, 0, 60);
    await clickWorld(page, 0, 0);
    await clickWorld(page, 10, 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    rep.check('2 barras e 1 luva', (await ordem()).length === 2 && (await nLuvas()) === 1, `${(await ordem()).length} barras, ${await nLuvas()} luvas`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('01-10m-duas-barras');
  });

  await rep.step('2. arrastar a ponta para 14 m: 3 barras recalculadas, ids antigos mantidos; um Ctrl+Z volta a 2', async () => {
    const antigos = (await ordem()).map((t) => t.id);
    const antes = await foto();
    const fim = await pontaFinal();
    await selecionar((await ordem())[1].id);
    await arrastar([fim[0], fim[1]], [14, 0]);
    console.log('  status:', (await status()).slice(0, 240));
    const t = await ordem();
    rep.check('3 barras e 2 luvas', t.length === 3 && (await nLuvas()) === 2, `${t.length} barras, ${await nLuvas()} luvas`);
    rep.check('os ids das 2 barras antigas continuam', antigos.every((id) => t.some((x) => x.id === id)), `${antigos} em ${t.map((x) => x.id)}`);
    rep.check('todas as barras dentro de 6 m', t.every((x) => Number(x.L) <= 6000 + 1e-6), t.map((x) => Math.round(Number(x.L))).join(' + '));
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('02-esticado-14m');
    await desfazer();
    rep.check('um Ctrl+Z volta ao estado de 10 m', (await foto()) === antes, '');
  });

  await rep.step('3. arrastar a ponta para 5 m: uma barra só, sem luva; um Ctrl+Z volta', async () => {
    const antes = await foto();
    const fim = await pontaFinal();
    await selecionar((await ordem())[1].id);
    await arrastar([fim[0], fim[1]], [5, 0]);
    const t = await ordem();
    rep.check('1 barra e nenhuma luva', t.length === 1 && (await nLuvas()) === 0, `${t.length} barras, ${await nLuvas()} luvas`);
    rep.check('barra de 5 m', t.length === 1 && Math.abs(Number(t[0].L) - 5000) < 2, `${t[0]?.L}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('03-encurtado-5m');
    await desfazer();
    rep.check('um Ctrl+Z volta ao estado de 10 m', (await foto()) === antes, '');
  });

  await rep.step('4. comprimento digitado no painel (L = 13 m) recalcula as barras', async () => {
    await selecionar((await ordem())[0].id);
    await page.waitForSelector('#p-comp-L', { timeout: 15_000 });
    const campo = page.locator('#p-comp-L');
    console.log('  campo L antes:', await campo.inputValue());
    await campo.fill('13');
    await campo.press('Enter');
    await page.waitForTimeout(500);
    console.log('  status:', (await status()).slice(0, 240));
    const t = await ordem();
    const e = await extremos(t[0].id);
    rep.check('3 barras para 13 m', t.length === 3, `${t.length}: ${t.map((x) => Math.round(Number(x.L))).join(' + ')}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('04-comprimento-digitado');
    await desfazer();
    rep.check('um Ctrl+Z volta a 2 barras', (await ordem()).length === 2, `${(await ordem()).length}`);
  });

  await rep.step('5. Dividir: no meio de uma barra (3 barras) e na emenda (abre a emenda)', async () => {
    await aba('Modificar');
    await page.keyboard.press('Escape');
    await botao('Dividir elemento').click();
    await page.locator('#opt-splittubo').selectOption('luva');
    await clickWorld(page, 2, 0);
    rep.check('divide a barra: 3 barras e 2 luvas', (await ordem()).length === 3 && (await nLuvas()) === 2, `${(await ordem()).length} barras, ${await nLuvas()} luvas`);
    await shot('05-dividido-na-barra');
    await desfazer();
    const lv = (await luvas('fam_krona_esgoto_luva'))[0];
    await clickWorld(page, lv.x, lv.y);
    rep.check('na emenda: a luva sai e as barras ficam', (await ordem()).length === 2 && (await nLuvas()) === 0, `${(await ordem()).length} barras, ${await nLuvas()} luvas`);
    await shot('06-emenda-aberta');
    await desfazer();
    rep.check('um Ctrl+Z reabre a luva', (await nLuvas()) === 1, `${await nLuvas()}`);
  });

  await rep.step('6. desvio no traçado novo: clique na ponta de um tubo e na porta de outro, paralelo e deslocado', async () => {
    await aba('Sistemas');
    await ativar('Tubo', ESG, 100, 0.5);
    await vista(1.5, 5.25, 130);
    await traco([[0, 5], [1, 5]]);
    await ativar('Tubo', ESG, 100, 0.5);
    await traco([[3, 5.5], [4, 5.5]]);
    const antes = await nComps();
    await ativar('Tubo', ESG, 100, 0.5);
    await clickWorld(page, 1, 5);
    await mover(3, 5.5);
    await shot('07-previa-desvio-no-traco');
    await clickWorld(page, 3, 5.5);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    console.log('  status:', (await status()).slice(0, 240));
    rep.check('duas curvas de 45° no desvio', (await luvas('fam_krona_esgoto_joelho45')).length === 2, `${(await luvas('fam_krona_esgoto_joelho45')).length}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('08-desvio-no-traco');
    await desfazer();
    rep.check('um Ctrl+Z desfaz o desvio inteiro', (await nComps()) === antes, `${antes} -> ${await nComps()}`);
  });

  await rep.step('7. Quantitativos hidráulicos com barras reais, sobras e a luva de emenda; Verificar rede limpa', async () => {
    await abrirQuantitativos();
    const l = await linhas();
    console.log('  linhas:', JSON.stringify(l));
    const barra = l.find((x) => x[0] === 'Barra');
    const luva = l.find((x) => /Luva/.test(x[0]));
    rep.check('linha Barra: DN 100, barra de 6 m, com sobra', !!barra && /DN 100/.test(barra[1]) && /6 m/.test(barra[1]) && barra[4] !== '', JSON.stringify(barra));
    rep.check('linha da luva de emenda (DN 100)', !!luva && /DN 100/.test(luva[1]), JSON.stringify(luva));
    await shot('09-quantitativos-hidraulicos');
    await page.locator('[role="dialog"]').last().locator('button.btn', { hasText: /^Fechar$/ }).click();
    await page.waitForTimeout(250);
    const itens = await verificarRede();
    rep.check('Verificar rede (tela): sem afastada, incompatível nem colada', !itens.some((x) => /afastad|incompat|colad/i.test(x)), itens.filter((x) => /afastad|incompat|colad/i.test(x)).join(' | '));
    await shot('10-verificar-rede');
  });
} finally {
  rep.check('sem erros de console', erros.length === 0, erros.slice(0, 3).join(' | '));
  await browser.close();
  rep.summary();
  process.exitCode = rep.steps.every((s) => s.status === 'PASS') ? 0 : 1;
}
