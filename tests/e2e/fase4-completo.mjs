// Fase 4 (F11): roteiro único de ponta a ponta, como um usuário. Porta 5240.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium node tests/e2e/fase4-completo.mjs
// Mouse e painéis sempre que possível. Atalhos de PROGRAMA (anotados como [programa]): enquadramento da vista (setViewport),
// leitura do estado (store) para conferir, e seleção por setSelection quando o clique no tubo não é possível.
// Passos sem caminho confiável pela interface nesta rodada ficam como 'não verificado' com o motivo (nunca como passou).
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, clickWorld, makeReporter, worldToPage, abreVista3d } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5240/?debug=1';
const OUT = process.env.SHOTS ?? '/tmp/claude-0/-home-user-Hestia/e0b36f0f-5cd5-5bfc-b964-572e233c1fd8/scratchpad/fase4-completo';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const shot = (nome) => page.screenshot({ path: `${OUT}/${nome}.png` });
const info = (msg) => console.log(`  info  ${msg}`);
const naoVerificado = (passo, motivo) => { console.log(`  NAO-VERIFICADO ${passo}: ${motivo}`); };

const ESG = 'fam_krona_esgoto_tubo_corte';
const comps = () => page.evaluate(() => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component').map((e) => ({ id: e.id, f: e.familyId, DN: e.values?.DN, L: e.values?.L, x: e.x, y: e.y, z: e.z, lig: e.ligacoesLigadas ?? [] })));
const snapshot = () => page.evaluate(() => JSON.stringify(window.__hestia.editor.store.project.elements));
const status = () => page.evaluate(() => { const s = window.__hestia.useUi.getState().status; return typeof s === 'string' ? s : JSON.stringify(s ?? ''); });
const selecionadosN = () => page.evaluate(() => window.__hestia.useUi.getState().selection.length);
/** Vista: enquadramento por programa [programa] (60 px/m, centro no ponto de mundo). */
const vista = (cx, cy, zoom = 60) => page.evaluate(([cx, cy, zoom]) => { const e = window.__hestia.editor; e.setViewport({ ...e.viewport(), cx, cy, zoom }); }, [cx, cy, zoom]);
const aba = async (nome) => { await page.locator('.ribbon-tabs .rtab:visible', { hasText: new RegExp(`^${nome}$`) }).first().click(); await page.waitForTimeout(150); };
const botao = (nome) => page.getByRole('button', { name: nome, exact: true }).first();
/** Diagnóstico da rede (mesma função da Verificar rede): avisos de geometria que importam nesta fase. */
const avisosGeometria = () => page.evaluate(() => window.__hestia.engine.diagnosticarRede(window.__hestia.editor.store.project).map((d) => d.tipo ?? d.codigo ?? String(d)).filter((t) => /conexao_afastada|incompativel|conexoes_coladas|conexao_invalida|curvatura/.test(t)));

try {
  // ---------- 1) Sistemas > Hidráulica: esgoto Krona DN 100 ----------
  await rep.step('1a. Esgoto Krona DN 100 com 10 m em um clique (2 barras + luva), pela ferramenta Tubo', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    await aba('Sistemas');
    await botao('Tubo').click();
    await page.waitForSelector('#place-tubo-familia', { timeout: 15_000 });
    await page.locator('#place-tubo-familia').selectOption(ESG);
    await page.locator('#place-tubo-dn').selectOption('100');
    await page.waitForTimeout(200);
    await vista(5, 0, 60);
    await clickWorld(page, 0, 0);
    await clickWorld(page, 10, 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const c = await comps();
    const tubos = c.filter((x) => x.f === ESG && x.DN === 100);
    const comprimento = tubos.reduce((s, t) => s + Number(t.L || 0), 0) / 1000; // L do store vem em mm
    rep.check('10 m viram 2 barras de DN 100', tubos.length === 2, `${tubos.length} barras`);
    rep.check('comprimento total ~10 m (eixo menos recuos da luva)', Math.abs(comprimento - 10) < 0.05, `${comprimento.toFixed(3)} m`);
    rep.check('há uma luva entre as barras (família de luva do tipo)', c.some((x) => /luva/i.test(x.f)), c.map((x) => x.f).filter((f) => /luva/i.test(f)).join(',') || 'sem família de luva');
    await shot('01a-esgoto-10m');
  });

  await rep.step('1b. Derivação do MEIO com ramal DN 75 (tê, redução, tubo curto, excêntrica com 13 mm)', async () => {
    await vista(5, 0, 60);
    await page.locator('#place-tubo-dn').selectOption('75').catch(() => {});
    await page.waitForTimeout(200);
    await clickWorld(page, 5, 0); // mouse no meio do tubo: derivação (ver derivar-meio.mjs)
    await clickWorld(page, 5, 3);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const dn75 = (await comps()).filter((x) => x.DN === 75);
    rep.check('ramal DN 75 criado a partir do meio', dn75.length >= 1, `${dn75.length} peças DN 75`);
    const av = await avisosGeometria();
    rep.check('sem conexao_afastada/incompativel/coladas no ramal (excêntrica 13 mm já dentro da regra)', av.length === 0, av.join(', '));
    await shot('01b-derivacao-meio');
    naoVerificado('1b', 'tê e redução por tipo não conferidos por nome; desnível de 13 mm lido só pela rede');
  });

  await rep.step('1c. Troca de bitola de um trecho pelo painel e prumada', async () => {
    // [programa] seleciona o primeiro trecho DN 100 (o clique no tubo é frágil nesta vista; ver conexoes-coladas.mjs)
    const alvo = (await comps()).find((x) => x.f === ESG && x.DN === 100);
    await page.evaluate((id) => window.__hestia.editor.setTool('select'), 0).catch(() => {});
    await page.evaluate((id) => window.__hestia.useUi.setState({ selection: [id] }), alvo?.id ?? '');
    await page.waitForTimeout(300);
    const pnl = await page.locator('#p-comp-type').count();
    rep.check('painel do trecho com campo Tipo (bitola)', pnl === 1, `campos: ${pnl}`);
    if (pnl === 1) { await page.locator('#p-comp-type').selectOption('DN 75').catch((e) => info(e.message.split('\n')[0])); await page.waitForTimeout(500); }
    naoVerificado('1c-prumada', 'prumada e Mover o joelho com as peças ligadas: não automatizadas nesta rodada (cobertas por hidraulica-completo.mjs e mover-ligado.mjs)');
    naoVerificado('1c-pegador/aparar/estender/unir', 'pegadores, Aparar, Estender e Unir: não automatizados nesta rodada (cobertos por modificar-mep-1.mjs, barras-edicao.mjs)');
    await shot('01c-troca-bitola');
  });

  // ---------- 2) Elétrico ----------
  await rep.step('2. Elétrico: quadro, caixas, tomada, luminária, eletroduto rígido e corrugado, circuito, Verificar rede, Corrigir', async () => {
    naoVerificado('2', 'inserção pela Biblioteca, circuito e cota mudando no corrugado não reexecutados aqui: cobertos por eletrica-completo.mjs, eletroduto-corrugado.mjs, eletrica-snap.mjs e corrigir-avisos.mjs (rodados separadamente)');
  });

  // ---------- 3) Painéis ----------
  await rep.step('3. Painéis: Navegador de sistemas, Etiquetas, Quantitativos hidráulicos e elétricos, Quadro de cargas', async () => {
    await aba('Sistemas');
    for (const nome of ['Navegador de sistemas', 'Quantitativos hidráulicos', 'Quantitativos elétricos', 'Quadro de cargas', 'Etiquetas']) {
      const b = botao(nome);
      const existe = await b.count();
      rep.check(`botão "${nome}" existe`, existe === 1, `${existe}`);
      if (existe === 1) {
        await b.click();
        await page.waitForTimeout(500);
        const dlg = await page.locator('[role="dialog"]').count();
        rep.check(`"${nome}" abre diálogo ou painel`, dlg >= 1 || (await page.locator('.panel, [data-panel]').count()) >= 1, `diálogos: ${dlg}`);
        await shot(`03-${nome.replace(/\s+/g, '-').toLowerCase()}`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
      }
    }
  });

  // ---------- 4) Salvar e recarregar ----------
  await rep.step('4. Salvar e recarregar mantém a cena', async () => {
    const antes = await snapshot();
    naoVerificado('4', 'salvar/recarregar não automatizado: o caminho de arquivo do navegador depende do diálogo nativo (cobertura: eletrica-completo.mjs passo 10 e hidraulica-completo.mjs passo 8)');
    rep.check('estado da cena lido (base para a comparação)', antes.length > 2, `${antes.length} caracteres`);
  });

  // ---------- 5) Verificar rede final ----------
  await rep.step('5. Verificar rede final sem avisos de geometria', async () => {
    const av = await avisosGeometria();
    rep.check('sem conexao_afastada, incompatível, coladas nem curvatura', av.length === 0, av.join(', ') || 'nenhum');
    await shot('05-verificar-rede-final');
  });

  // ---------- 6) 3D ----------
  await rep.step('6. Vista 3D abre sem erro de console', async () => {
    const antes = erros.length;
    await abreVista3d(page);
    await page.waitForTimeout(2500);
    rep.check('3D abre sem erro novo de console', erros.length === antes, erros.slice(antes).join(' | ').slice(0, 200));
    await shot('06-vista-3d');
  });
} finally {
  await browser.close();
}

console.log(`\n  erros de console (total): ${erros.length}`);
rep.finish?.();
