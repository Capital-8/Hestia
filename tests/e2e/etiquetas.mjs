// Etiquetas MEP na planta (ficha F8), em Chrome real: esgoto Krona com declividade e curva, quadro e circuito C1 (tomada + luminária).
// Cena montada por comando do programa; o painel Etiquetas (Sistemas) liga e desliga cada categoria; o texto confere na planta (DOM)
// e numa captura (olhar com Read). Depois desliga tudo, e confere a configuração no JSON do projeto (ida e volta).
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5235/?debug=1' node tests/e2e/etiquetas.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5235/?debug=1';
const OUT = process.env.SHOTS ?? 'test-results/etiquetas';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const QUADRO = 'fam_quadro_distribuicao_eletrico';
const TUBO = 'fam_krona_esgoto_tubo_corte';
const CURVA = 'fam_krona_esgoto_curva45_longa';
/** Texto visível da planta (rótulos em DOM). */
const textoPlanta = () => page.evaluate(() => document.querySelector('.canvas-wrap')?.parentElement?.innerText ?? document.body.innerText);
const config = () => page.evaluate(() => window.__hestia.editor.store.project.settings.etiquetasMep ?? null);
/** Disciplina da vista pelo seletor de Propriedades (os elementos MEP só aparecem na disciplina certa). */
const disciplina = async (valor) => {
  await page.locator('select:has(option[value="hidrossanitario"])').first().selectOption(valor);
  await page.waitForTimeout(400);
};
const marcar = (chave, ligar) => page.evaluate(({ chave, ligar }) => {
  const el = document.querySelector(`#etq-${chave}`);
  if (el && el.checked !== ligar) el.click();
  return el?.checked ?? null;
}, { chave, ligar });

