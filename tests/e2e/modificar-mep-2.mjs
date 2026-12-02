// Ferramentas da aba Modificar sobre tubo e eletroduto (fase 4, ficha F6a PARTE 2), em Chrome real.
// Esgoto Krona DN 100: Unir dois trechos colineares, Alinhar a cota, Paralelo, Girar o conjunto em L, Copiar e Matriz; elétrica: dois
// eletrodutos paralelos e Copiar do conjunto caixa + eletroduto + caixa + tomada. Traçado e edição pelo mouse; atalhos de programa,
// anotados: seleção por store, enquadramento da vista, leitura do estado e a semeadura das peças da elétrica (a biblioteca por cartão já
// é coberta por eletrica-completo.mjs).
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5231/?debug=1' node tests/e2e/modificar-mep-2.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, clickWorld, makeReporter, worldToPage } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5231/?debug=1';
const OUT = process.env.SHOTS ?? '/tmp/claude-0/-home-user-Hestia/e0b36f0f-5cd5-5bfc-b964-572e233c1fd8/scratchpad/modificar-mep-2';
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

try {
  await rep.step('1. esgoto DN 100: dois trechos na mesma linha com folga; Unir (Unir geometria) clicando perto das pontas: viram um só', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    await aba('Sistemas');
    await ativar('Tubo', ESG, 100, 0.5);
    await vista(1.5, 0.5, 130);
    await traco([[0, 0], [1, 0]]);
    await ativar('Tubo', ESG, 100, 0.5);
    await traco([[2, 0], [3, 0]]);
    rep.check('2 trechos antes', (await tubos(ESG)).length === 2, `${(await tubos(ESG)).length}`);
    await shot('01-antes-unir');
    await ferramenta('Unir geometria');
    await clickWorld(page, 0.9, 0);
    await mover(2.1, 0);
    await shot('02-previa-unir');
    await clickWorld(page, 2.1, 0);
    await page.waitForTimeout(300);
    console.log('  status:', await status());
    const t = await tubos(ESG);
    rep.check('1 trecho depois de Unir, com 3000 mm', t.length === 1 && Math.abs(Number(t[0].L) - 3000) < 1, `${t.length} trechos, L=${t[0]?.L}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('03-unido');
    await desfazer();
    rep.check('um Ctrl+Z volta aos 2 trechos', (await tubos(ESG)).length === 2, `${(await tubos(ESG)).length}`);
    await page.evaluate(() => window.__hestia.editor.store.redo?.());
    await page.waitForTimeout(250);
  });

  await rep.step('2. Alinhar a cota: trecho em y = 3 (z 0,8) vai à cota do trecho em y = 0 (z 0,5)', async () => {
    await aba('Sistemas');
    await ativar('Tubo', ESG, 100, 0.8);
    await vista(1.5, 1.5, 120);
    await traco([[0, 3], [3, 3]]);
    await ferramenta('Alinhar');
    await clickWorld(page, 0.5, 0);
    await mover(1.5, 3);
    await shot('04-previa-alinhar');
    await clickWorld(page, 1.5, 3);
    await page.waitForTimeout(300);
    console.log('  status:', await status());
    const zs = [];
    for (const c of await tubos(ESG)) { const e = await extremos(c.id); zs.push([e.a[1], e.a[2]]); }
    const z3 = zs.find(([y]) => Math.abs(y - 3) < 0.01);
    rep.check('trecho de y = 3 agora na cota 0,5', z3 !== undefined && Math.abs(z3[1] - 0.5) < 0.005, JSON.stringify(zs));
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('05-alinhado');
  });

  await rep.step('3. Parede paralela (Paralelo) sobre o tubo: cópia ao lado, clicando a 0,4 m', async () => {
    const antes = (await tubos(ESG)).length;
    await ferramenta('Parede paralela');
    await clickWorld(page, 1.5, 3);
    await mover(1.5, 3.4);
    await shot('06-previa-paralelo');
    await clickWorld(page, 1.5, 3.4);
    await page.waitForTimeout(300);
    console.log('  status:', await status());
    rep.check('um trecho a mais', (await tubos(ESG)).length === antes + 1, `${antes} -> ${(await tubos(ESG)).length}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('07-paralelo');
  });

  let conjuntoL = [];
  await rep.step('4. esgoto em L (12;0)-(14;0)-(14;2): Girar o conjunto 90 graus (centro, referência, destino); ligações internas mantidas', async () => {
    await aba('Sistemas');
    await ativar('Tubo', ESG, 100, 0.5);
    await vista(13, 1, 120);
    const antesIds = new Set(await idsDoNivel());
    await traco([[12, 0], [14, 0], [14, 2]]);
    conjuntoL = (await idsDoNivel()).filter((id) => !antesIds.has(id));
    const lig0 = await nLig();
    await ferramenta('Rotacionar', conjuntoL);
    await clickWorld(page, 12, 0);
    await clickWorld(page, 13, 0);
    await mover(12, 1);
    await shot('08-previa-girar');
    await clickWorld(page, 12, 1);
    await page.waitForTimeout(300);
    console.log('  status:', await status());
    const ex = [];
    for (const c of (await tubos(ESG)).filter((c) => conjuntoL.includes(c.id))) ex.push(await extremos(c.id));
    rep.check('um trecho do conjunto agora sobe em y (girou 90 graus)', ex.some((e) => Math.abs(e.a[0] - 12) < 0.01 && Math.max(e.a[1], e.b[1]) > 1.5), JSON.stringify(ex));
    rep.check('ligações mantidas', (await nLig()) === lig0, `${lig0} -> ${await nLig()}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('09-girado');
  });

  await rep.step('5. Copiar o conjunto girado (base e destino) e Matriz linear; um Ctrl+Z por gesto', async () => {
    const n0 = await nComps();
    const lig0 = await nLig();
    await ferramenta('Copiar', conjuntoL, 1);
    await clickWorld(page, 12, 0);
    await clickWorld(page, 16, 0);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    console.log('  status:', await status());
    rep.check('cópia: peças dobraram', (await nComps()) === n0 + conjuntoL.length, `${n0} -> ${await nComps()}`);
    rep.check('cópia: ligações internas copiadas (dobraram)', (await nLig()) === 2 * lig0, `${lig0} -> ${await nLig()}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await vista(14, 1, 90);
    await shot('10-copiado');
    await desfazer();
    rep.check('um Ctrl+Z desfaz a cópia', (await nComps()) === n0, `${await nComps()}`);
    await ferramenta('Matriz', conjuntoL);
    await clickWorld(page, 12, 0);
    await clickWorld(page, 16, 0);
    await page.waitForTimeout(300);
    console.log('  status:', await status());
    const n1 = await nComps();
    rep.check('matriz criou pelo menos uma cópia do conjunto', n1 >= n0 + conjuntoL.length, `${n0} -> ${n1}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await vista(16, 1, 70);
    await shot('11-matriz');
  });

  await rep.step('6. elétrica: Paralelo cria o segundo eletroduto; depois caixa + eletroduto + caixa + tomada são copiados juntos', async () => {
    await page.evaluate(() => window.__hestia.editor.setTool('select'));
    await aba('Sistemas');
    await ativar('Eletroduto', ETUBO, 20, 0.5);
    await vista(25, 0.5, 100);
    await traco([[20, 0], [23, 0]]);
    const antes = (await tubos(ETUBO)).length;
    await ferramenta('Parede paralela');
    await clickWorld(page, 21.5, 0);
    await mover(21.5, 0.3);
    await clickWorld(page, 21.5, 0.3);
    await page.waitForTimeout(300);
    console.log('  status:', await status());
    rep.check('dois eletrodutos paralelos', (await tubos(ETUBO)).length === antes + 1, `${antes} -> ${(await tubos(ETUBO)).length}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('12-eletrodutos-paralelos');
    // Semeadura (atalho de programa): duas caixas 4x4 ligadas por um eletroduto, e uma tomada ao lado.
    const ids = await page.evaluate(() => {
      const { editor, model, engine } = window.__hestia;
      const s = editor.store;
      for (const id of ['fam_krona_eletrica_caixa_4x4', 'fam_tomada_2p_t', 'fam_krona_eletrica_tubo_corte']) if (!s.project.componentFamilies?.[id]) s.exec({ type: 'upsertFamily', family: structuredClone(model.familiaDaBiblioteca(id)) });
      const lv = s.project.levels[0].id;
      const mk = (id, fam, x, y, z) => { const f = model.familiaDaBiblioteca(fam); s.exec({ type: 'addComponent', component: { id, kind: 'component', familyId: fam, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null, levelId: lv, x, y, z, rotation: 0, mirrored: false, values: {}, mark: id } }); };
      mk('sx_c1', 'fam_krona_eletrica_caixa_4x4', 26, 3, 0.3);
      mk('sx_c2', 'fam_krona_eletrica_caixa_4x4', 28.5, 3, 0.3);
      mk('sx_tom', 'fam_tomada_2p_t', 30, 3, 0.3);
      const porta = (id, lig) => { const c = s.project.elements[id]; return engine.ligacaoNoMundo(engine.resolverComponente(s.project, c).ligacoes.find((l) => l.id === lig), c).posicaoMundo; };
      s.exec({ type: 'addComponent', component: engine.trechoDeTubo(porta('sx_c1', 'd'), porta('sx_c2', 'c'), { id: 'fam_krona_eletrica_tubo_corte' }, 20, { id: 'sx_t', levelId: lv }) });
      s.exec({ type: 'connectComponents', a: 'sx_c1', ligacaoA: 'd', b: 'sx_t', ligacaoB: 'a' });
      s.exec({ type: 'connectComponents', a: 'sx_c2', ligacaoA: 'c', b: 'sx_t', ligacaoB: 'b' });
      return ['sx_c1', 'sx_c2', 'sx_t', 'sx_tom'];
    });
    await vista(28, 1.5, 100);
    await shot('13-conjunto-eletrico');
    const n0 = await nComps();
    const lig0 = await nLig();
    await ferramenta('Copiar', ids, 1);
    await clickWorld(page, 26, 3);
    await mover(26, 0.2);
    await shot('14-previa-copiar-eletrico');
    await clickWorld(page, 26, 0.2);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    console.log('  status:', await status());
    rep.check('4 peças copiadas', (await nComps()) === n0 + 4, `${n0} -> ${await nComps()}`);
    rep.check('ligações internas (caixa-eletroduto-caixa) copiadas', (await nLig()) === lig0 + 4, `${lig0} -> ${await nLig()}`);
    rep.check('rede limpa', (await rede()).length === 0, (await rede()).join(','));
    await shot('15-copiado-eletrico');
  });
} finally {
  rep.check('sem erros de console', erros.length === 0, erros.slice(0, 3).join(' | '));
  await browser.close();
  rep.summary();
  process.exitCode = rep.steps.every((s) => s.status === 'PASS') ? 0 : 1;
}
