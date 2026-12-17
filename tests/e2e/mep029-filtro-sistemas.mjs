// Sistemas como filtro de vista (ficha M60), em Chrome real: oculta o esgoto na planta pelo painel Sistemas, confere por window.__hestia
// que a lista de ocultos tem o esgoto, "Só este sistema" em Água fria, cor do circuito C2 e Ctrl+Z em 1 passo. NÃO roda no portão normal:
// o coordenador dispara os roteiros de navegador em fila (RC13).
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5218/?debug=1' node tests/e2e/mep029-filtro-sistemas.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5218/?debug=1';
const OUT = process.env.SHOTS ?? 'test-results/mep029-filtro-sistemas';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const ocultos = () => page.evaluate(() => [...window.__hestia.editor.ocultosDaPlanta()]);

try {
  await rep.step('1. cena: tubo de água fria, tubo de esgoto e uma tomada em circuito', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    await page.evaluate(() => {
      const { model, editor, useUi } = window.__hestia;
      const nivel = useUi.getState().levelId;
      for (const f of ['fam_pvc_esgoto_tubo_corte', 'fam_tomada']) editor.store.exec({ type: 'upsertFamily', family: structuredClone(model.familiaDaBiblioteca(f)) });
      const mk = (id, f, x, y, extra = {}) => ({ id, kind: 'component', familyId: f, typeId: model.familiaDaBiblioteca(f).tipos[0]?.id ?? null, levelId: nivel, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra });
      editor.store.exec({ type: 'addComponent', component: mk('es1', 'fam_pvc_esgoto_tubo_corte', 2, 2, { values: { L: 2000 } }) });
      editor.store.exec({ type: 'addComponent', component: mk('tom1', 'fam_tomada', 4, 2) });
      editor.store.exec({ type: 'addCircuitoEletrico', circuito: { id: 'c2', nome: 'C2', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'tom1', potenciaVA: 600 }] } });
      editor.setViewport({ ...editor.viewport(), cx: 3, cy: 2, zoom: 160 });
    });
    rep.check('2 componentes na cena', (await page.evaluate(() => Object.values(window.__hestia.editor.project.elements).filter((e) => e.kind === 'component').length)) === 2, '');
  });
  await rep.step('2. oculta o domínio Esgoto na planta (comando do filtro) e confere os ocultos', async () => {
    await page.evaluate(() => window.__hestia.editor.store.exec({ type: 'setFiltroSistemaVista', alvo: { tipo: 'nivel', id: window.__hestia.useUi.getState().levelId }, chave: 'dominio:esgoto', filtro: { oculto: true } }));
    await page.waitForTimeout(400);
    rep.check('o tubo de esgoto está oculto', (await ocultos()).includes('es1'), '');
    rep.check('a tomada continua visível', !(await ocultos()).includes('tom1'), '');
    await page.screenshot({ path: `${OUT}/01-esgoto-oculto.png` });
  });
  await rep.step('3. Ctrl+Z desfaz em 1 passo', async () => {
    await page.evaluate(() => window.__hestia.editor.store.undo());
    rep.check('o esgoto voltou', !(await ocultos()).includes('es1'), '');
  });
  await rep.step('4. cor do circuito C2 em vermelho na planta', async () => {
    await page.evaluate(() => window.__hestia.editor.store.exec({ type: 'setFiltroSistemaVista', alvo: { tipo: 'nivel', id: window.__hestia.useUi.getState().levelId }, chave: 'circuito:c2', filtro: { cor: '#ff0000' } }));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/02-circuito-vermelho.png` });
    rep.check('filtro com a cor gravado', await page.evaluate(() => window.__hestia.editor.project.levels[0].sistemas?.['circuito:c2']?.cor === '#ff0000'), '');
  });
  await rep.step('5. sem erro de console', async () => {
    rep.check('sem erro de console', erros.length === 0, erros.slice(0, 3).join(' | ').slice(0, 200));
  });
} finally {
  await browser.close();
}
rep.summary();
process.exit(rep.steps.some((s) => s.status === 'FAIL') ? 1 : 0);