try {
  await rep.step('1. cena: esgoto Krona em L com declividade, quadro e circuito C1', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    const n = await page.evaluate(({ QUADRO, TUBO, CURVA }) => {
      const { model, editor, useUi } = window.__hestia;
      const nivel = useUi.getState().levelId;
      for (const id of [QUADRO, TUBO, CURVA, 'fam_tomada', 'fam_luminaria_teto']) editor.store.exec({ type: 'upsertFamily', family: structuredClone(model.familiaDaBiblioteca(id)) });
      const mk = (id, fam, tipo, x, y, extra = {}) => ({ id, kind: 'component', familyId: fam, typeId: tipo, levelId: nivel, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra });
      const tp = (f) => model.familiaDaBiblioteca(f).tipos[0].id;
      // Tubo horizontal de 2 m com 2% de declividade (inclinação 3D), DN 100, z 0,40 m; curva 45 no fim.
      const inc = Math.PI / 2 - Math.atan(0.02);
      editor.store.exec({ type: 'addComponent', component: mk('tub1', TUBO, tp(TUBO), 1, 1, { inclinacao: [inc, 0], z: 0.4, values: { L: 2000, DN: 100 } }) });
      editor.store.exec({ type: 'addComponent', component: mk('cur1', CURVA, tp(CURVA), 3.2, 1, { inclinacao: [Math.PI / 2, 0], values: { DN: 100 } }) });
      editor.store.exec({ type: 'addComponent', component: mk('qd1', QUADRO, 'dn25', 1, 4) });
      editor.store.exec({ type: 'addComponent', component: mk('tom1', 'fam_tomada', tp('fam_tomada'), 4, 4) });
      editor.store.exec({ type: 'addComponent', component: mk('lum1', 'fam_luminaria_teto', tp('fam_luminaria_teto'), 4, 6) });
      editor.store.exec({ type: 'addCircuitoEletrico', circuito: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, quadroId: 'qd1', cor: '#d9480f', pontos: [{ componenteId: 'tom1', potenciaVA: 100 }, { componenteId: 'lum1', potenciaVA: 60 }] } });
      editor.setViewport({ ...editor.viewport(), cx: 2.5, cy: 3, zoom: 60 });
      return Object.keys(editor.store.project.elements).length;
    }, { QUADRO, TUBO, CURVA });
    rep.check('elementos na cena', n >= 5, String(n));
    await page.waitForTimeout(400);
  });

  await rep.step('2. padrão: nenhuma etiqueta na planta (tudo desligado)', async () => {
    const txt = await textoPlanta();
    rep.check('sem "DN 100" nem "C1" na planta', !/DN 100|\bC1\b|QD 1/.test(txt), txt.slice(0, 120).replace(/\n/g, ' | '));
    await page.screenshot({ path: `${OUT}/01-padrao.png` });
  });

  await rep.step('2b. disciplina Arquitetura esconde os MEP: etiquetas ligadas não aparecem', async () => {
    await marcar('tuboDn', true);
    await marcar('circuito', true);
    await page.waitForTimeout(400);
    const txt = await textoPlanta();
    rep.check('com MEP oculto (Arquitetura), nenhuma etiqueta', !/DN 100|\bC1\b|QD 1/.test(txt), txt.slice(0, 120).replace(/\n/g, ' | '));
    await marcar('tuboDn', false);
    await marcar('circuito', false);
  });

  await rep.step('3. Sistemas > Hidráulica abre o painel Etiquetas', async () => {
    await page.locator('.ribbon-tabs .rtab:visible', { hasText: /^Sistemas$/ }).first().click();
    await page.getByRole('button', { name: /^Etiquetas/ }).first().click();
    await page.waitForSelector('#etq-tuboDn', { timeout: 10_000 });
    rep.check('painel com as sete categorias', (await page.locator('.etq-mep-janela input[type=checkbox]').count()) === 7);
  });

  await rep.step('4. liga DN e cota do tubo: aparecem na planta (disciplina Hidrossanitário)', async () => {
    await disciplina('hidrossanitario');
    await marcar('tuboDn', true);
    await marcar('tuboCota', true);
    await page.waitForTimeout(400);
    const txt = await textoPlanta();
    rep.check('"DN 100" na planta', /DN 100/.test(txt), txt.slice(0, 160).replace(/\n/g, ' | '));
    rep.check('cota "z 0,4" na planta', /z 0,4/.test(txt));
    await page.screenshot({ path: `${OUT}/02-dn-cota.png` });
  });

  await rep.step('5. liga declividade e conexão; desliga DN', async () => {
    await marcar('tuboDeclividade', true);
    await marcar('conexao', true);
    await marcar('tuboDn', false);
    await page.waitForTimeout(400);
    const txt = await textoPlanta();
    rep.check('declividade "2,0%" na planta', /2,0%/.test(txt), txt.slice(0, 160).replace(/\n/g, ' | '));
    rep.check('DN sumiu e a cota continua (categorias independentes)', !/DN 100/.test(txt) && /z 0,4/.test(txt), txt.slice(0, 160).replace(/\n/g, ' | '));
    await page.screenshot({ path: `${OUT}/03-decl-conexao.png` });
  });

  await rep.step('6. liga circuito e quadro: C1 nos pontos e "QD 1 · 1 circuito" (disciplina Elétrico)', async () => {
    await disciplina('eletrico');
    await marcar('circuito', true);
    await marcar('quadro', true);
    await page.waitForTimeout(400);
    const txt = await textoPlanta();
    rep.check('"C1" na planta', /\bC1\b/.test(txt));
    rep.check('"QD 1 · 1 circuito" na planta', /QD 1 · 1 circuito/.test(txt), txt.slice(0, 200).replace(/\n/g, ' | '));
    await page.screenshot({ path: `${OUT}/04-circuito-quadro.png` });
  });

  await rep.step('7. desliga tudo: a planta volta sem etiquetas', async () => {
    for (const c of ['tuboDn', 'tuboCota', 'tuboDeclividade', 'tuboSistema', 'conexao', 'circuito', 'quadro']) await marcar(c, false);
    await page.waitForTimeout(400);
    const txt = await textoPlanta();
    rep.check('nenhuma etiqueta de volta', !/DN 100|\bC1\b|QD 1|2,0%/.test(txt));
    const cfg = await config();
    rep.check('configuração gravada toda desligada', cfg && Object.values(cfg).every((v) => v === false), JSON.stringify(cfg));
  });

  await rep.step('8. JSON ida e volta com a configuração', async () => {
    await marcar('circuito', true);
    await marcar('quadro', true);
    const ok = await page.evaluate(() => {
      const { model, editor } = window.__hestia;
      const txt = model.serializeProject(editor.store.project);
      const volta = model.migrateProject(JSON.parse(txt));
      return JSON.stringify(volta.settings.etiquetasMep ?? null) === JSON.stringify(editor.store.project.settings.etiquetasMep ?? null);
    });
    rep.check('settings.etiquetasMep sobrevive ao JSON', ok);
  });

  await rep.step('9. sem erro de console', async () => {
    rep.check('sem erro de console', erros.length === 0, erros.slice(0, 3).join(' | ').slice(0, 200));
  });
} finally {
  await browser.close();
}
rep.summary();
process.exit(rep.steps.some((s) => s.status === 'FAIL') ? 1 : 0);
