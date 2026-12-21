// Auxiliares da conferência no navegador do modelo "Casa vitrine com estrutura" (Playwright + Chrome local).
import { chromium } from '../../node_modules/playwright-core/index.mjs';
import { CHROME_ARGS } from '../../tests/e2e/helpers.mjs';
export const PORTA = process.env.PORTA ?? '5484';
export const APP = `http://127.0.0.1:${PORTA}/?debug=1`;
export const SAIDA = process.env.SAIDA ?? `${process.env.HOME}/hestia-tools/estrutura-030/vitrine`;
export async function abrir(w = 1600, h = 900) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: CHROME_ARGS });
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') page.errs.push(`console: ${m.text()}`); });
  await page.goto(APP, { timeout: 240000, waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__hestia, null, { timeout: 180000 });
  return { browser, page };
}
/** Abre pelo diálogo "Novo projeto" o modelo escolhido; devolve o tempo (ms) até o projeto estar carregado. */
export async function abrirModelo(page, nome = /Casa vitrine com estrutura/) {
  await page.getByRole('button', { name: /Novo projeto/ }).first().click();
  await page.waitForSelector('.canvas-wrap canvas', { timeout: 60000 });
  await page.evaluate(() => window.__hestia.useUi.setState({ dialog: 'start' }));
  await page.waitForTimeout(600);
  const t0 = Date.now();
  await page.getByRole('button', { name: nome }).first().click();
  await page.waitForFunction(() => Object.keys(window.__hestia.editor.store.project.elements).length > 100, null, { timeout: 180000 });
  await page.waitForSelector('.canvas-wrap canvas', { timeout: 180000 });
  return Date.now() - t0;
}
export const ir = (page, view) => page.evaluate(async (v) => { const m = await import('/src/editor/viewTabActions.ts'); m.activateView(v); }, view);
export const folha = (page, id) => ir(page, { kind: 'sheet', sheetId: id });
export const estavel = async (page, ms = 1200) => { await page.waitForTimeout(ms); };
export const projeto = (page, f, arg) => page.evaluate(([src, arg]) => { const p = window.__hestia.editor.store.project; return (0, eval)(`(${src})`)(p, arg, window.__hestia); }, [f.toString(), arg]);
