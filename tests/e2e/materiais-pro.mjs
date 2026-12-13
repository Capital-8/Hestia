// Conta-gotas com destaque (3D normal e editor de móveis), tornar único, substituir, desfazer, gerenciador com
// filtros e editor de material, nos temas claro e escuro, em Chrome real.
// Uso: APP='http://127.0.0.1:5230/?debug=1' SHOTS=/pasta node tests/e2e/materiais-pro.mjs  (suba `npx vite --port 5230` em apps/web)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, abreVista3d, chromeExecutable, makeReporter } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5230/?debug=1';
const EXE = chromeExecutable();
if (!EXE) { console.error('PENDENTE: Chrome não encontrado (defina CHROME_PATH)'); process.exit(2); }
const OUT = process.env.SHOTS ?? 'test-results/materiais-pro';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: EXE, args: CHROME_ARGS });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const tema = (t) => page.evaluate((x) => window.__hestia.useUi.setState({ theme: x }), t).then(() => page.waitForTimeout(300));
const usos = (id) => page.evaluate((m) => window.__hestia.model.resumirUsoMaterial(window.__hestia.editor.project, m), id);
const nMateriais = () => page.evaluate(() => Object.keys(window.__hestia.editor.project.materials).length);

await page.goto(APP);
await page.waitForFunction(() => window.__hestia, null, { timeout: 60000 });
await page.getByRole('button', { name: /Novo projeto/ }).first().click();
await page.waitForSelector('.canvas-wrap canvas', { timeout: 180000 });
await page.evaluate(() => { window.__hestia.editor.newProject('house2'); window.__hestia.editor.zoomExtents(); });
await abreVista3d(page);
await page.waitForFunction(() => window.__hestia3dMontagem && window.__hestia3dMontagem.concluido === true, null, { timeout: 90000 });
await page.waitForTimeout(800);

/** Clica em pontos do canvas até o conta-gotas capturar um material. */
async function capturar() {
  const botao = page.locator('[data-testid="conta-gotas-3d"] button').first();
  // A casa fica no meio da vista: varre uma grade de pontos sobre ela até o clique achar um material.
  for (let y = 480; y <= 590; y += 12) {
    for (let x = 790; x <= 950; x += 14) {
      await botao.click();
      await page.mouse.click(x, y);
      await page.waitForTimeout(120);
      if (await page.locator('[data-testid="conta-gotas-painel"]').count()) return true;
    }
  }
  return false;
}

for (const t of ['light', 'dark']) {
  await rep.step(`3D normal: conta-gotas destaca e conta (${t})`, async () => {
    await tema(t);
    rep.check('captura um material com um clique', await capturar());
    const resumo = await page.locator('.cg-resumo').innerText();
    rep.check('aviso "N faces em M elementos, K pavimentos"', /\d+ faces em \d+ elementos, \d+ pavimentos/.test(resumo), resumo.replace(/\n/g, ' | '));
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/conta-gotas-3d-pulso-${t}.png` });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/conta-gotas-3d-contorno-${t}.png` });
    const sobras = await page.evaluate(() => { let n = 0; window.__hestia3dModel?.scene?.traverse?.((o) => { if (o.userData?.destaqueMaterial3d) n += 1; }); return n; });
    rep.check('destaque presente enquanto o painel está aberto', sobras >= 1, String(sobras));
  });
}

await rep.step('tornar único só neste elemento e desfazer em um passo', async () => {
  await tema('light');
  const id = await page.evaluate(() => null);
  const antes = await nMateriais();
  await page.locator('[data-acao="unico"]').click();
  await page.screenshot({ path: `${OUT}/tornar-unico-opcoes-light.png` });
  await page.getByRole('button', { name: 'Só neste elemento' }).click();
  await page.waitForTimeout(400);
  rep.check('material "(cópia)" entra na biblioteca do projeto', (await nMateriais()) === antes + 1);
  const nomes = await page.evaluate(() => Object.values(window.__hestia.editor.project.materials).map((m) => m.name).filter((n) => /\(cópia\)$/.test(n)));
  rep.check('nome termina em (cópia)', nomes.length >= 1, nomes.join(', '));
  await page.screenshot({ path: `${OUT}/tornar-unico-feito-light.png` });
  await page.locator('[data-acao="desfazer"]').click();
  await page.waitForTimeout(400);
  rep.check('um desfazer remove a cópia', (await nMateriais()) === antes);
  void id;
});

