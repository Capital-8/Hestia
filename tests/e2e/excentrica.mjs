// Redução EXCÊNTRICA com alinhamento escolhido (fase 4, ficha B6b), em Chrome real. Esgoto Krona: traça DN 100, troca um trecho para DN 75 pelo
// painel de propriedades e confere a redução excêntrica, o tubo curto (F1) e o eixo do trecho menor deslocado Dx = 13,07 mm (catálogo) pelo
// 'fundo' (padrão), com a 'Verificar rede' sem afastada; troca o alinhamento para 'topo' no painel do Tubo e repete; derivação com ramal
// DN 75 do meio de um DN 100 sem bloqueio; soldável DN 25 -> 32 (luva de redução concêntrica, tubo maior alongado na bolsa). Traçado só pelo
// mouse e pelos campos do painel; atalhos de programa, anotados onde aparecem: enquadramento da vista (setViewport) e leitura do estado do projeto e
// das portas (store e motor) só para conferir e mirar.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5230/?debug=1' node tests/e2e/excentrica.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, clickWorld, makeReporter } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5230/?debug=1';
const OUT = process.env.SHOTS ?? '/tmp/claude-0/-home-user-Hestia/e0b36f0f-5cd5-5bfc-b964-572e233c1fd8/scratchpad/excentrica';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await context.newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const shot = (nome) => page.screenshot({ path: `${OUT}/${nome}.png` });
const info = (msg) => console.log(`  info  ${msg}`);

