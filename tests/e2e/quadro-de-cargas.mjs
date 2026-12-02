// Quadro de cargas (ficha F9), em Chrome real: Sistemas > Elétrico > Quadro de cargas. Um quadro, 4 pontos e 3 circuitos (dois no
// quadro e um sem quadro) entram por comando do programa. O diálogo lista as linhas por circuito, confere totais, posições livres e
// o 'Sem quadro', baixa o CSV e confere cabeçalho e linhas; e nada de corrente, seção, disjuntor, queda ou demanda aparece.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5236/?debug=1' node tests/e2e/quadro-de-cargas.mjs
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5236/?debug=1';
const OUT = process.env.SHOTS ?? 'test-results/quadro-de-cargas';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const QUADRO = 'fam_quadro_distribuicao_eletrico';
const PROIBIDOS = /corrente|seção|secao|disjuntor|queda|demanda/i;
const diag = () => page.locator('[role="dialog"]');

try {
  await rep.step('1. abre o app e monta quadro, pontos e circuitos por comando do programa', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    const esperado = await page.evaluate(({ QUADRO }) => {
      const { model, editor, useUi } = window.__hestia;
      const nivel = useUi.getState().levelId;
      for (const id of [QUADRO, 'fam_tomada', 'fam_interruptor', 'fam_luminaria_teto']) editor.store.exec({ type: 'upsertFamily', family: structuredClone(model.familiaDaBiblioteca(id)) });
      const mk = (id, fam, tipo, x, y) => ({ id, kind: 'component', familyId: fam, typeId: tipo, levelId: nivel, x, y, z: 0, rotation: 0, mirrored: false, mark: id });
      const tp = (f) => model.familiaDaBiblioteca(f).tipos[0].id;
      editor.store.exec({ type: 'addComponent', component: mk('qd1', QUADRO, 'dn25', 1, 1) });
      editor.store.exec({ type: 'addComponent', component: mk('tom1', 'fam_tomada', tp('fam_tomada'), 3, 1) });
      editor.store.exec({ type: 'addComponent', component: mk('tom2', 'fam_tomada', tp('fam_tomada'), 3, 2) });
      editor.store.exec({ type: 'addComponent', component: mk('int1', 'fam_interruptor', tp('fam_interruptor'), 4, 1) });
      editor.store.exec({ type: 'addComponent', component: mk('lum1', 'fam_luminaria_teto', tp('fam_luminaria_teto'), 3, 3) });
      const circ = (id, nome, tipo, quadroId, cor, pontos) => ({ id, nome, tipo, tensao: 127, cor, pontos, ...(quadroId ? { quadroId } : {}) });
      editor.store.exec({ type: 'addCircuitoEletrico', circuito: circ('cir_1', 'C1', 'iluminacao', 'qd1', '#1c7ed6', [{ componenteId: 'lum1', potenciaVA: 60 }]) });
      editor.store.exec({ type: 'addCircuitoEletrico', circuito: circ('cir_2', 'C2', 'tomadas_uso_geral', 'qd1', '#d9480f', [{ componenteId: 'tom1', potenciaVA: 600 }, { componenteId: 'int1', potenciaVA: 100 }]) });
      editor.store.exec({ type: 'addCircuitoEletrico', circuito: circ('cir_3', 'C3', 'tomadas_uso_especifico', undefined, '#2f9e44', [{ componenteId: 'tom2', potenciaVA: 1500, fator: 0.5 }]) });
      editor.setViewport({ ...editor.viewport(), cx: 2.5, cy: 2, zoom: 220 });
      const fam = model.familiaDaBiblioteca(QUADRO);
      const posicoes = fam.parametros.find((x) => x.id === 'posicoes')?.padrao ?? null;
      return { circuitos: Object.keys(editor.store.project.circuitosEletricos ?? {}).length, posicoes };
    }, { QUADRO });
    rep.check('3 circuitos no projeto', esperado.circuitos === 3, esperado.circuitos);
    rep.check('o quadro tem o parâmetro de posições', typeof esperado.posicoes === 'number', esperado.posicoes);
    globalThis.POSICOES = esperado.posicoes;
    await page.waitForTimeout(400);
  });

  await rep.step('2. Sistemas > Elétrico tem o botão e ele abre o diálogo', async () => {
    await page.locator('.ribbon-tabs .rtab:visible', { hasText: /^Sistemas$/ }).first().click();
    await page.getByRole('button', { name: /Quadro de cargas/ }).first().click();
    await diag().waitFor({ state: 'visible', timeout: 15_000 });
    rep.check('título Quadro de cargas', (await diag().getByText('Quadro de cargas', { exact: true }).count()) > 0);
  });

  await rep.step('3. linhas, totais e posições livres do QD (quadro escolhido por padrão)', async () => {
    const tabela = diag().locator('table.circ-quant');
    const linhas = await tabela.locator('tbody tr').allTextContents();
    rep.check('duas linhas (C1 e C2) para o quadro', linhas.length === 2, linhas.length);
    rep.check('C1 é Iluminação com 1 luminária e 60 VA', /C1.*Iluminação.*60 VA/.test(linhas[0] ?? ''), linhas[0]);
    rep.check('C2 soma 700 VA (600 + 100)', /C2.*700 VA/.test(linhas[1] ?? ''), linhas[1]);
    const resumo = await diag().locator('dl.circ-resumo').innerText();
    rep.check('total do quadro é 760 VA', /Total \(VA\):\s*760 VA/.test(resumo), resumo.replace(/\n/g, ' | '));
    rep.check('circuitos = 2', /Circuitos:\s*2/.test(resumo), resumo.replace(/\n/g, ' | '));
    const livres = POSICOES - 2;
    rep.check(`posições livres = ${POSICOES} - 2 = ${livres}`, new RegExp(`Posições livres:\\s*${livres}\\b`).test(resumo), resumo.replace(/\n/g, ' | '));
    await page.screenshot({ path: `${OUT}/01-quadro-qd1.png` });
  });

  await rep.step('4. troca para Sem quadro e vê o circuito sem quadro', async () => {
    await diag().locator('select').selectOption({ label: 'Sem quadro' });
    const linhas = await diag().locator('table.circ-quant tbody tr').allTextContents();
    rep.check('uma linha (C3) em Sem quadro', linhas.length === 1 && /C3/.test(linhas[0]), linhas.join(' | '));
    rep.check('C3 traz "sem caminho" (sem eletroduto até quadro)', /sem caminho/.test(linhas[0] ?? ''), linhas[0]);
    const resumo = await diag().locator('dl.circ-resumo').innerText();
    rep.check('posições do Sem quadro = não se aplica', /Posições do quadro:\s*não se aplica/.test(resumo), resumo.replace(/\n/g, ' | '));
    await page.screenshot({ path: `${OUT}/02-sem-quadro.png` });
    await diag().locator('select').selectOption({ label: 'QD 1' }).catch(() => diag().locator('select').selectOption({ index: 0 }));
  });

  await rep.step('5. Baixar CSV: cabeçalho, linhas e rodapé', async () => {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), diag().getByRole('button', { name: 'Baixar CSV' }).click()]);
    const caminho = `${OUT}/quadro-de-cargas.csv`;
    await download.saveAs(caminho);
    const csv = readFileSync(caminho, 'utf8');
    const l = csv.split('\n');
    rep.check('cabeçalho de colunas', l[0] === 'Circuito;Descrição;Tensão (V);Tomadas;Interruptores;Luminárias;Outros pontos;Potência (VA);Comprimento (m);Cor;Alertas', l[0]);
    rep.check('linha da C1 (iluminação, 1 luminária, 60 VA)', l.some((x) => x.startsWith('C1;Iluminação;127;0;0;1;0;60;')), l.find((x) => x.startsWith('C1')));
    rep.check('total de VA no rodapé (760 VA)', l.includes('Total (VA);760 VA'), l.slice(-5).join(' | '));
    rep.check(`posições livres no rodapé (${POSICOES - 2})`, l.includes(`Posições livres;${POSICOES - 2}`), l.slice(-5).join(' | '));
    rep.check('CSV sem corrente, seção, disjuntor, queda ou demanda', !PROIBIDOS.test(csv), csv.match(PROIBIDOS)?.[0] ?? '');
  });

  await rep.step('6. sem erro de console', async () => {
    rep.check('sem erro de console', erros.length === 0, erros.slice(0, 3).join(' | ').slice(0, 200));
  });
} finally {
  await browser.close();
}
rep.summary();
process.exit(rep.steps.some((s) => s.status === 'FAIL') ? 1 : 0);