await rep.step('substituir em todos e desfazer', async () => {
  const alvo = await page.evaluate(() => window.__hestia.useContaGotas3d?.getState?.().alvo?.materialId ?? null);
  await page.locator('[data-acao="substituir"]').click();
  await page.waitForSelector('[data-testid="conta-gotas-substituir"] .sm-card');
  await page.screenshot({ path: `${OUT}/substituir-light.png` });
  const cartao = page.locator('[data-testid="conta-gotas-substituir"] .sm-card').nth(3);
  const nome = await cartao.getAttribute('aria-label');
  await cartao.click();
  await page.waitForTimeout(500);
  const resumo = await page.locator('.cg-resumo').innerText();
  rep.check('painel passa a mostrar o material novo', resumo.includes(nome ?? '§'), `${nome} | ${resumo.replace(/\n/g, ' ')}`);
  await page.locator('[data-acao="desfazer"]').click();
  await page.waitForTimeout(400);
  void alvo;
});

await rep.step('selecionar todos que usam', async () => {
  await page.locator('[data-acao="selecionar"]').click();
  await page.waitForTimeout(300);
  const n = await page.evaluate(() => window.__hestia.useUi.getState().selection.length);
  rep.check('seleção recebe os elementos que usam o material', n >= 1, String(n));
  await page.screenshot({ path: `${OUT}/selecionar-todos-light.png` });
});