const ESG = 'fam_krona_esgoto_tubo_corte';
const SOL = 'fam_krona_soldavel_tubo_corte';
const RED = 'fam_krona_esgoto_reducao_excentrica';
const LUVA_RED = 'fam_krona_soldavel_luva_reducao';
const TE = 'fam_krona_esgoto_te';
const JOE = 'fam_krona_esgoto_joelho90';
const DX = 13.07; // mm, (De - Db) / 2 do catálogo para 100 x 75 (CONFERIR no catálogo)
const comps = () => page.evaluate(() => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component').map((e) => ({ id: e.id, f: e.familyId, DN: e.values?.DN, L: e.values?.L, x: e.x, y: e.y, z: e.z, lig: Object.values(e.ligacoes ?? {}).map((l) => l.componenteId) })));
const extremos = (id) => page.evaluate((id) => {
  const { engine, editor } = window.__hestia;
  const p = editor.store.project;
  const c = p.elements[id];
  const l = [...engine.resolverComponente(p, c).ligacoes].sort((a, b) => a.posicao[2] - b.posicao[2]);
  const a = engine.ligacaoNoMundo(l[0], c).posicaoMundo;
  const b = engine.ligacaoNoMundo(l[l.length - 1], c).posicaoMundo;
  return { a: [...a], b: [...b] };
}, id);
const problemas = () => page.evaluate(() => window.__hestia.engine.diagnosticarRede(window.__hestia.editor.store.project).filter((d) => ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo)).map((d) => `${d.codigo}${d.valor !== undefined ? ` (${Number(d.valor).toFixed(1)} mm)` : ''}`));
const status = () => page.evaluate(() => { const s = window.__hestia.useUi.getState().status; return typeof s === 'string' ? s : JSON.stringify(s ?? ''); });
const vista = (cx, cy, zoom) => page.evaluate(([cx, cy, zoom]) => { const e = window.__hestia.editor; e.setViewport({ ...e.viewport(), cx, cy, zoom }); }, [cx, cy, zoom]);
const aba = async (nome) => { await page.locator('.ribbon-tabs .rtab:visible', { hasText: new RegExp(`^${nome}$`) }).first().click(); await page.waitForTimeout(150); };
const botao = (nome, indice = 0) => page.getByRole('button', { name: nome, exact: true }).nth(indice);
const cota = async (z) => { await page.locator('#place-tubo-z').fill(String(z)); await page.locator('#place-tubo-z').press('Enter'); await page.waitForTimeout(120); };
const dn = async (v) => { await page.locator('#place-tubo-dn').selectOption(String(v)); await page.waitForTimeout(150); };
const ferramentaAtiva = () => page.evaluate(() => window.__hestia.useUi.getState().tool);
const ativar = async (familia, dnInicial, z) => {
  if ((await ferramentaAtiva()) !== 'tubo') { await page.keyboard.press('Escape'); await botao('Tubo').click(); }
  await page.waitForSelector('#place-tubo-dn', { timeout: 15_000 });
  await page.locator('#place-tubo-familia').selectOption(familia);
  await dn(dnInicial);
  await cota(z);
};
const alinhamento = async (v) => { await page.locator('#place-tubo-alinhamento').selectOption(v); await page.waitForTimeout(200); };
const verificar = async () => {
  await aba('Sistemas');
  await botao('Verificar rede').click();
  await page.waitForFunction(() => document.querySelector('[role="dialog"]') !== null, null, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return (await page.locator('[role="dialog"] li, [role="dialog"] tr').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
};
const fecharDialogo = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(300); };
const selecionadosN = () => page.evaluate(() => window.__hestia.useUi.getState().selection.length);
const idsDe = async (f, d) => (await comps()).filter((c) => c.f === f && (d === undefined || c.DN === d)).map((c) => c.id);
const escolhe = async (sel, valor) => { await page.locator(sel).selectOption(valor); await page.waitForTimeout(600); };
const mm = (v) => `${(v * 1000).toFixed(2)} mm`;

/** Seleciona o trecho de tubo `id` clicando no meio dele (atalho: a posição vem do motor); devolve se o painel do componente abriu. */
async function selecionar(id) {
  const e = await extremos(id);
  for (let i = 0; i < 3 && (await ferramentaAtiva()) !== 'select'; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
  await clickWorld(page, (e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2);
  await page.waitForTimeout(350);
  const ok = (await selecionadosN()) === 1;
  if (ok) await page.waitForSelector('#p-comp-type', { timeout: 8_000 }).catch(() => {});
  return ok && (await page.locator('#p-comp-type').count()) === 1;
}

/** Linha reta de 3 trechos DN 100 (um clique por vértice) a partir de y e a troca do trecho do meio para DN 75 pelo painel. */
async function linhaETroca(y, rotulo) {
  await ativar(ESG, 100, 0.5);
  await vista(1.5, y, 150);
  for (const x of [0, 1, 2, 3]) await clickWorld(page, x, y);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const meio = (await Promise.all((await idsDe(ESG, 100)).map(async (id) => ({ id, e: await extremos(id) })))).find((t) => Math.abs(t.e.a[1] - y) < 1e-6 && Math.abs(t.e.a[0] - 1) < 0.2 && Math.abs(t.e.b[0] - 2) < 0.2);
  rep.check(`${rotulo}: 3 trechos DN 100 em linha e o do meio achado`, !!meio, '');
  await shot(`${rotulo}-linha-DN100`);
  const abriu = await selecionar(meio.id);
  rep.check(`${rotulo}: painel do trecho com o campo Tipo (bitola)`, abriu, '');
  await escolhe('#p-comp-type', 'DN 75');
  info(`status: ${(await status()).slice(0, 160)}`);
  return meio.id;
}

/** Confere z do eixo: o trecho menor `id` fica `esperado` mm (com sinal) em relação ao eixo do maior (z de um trecho DN 100). */
async function conferirEixo(id, rotulo, esperadoMm) {
  const menor = await extremos(id);
  const maiores = await Promise.all((await idsDe(ESG, 100)).map((i) => extremos(i)));
  const vizinho = maiores.find((m) => Math.abs(m.a[1] - menor.a[1]) < 0.05) ?? maiores[0];
  const d = (menor.a[2] - vizinho.a[2]) * 1000;
  rep.check(`${rotulo}: eixo do DN 75 deslocado ${esperadoMm > 0 ? '+' : ''}${esperadoMm.toFixed(2)} mm do eixo do DN 100 (catálogo, ±0,3 mm)`, Math.abs(d - esperadoMm) < 0.3, `z menor ${mm(menor.a[2])}; z maior ${mm(vizinho.a[2])}; diferença ${d.toFixed(3)} mm`);
  rep.check(`${rotulo}: o DN 75 é paralelo (mesma cota nas duas pontas)`, Math.abs(menor.a[2] - menor.b[2]) < 1e-6, `${mm(menor.a[2] - menor.b[2])}`);
}

try {
  await rep.step('1. esgoto Krona, alinhamento FUNDO (padrão): 3 trechos DN 100, o do meio trocado para DN 75 pelo painel', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    await aba('Sistemas');
    await botao('Tubo').click();
    await page.waitForTimeout(300);
    const aviso = await status();
    rep.check('ao ativar o Tubo na Arquitetura (rede em meio-tom) a barra de status AVISA, sem trocar a disciplina', /halftone|meio-tom|meio tom/i.test(aviso), aviso.slice(0, 160));
    await page.keyboard.press('Escape');
    // Disciplina de trabalho = Hidrossanitário pelo seletor "Disciplinas": em meio-tom o tubo não se seleciona.
    await page.locator('select').filter({ has: page.locator('option', { hasText: 'Hidrossanitário' }) }).first().selectOption('Hidrossanitário').catch((e) => info(`disciplina: ${e.message.split('\n')[0]}`));
    await page.waitForTimeout(300);
    await botao('Tubo').click();
    await ativar(ESG, 100, 0.5);
    rep.check('painel do Tubo mostra o seletor "Alinhamento da excêntrica" com Fundo por padrão', (await page.locator('#place-tubo-alinhamento').inputValue()) === 'fundo', await page.locator('#place-tubo-alinhamento').inputValue());
    await shot('01-painel-do-tubo-fundo');
    const meioId = await linhaETroca(0, '1');
    const c = await comps();
    rep.check('2 reduções excêntricas (uma em cada ponta do trecho trocado)', c.filter((x) => x.f === RED).length === 2, `${c.filter((x) => x.f === RED).length}`);
    await conferirEixo(meioId, 'fundo', -DX);
    await vista(1.5, 0, 700);
    await shot('02-fundo-detalhe');
    await vista(1.5, 0, 150);
    await shot('02-fundo');
    const itens = await verificar();
    info(`Verificar rede (fundo): ${itens.filter((x) => !/aberta/i.test(x)).join(' | ') || 'só pontas abertas'}`);
    rep.check('Verificar rede (fundo): sem afastada, incompatível nem coladas', !itens.some((x) => /afastad|incompat|colad/i.test(x)), itens.filter((x) => /afastad|incompat|colad/i.test(x)).join(' | ').slice(0, 200) || 'sem esses avisos');
    rep.check('diagnóstico do motor (fundo): nenhum problema de geometria', (await problemas()).length === 0, (await problemas()).join(', '));
    await shot('03-verificar-rede-fundo');
    await fecharDialogo();
  });

  await rep.step('2. esgoto Krona em L: trecho que sai do joelho trocado para DN 75 (tubo curto + redução + menor deslocado), fundo', async () => {
    await ativar(ESG, 100, 0.5);
    await vista(3, 6.5, 150);
    await clickWorld(page, 0, 5);
    await clickWorld(page, 2, 5);
    await clickWorld(page, 2, 7);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const vert = (await Promise.all((await idsDe(ESG, 100)).map(async (id) => ({ id, e: await extremos(id) })))).find((t) => Math.abs(t.e.a[1] - t.e.b[1]) > 0.5 && t.e.a[1] > 4);
    rep.check('L traçado: trecho vertical em planta achado', !!vert, '');
    const antes = (await comps()).length;
    const abriu = await selecionar(vert.id);
    rep.check('painel do trecho aberto', abriu, '');
    await escolhe('#p-comp-type', 'DN 75');
    const c = await comps();
    const curto = c.find((x) => x.f === ESG && x.DN === 100 && /_tubo_/.test(x.id));
    rep.check('entrou 1 redução excêntrica e 1 tubo curto DN 100 entre o joelho e a redução (F1)', c.filter((x) => x.f === RED).length === 3 && !!curto, `${c.length - antes} peças novas; curto ${curto ? Number(curto.L).toFixed(1) + ' mm' : 'ausente'}`);
    const menor = await extremos(vert.id);
    const joelho = c.find((x) => x.f === JOE && x.y > 4);
    rep.check('o DN 75 do L fica 13,07 mm abaixo do eixo do trecho horizontal (fundo)', !!joelho && Math.abs((menor.a[2] - joelho.z) * 1000 + DX) < 0.3, `z menor ${mm(menor.a[2])}; z do joelho ${mm(joelho?.z ?? 0)}`);
    await vista(2, 6, 400);
    await shot('04-L-tubo-curto');
    const itens = await verificar();
    rep.check('Verificar rede (L): sem afastada, incompatível nem coladas', !itens.some((x) => /afastad|incompat|colad/i.test(x)), itens.filter((x) => /afastad|incompat|colad/i.test(x)).join(' | ').slice(0, 200) || 'sem esses avisos');
    await fecharDialogo();
  });

  await rep.step('3. troca o alinhamento para TOPO no painel do Tubo e repete a troca (o eixo do DN 75 sobe 13,07 mm)', async () => {
    await ativar(ESG, 100, 0.5);
    await alinhamento('topo');
    rep.check('seletor mostra Topo', (await page.locator('#place-tubo-alinhamento').inputValue()) === 'topo', '');
    await shot('05-painel-do-tubo-topo');
    const meioId = await linhaETroca(10, 'topo');
    await conferirEixo(meioId, 'topo', +DX);
    await vista(1.5, 10, 700);
    await shot('06-topo-detalhe');
    await vista(1.5, 10, 150);
    await shot('06-topo');
    const itens = await verificar();
    rep.check('Verificar rede (topo): sem afastada, incompatível nem coladas', !itens.some((x) => /afastad|incompat|colad/i.test(x)), itens.filter((x) => /afastad|incompat|colad/i.test(x)).join(' | ').slice(0, 200) || 'sem esses avisos');
    rep.check('diagnóstico do motor (rede inteira, fundo e topo): nenhum problema de geometria', (await problemas()).length === 0, (await problemas()).join(', '));
    await shot('07-verificar-rede-topo');
    await fecharDialogo();
  });

  await rep.step('4. derivação: ramal DN 75 do MEIO de um DN 100 (alinhamento fundo) sem bloqueio', async () => {
    await ativar(ESG, 100, 0.5);
    await alinhamento('fundo');
    await vista(2, 16.5, 150);
    await clickWorld(page, 0, 15);
    await clickWorld(page, 4, 15);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const antes = (await comps()).length;
    await ativar(ESG, 100, 0.5);
    await dn(75);
    await clickWorld(page, 2, 15);
    await clickWorld(page, 2, 17.5);
    await page.waitForTimeout(500);
    const c = await comps();
    info(`status: ${(await status()).slice(0, 220)}`);
    rep.check('sem bloqueio: o ramal DN 75 foi gravado (tê, tubo curto, redução, ramal)', c.length - antes >= 4 && !/Bloqueado/.test(await status()), `${c.length - antes} peças novas`);
    rep.check('1 tê novo na derivação', c.filter((x) => x.f === TE).length === 1, `${c.filter((x) => x.f === TE).length}`);
    const ramal = (await Promise.all((await idsDe(ESG, 75)).map(async (id) => ({ id, e: await extremos(id) })))).find((t) => Math.min(t.e.a[1], t.e.b[1]) > 15.05);
    const corrida = (await Promise.all((await idsDe(ESG, 100)).map(async (id) => ({ id, e: await extremos(id) })))).find((t) => Math.abs(t.e.a[1] - 15) < 0.01);
    rep.check('o ramal DN 75 fica 13,07 mm abaixo do eixo da corrida (fundo)', !!ramal && !!corrida && Math.abs((ramal.e.a[2] - corrida.e.a[2]) * 1000 + DX) < 0.3, ramal && corrida ? `${((ramal.e.a[2] - corrida.e.a[2]) * 1000).toFixed(3)} mm` : 'sem ramal');
    await shot('08-derivacao-ramal-75');
    const itens = await verificar();
    rep.check('Verificar rede (derivação): sem afastada, incompatível nem coladas', !itens.some((x) => /afastad|incompat|colad/i.test(x)), itens.filter((x) => /afastad|incompat|colad/i.test(x)).join(' | ').slice(0, 200) || 'sem esses avisos');
    await fecharDialogo();
  });

  await rep.step('5. soldável Krona: DN 25 -> DN 32 (luva de redução concêntrica; o seletor de alinhamento não aparece)', async () => {
    await page.keyboard.press('Escape'); // encerra a cadeia do passo 4 (senão o primeiro clique a continuaria com a outra família)
    await page.waitForTimeout(200);
    await ativar(SOL, 25, 0.5);
    rep.check('soldável: o painel NÃO mostra o seletor de alinhamento (luva concêntrica)', (await page.locator('#place-tubo-alinhamento').count()) === 0, '');
    await vista(1, 21.5, 200);
    await clickWorld(page, 0, 20);
    await clickWorld(page, 1, 20);
    await page.keyboard.press('Escape');
    await ativar(SOL, 32, 0.5);
    await clickWorld(page, 1, 20);
    await clickWorld(page, 2, 20);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const c = await comps();
    const luva = c.find((x) => x.f === LUVA_RED);
    const t25 = c.find((x) => x.f === SOL && x.DN === 25);
    rep.check('luva de redução soldável inserida', !!luva, '');
    rep.check('o tubo DN 25 entrou na bolsa grande? (L maior que a distância até o ponto de encontro)', !!t25, t25 ? `L ${Number(t25.L).toFixed(1)} mm` : '');
    await shot('09-soldavel-25-32');
    const itens = await verificar();
    rep.check('Verificar rede (soldável): sem afastada, incompatível nem coladas', !itens.some((x) => /afastad|incompat|colad/i.test(x)), itens.filter((x) => /afastad|incompat|colad/i.test(x)).join(' | ').slice(0, 200) || 'sem esses avisos');
    await fecharDialogo();
  });

  rep.check('sem erros no console do navegador', erros.length === 0, erros.slice(0, 2).join(' | '));
} finally {
  rep.summary();
  await browser.close();
  process.exit(rep.steps.some((s) => s.status !== 'PASS') ? 1 : 0);
}