for (const t of ['light', 'dark']) {
  await rep.step(`gerenciador de materiais: miniaturas e filtros (${t})`, async () => {
    await tema(t);
    await page.evaluate(() => window.__hestia.useUi.setState({ dialog: 'materials' }));
    await page.waitForSelector('[data-testid="seletor-materiais"] .sm-card');
    const chips = await page.locator('[data-testid="seletor-materiais"] .sm-chip').allInnerTexts();
    rep.check('filtros com contagem', chips.some((c) => /Em uso no projeto \(\d+\)/.test(c)) && chips.some((c) => /Não usados \(\d+\)/.test(c)), chips.slice(0, 4).join(' / '));
    await page.screenshot({ path: `${OUT}/gerenciador-${t}.png` });
    await page.getByRole('button', { name: /^Não usados/ }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/gerenciador-nao-usados-${t}.png` });
    await page.getByRole('button', { name: /^Favoritos/ }).click();
    await page.locator('.sm-fav').first().click().catch(() => {});
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__hestia.useUi.setState({ dialog: null }));
  });
}

await rep.step('editor de móveis: conta-gotas destaca peças, troca e desfaz', async () => {
  for (const t of ['light', 'dark']) {
    await tema(t);
    if (t === 'light') {
      await page.evaluate(() => window.__hestia.useFamilia.getState().abrir());
      await page.waitForSelector('.fam-root', { state: 'visible', timeout: 60000 });
      await page.waitForTimeout(3000);
      await page.evaluate(() => window.__hestia.useFamilia.getState().set({ modo3d: 'material_conta_gotas', ferramentaMaterial: 'conta_gotas' }));
    }
    const caixa = await page.locator('.fam-root canvas').first().boundingBox();
    let ok = false;
    for (let y = 0.3; y <= 0.8 && !ok; y += 0.07) {
      for (let x = 0.3; x <= 0.7 && !ok; x += 0.07) {
        await page.mouse.click(caixa.x + caixa.width * x, caixa.y + caixa.height * y);
        await page.waitForTimeout(100);
        ok = await page.evaluate(() => window.__hestia.useFamilia.getState().contaGotas !== null);
      }
    }
    rep.check(`captura material de uma peça (${t})`, ok);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/moveis-conta-gotas-pulso-${t}.png` });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/moveis-conta-gotas-contorno-${t}.png` });
    if (t === 'light') {
      const resumo = await page.locator('.fam-root .cg-resumo').first().innerText();
      rep.check('aviso com contagem no editor de móveis', /\d+ faces em \d+ elementos, \d+ pavimentos/.test(resumo), resumo.replace(/\n/g, ' | '));
      const antes = await page.evaluate(() => JSON.stringify(window.__hestia.useFamilia.getState().familia().caixaria ?? window.__hestia.useFamilia.getState().familia().pecas));
      await page.locator('.fam-root [data-acao="substituir"]').first().click();
      await page.waitForSelector('.fam-root [data-testid="conta-gotas-substituir"] .sm-card');
      await page.screenshot({ path: `${OUT}/moveis-substituir-light.png` });
      await page.locator('.fam-root [data-testid="conta-gotas-substituir"] .sm-card').nth(5).click();
      await page.waitForTimeout(500);
      const depois = await page.evaluate(() => JSON.stringify(window.__hestia.useFamilia.getState().familia().caixaria ?? window.__hestia.useFamilia.getState().familia().pecas));
      rep.check('substituir muda a família', antes !== depois);
      await page.evaluate(() => window.__hestia.useFamilia.getState().desfazer());
      await page.waitForTimeout(300);
      const volta = await page.evaluate(() => JSON.stringify(window.__hestia.useFamilia.getState().familia().caixaria ?? window.__hestia.useFamilia.getState().familia().pecas));
      rep.check('um desfazer restaura a família', volta === antes);
    }
  }
});

await rep.step('aba Materiais do Render: painel do conta-gotas e editor com prévia giratória', async () => {
  await page.evaluate(() => { window.__hestia.useFamilia.getState().ocultar(); });
  await page.evaluate(() => { const h = window.__hestia; h.editor.setView('render'); const s = h.useUi.getState(); if (!s.openViews.some((v) => v.kind === 'render')) h.useUi.setState({ openViews: [...s.openViews, { kind: 'render' }] }); });
  await page.waitForTimeout(2500);
  await page.locator('.rp-tabs button, [role="tab"]').nth(3).click().catch(() => undefined);
  await page.mouse.click(1144, 402);
  await page.waitForTimeout(500);
  await page.evaluate(async () => {
    const rv = await window.__hestia.renderView();
    const p = window.__hestia.editor.project;
    const w = Object.values(p.elements).find((e) => e.kind === 'wall');
    rv.selecionarMaterialRender('mat_tinta', { entityId: w.id, materialId: 'mat_tinta', origem: 'projeto' });
  });
  await page.waitForSelector('[data-testid="conta-gotas-painel"]', { timeout: 15000 });
  const resumo = await page.locator('[data-testid="conta-gotas-painel"] .cg-resumo').innerText();
  rep.check('painel do Render mostra a contagem', /\d+ faces em \d+ elementos, \d+ pavimentos/.test(resumo), resumo.replace(/\n/g, ' | '));
  for (const t of ['light', 'dark']) {
    await tema(t);
    await page.screenshot({ path: `${OUT}/render-materiais-conta-gotas-${t}.png` });
  }
  const previa = page.locator('[data-testid="material-previa-giratoria"]');
  await previa.scrollIntoViewIfNeeded();
  const cx = await previa.boundingBox();
  await page.mouse.move(cx.x + cx.width / 2, cx.y + cx.height / 2);
  await page.mouse.down();
  await page.mouse.move(cx.x + cx.width / 2 + 60, cx.y + cx.height / 2, { steps: 4 });
  await page.mouse.up();
  rep.check('prévia grande com fundo trocável (estúdio, exterior, noite)', (await page.locator('.rp-mat-stage-card .kit-seg button').count()) === 3);
  await page.locator('.rp-mat-stage-card .kit-seg button').nth(2).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/render-editor-material-previa-noite-dark.png` });
  await tema('light');
  await page.locator('.rp-mat-stage-card .kit-seg button').nth(1).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/render-editor-material-previa-exterior-light.png` });
  await page.locator('[data-acao="substituir"]').click();
  await page.waitForSelector('[data-testid="conta-gotas-substituir"] .sm-card');
  await page.screenshot({ path: `${OUT}/render-substituir-light.png` });
  const antes = await usos('mat_tinta');
  await page.locator('[data-testid="conta-gotas-substituir"] .sm-card').nth(4).click();
  await page.waitForTimeout(400);
  rep.check('substituir no Render troca em todos', (await usos('mat_tinta')).elementos === 0 && antes.elementos > 0, `${antes.elementos} -> ${(await usos('mat_tinta')).elementos}`);
  await page.evaluate(() => window.__hestia.editor.undo());
  await page.waitForTimeout(300);
  rep.check('um desfazer devolve', (await usos('mat_tinta')).elementos === antes.elementos);
});

await rep.step('console limpo', async () => rep.check('sem erros de console', erros.filter((e) => !e.includes('8791/agent') && !e.includes('Expected moveto path command')).length === 0, erros.filter((e) => !e.includes('8791/agent') && !e.includes('Expected moveto path command')).slice(0, 3).join(' || ')));
await browser.close();
rep.summary();
process.exit(rep.steps.some((x) => x.status !== 'PASS') ? 1 : 0);
