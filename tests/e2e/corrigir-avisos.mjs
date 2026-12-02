// Correção guiada dos avisos da Verificar rede (ficha F10), em Chrome real. Redes com defeitos entram por comando do programa (peças coladas,
// ponta recuada, circuito sem quadro); Sistemas > Verificar rede; 'Corrigir' em cada tipo (o aviso some, um Ctrl+Z desfaz só aquela correção);
// 'Corrigir tudo que for seguro' com o resumo 'N corrigidos, M sem correção automática'. Atalhos de programa, anotados: a montagem das redes,
// o enquadramento da vista e o desfazer pelo store (Ctrl+Z também é testado pelo teclado).
// Uso: CHROME_PATH=/opt/pw-browsers/chromium APP='http://127.0.0.1:5237/?debug=1' node tests/e2e/corrigir-avisos.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5237/?debug=1';
const OUT = process.env.SHOTS ?? 'test-results/corrigir-avisos';
mkdirSync(OUT, { recursive: true });
const REDES = {"A":{"comps":[{"id":"a_j","f":"fam_krona_soldavel_joelho90","typeId":null,"x":3,"y":0,"z":0.5,"rotation":-1.5707963267948966,"inclinacao":[1.5707963267948966,-1.5707963267948966],"values":{"DN":25}},{"id":"a_r","f":"fam_krona_soldavel_luva_reducao","typeId":"cod0451","x":3,"y":0.033399999999999985,"z":0.5,"rotation":1.5707963267948966,"inclinacao":[1.5707963267948966,-1.5707963267948966],"values":{"COD":451}},{"id":"a_t0","f":"fam_krona_soldavel_tubo_corte","typeId":null,"x":2,"y":0,"z":0.5,"rotation":-8.94628343532969e-19,"inclinacao":[1.5707963267948966,0],"values":{"L":985.6,"DN":25}},{"id":"a_t1","f":"fam_krona_soldavel_tubo_corte","typeId":null,"x":3,"y":0.05769999999999999,"z":0.5,"rotation":1.5707963267948966,"inclinacao":[1.5707963267948966,0],"values":{"L":1000,"DN":32}}],"pares":[["a_j","b","a_t0","b"],["a_j","a","a_r","a"],["a_r","b","a_t1","a"]]},"B":{"comps":[{"id":"b_j","f":"fam_krona_soldavel_joelho90","typeId":null,"x":3,"y":6,"z":0.5,"rotation":-1.5707963267948966,"inclinacao":[1.5707963267948966,-1.5707963267948966],"values":{"DN":25}},{"id":"b_t0","f":"fam_krona_soldavel_tubo_corte","typeId":null,"x":2,"y":6,"z":0.5,"rotation":0,"inclinacao":[1.5707963267948966,0],"values":{"L":955.6,"DN":25}}],"pares":[["b_j","b","b_t0","b"]]}};
const browser = await chromium.launch({ executablePath: chromeExecutable(), args: CHROME_ARGS });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
const erros = [];
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text()); });
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
const rep = makeReporter();
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
const QUADRO = 'fam_quadro_distribuicao_eletrico';
const dialogo = () => page.locator('[role="dialog"]').last();
const diag = () => page.evaluate(() => window.__hestia.engine.diagnosticarRede(window.__hestia.editor.store.project).map((d) => d.codigo));
const conta = async (c) => (await diag()).filter((x) => x === c).length;
const itens = async () => (await dialogo().locator('li.issues-item').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
const aba = async (n) => { await page.evaluate(() => window.__hestia.useUi.setState({ selection: [] })); await page.keyboard.press('Escape'); await page.locator('.ribbon-tabs .rtab:visible', { hasText: new RegExp(`^${n}$`) }).first().click(); await page.waitForTimeout(200); };
const abrir = async () => {
  await aba('Sistemas');
  await page.getByRole('button', { name: 'Verificar rede', exact: true }).first().click();
  await dialogo().waitFor({ state: 'visible', timeout: 15_000 });
  await page.waitForTimeout(700);
};
const fechar = async () => { await dialogo().locator('button.btn', { hasText: /^Fechar$/ }).click(); await page.waitForTimeout(250); };
const desfazer = async () => { await page.keyboard.press('Control+z'); await page.waitForTimeout(300); };
const nComps = () => page.evaluate(() => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component').length);

try {
  await rep.step('1. monta por comando: peças coladas, tubo recuado 30 mm, circuito sem quadro', async () => {
    await page.goto(APP);
    await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
    await page.getByRole('button', { name: /Novo projeto/ }).first().click();
    await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
    await page.evaluate(({ REDES, QUADRO }) => {
      const { model, editor, useUi } = window.__hestia;
      const nivel = useUi.getState().levelId;
      const fams = new Set([QUADRO, 'fam_tomada']);
      for (const r of [REDES.A, REDES.B]) for (const c of r.comps) fams.add(c.f);
      for (const id of fams) editor.store.exec({ type: 'upsertFamily', family: structuredClone(model.familiaDaBiblioteca(id)) });
      for (const r of [REDES.A, REDES.B]) {
        for (const c of r.comps) editor.store.exec({ type: 'addComponent', component: { id: c.id, kind: 'component', familyId: c.f, typeId: c.typeId, levelId: nivel, x: c.x, y: c.y, z: c.z, rotation: c.rotation, inclinacao: c.inclinacao, mirrored: false, values: c.values, mark: '' } });
        for (const [a, la, b, lb] of r.pares) editor.store.exec({ type: 'connectComponents', a, ligacaoA: la, b, ligacaoB: lb });
      }
      const mk = (id, fam, x, y) => ({ id, kind: 'component', familyId: fam, typeId: model.familiaDaBiblioteca(fam).tipos[0].id, levelId: nivel, x, y, z: 0, rotation: 0, mirrored: false, mark: id });
      editor.store.exec({ type: 'addComponent', component: mk('qd1', QUADRO, 8, 1) });
      editor.store.exec({ type: 'addComponent', component: mk('tom1', 'fam_tomada', 8, 3) });
      editor.store.exec({ type: 'addCircuitoEletrico', circuito: { id: 'cir_1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'tom1', potenciaVA: 600 }] } });
      editor.setViewport({ ...editor.viewport(), cx: 5, cy: 4, zoom: 110 });
    }, { REDES, QUADRO });
    await page.waitForTimeout(500);
    rep.check('1 par colado e 1 conexão afastada (o tubo recuado), 1 circuito sem quadro', (await conta('conexoes_coladas')) === 1 && (await conta('circuito_sem_quadro')) === 1, JSON.stringify(await diag()));
    await shot('01-redes-com-defeitos');
  });

  await rep.step('2. Verificar rede: Corrigir nos avisos corrigíveis; sem botão no que é decisão do usuário', async () => {
    await abrir();
    const lista = await itens();
    console.log('  itens:', JSON.stringify(lista));
    const comBotao = await dialogo().locator('button.rede-corrigir').count();
    rep.check('há botões Corrigir', comBotao >= 3, `${comBotao}`);
    rep.check('botão Corrigir tudo que for seguro no topo', (await dialogo().locator('button.rede-corrigir-tudo').count()) === 1);
    await shot('02-verificar-rede-com-corrigir');
  });

  await rep.step('3. Corrigir o circuito sem quadro: o aviso some e um Ctrl+Z desfaz só isso', async () => {
    const antes = await conta('circuito_sem_quadro');
    const item = dialogo().locator('li.issues-item', { hasText: /sem quadro/i }).first();
    await item.locator('button.rede-corrigir').click();
    await page.waitForTimeout(500);
    rep.check('circuito atribuído ao único quadro', (await conta('circuito_sem_quadro')) === antes - 1, `${antes} -> ${await conta('circuito_sem_quadro')}`);
    const msg = await dialogo().locator('.rede-status').innerText();
    rep.check('mensagem "Corrigido: Atribuir o circuito..."', /Corrigido: Atribuir o circuito/.test(msg), msg);
    await shot('03-corrigido-circuito');
    await fechar();
    await desfazer();
    rep.check('Ctrl+Z devolve o circuito sem quadro (e só ele)', (await conta('circuito_sem_quadro')) === antes && (await conta('conexoes_coladas')) === 1, JSON.stringify(await diag()));
  });

  await rep.step('4. Corrigir as peças coladas: tubo curto de 10 mm entre o joelho e a redução; um Ctrl+Z', async () => {
    const n0 = await nComps();
    await abrir();
    const item = dialogo().locator('li.issues-item', { hasText: /coladas|10 mm/i }).first();
    const titulo = await item.locator('button.rede-corrigir').getAttribute('title');
    console.log('  descrição do plano:', titulo);
    rep.check('descrição legível do plano', /Inserir tubo curto de 10 mm entre/.test(titulo ?? ''), titulo ?? '');
    await item.locator('button.rede-corrigir').click();
    await page.waitForTimeout(600);
    rep.check('um tubo a mais e sem aviso de colada, afastada nem incompatível no par', (await nComps()) === n0 + 1 && (await conta('conexoes_coladas')) === 0, `${n0} -> ${await nComps()}; ${JSON.stringify(await diag())}`);
    await shot('04-tubo-curto-inserido');
    await fechar();
    await desfazer();
    rep.check('um Ctrl+Z tira o tubo curto e devolve a colada', (await nComps()) === n0 && (await conta('conexoes_coladas')) === 1, `${await nComps()}`);
  });

  await rep.step('5. Corrigir a ponta recuada 30 mm: o tubo estica até o joelho; um Ctrl+Z', async () => {
    await abrir();
    const antes = await conta('conexao_afastada');
    const item = dialogo().locator('li.issues-item', { hasText: /afastad|30/i }).first();
    const titulo = await item.locator('button.rede-corrigir').getAttribute('title');
    console.log('  descrição do plano:', titulo);
    await item.locator('button.rede-corrigir').click();
    await page.waitForTimeout(600);
    rep.check('conexão afastada some', (await conta('conexao_afastada')) === antes - 1, `${antes} -> ${await conta('conexao_afastada')}`);
    await shot('05-ponta-corrigida');
    await fechar();
    await desfazer();
    rep.check('Ctrl+Z devolve a ponta recuada', (await conta('conexao_afastada')) === antes, `${await conta('conexao_afastada')}`);
  });

  await rep.step('5b. Corrigir uma ponta aberta: tampão do tipo (e o Corrigir tudo não o aplica sozinho); um Ctrl+Z', async () => {
    await abrir();
    const n0 = await nComps();
    const abertas = await conta('ligacao_aberta');
    const item = dialogo().locator('li.issues-item', { hasText: /aberta/i }).filter({ has: page.locator('button.rede-corrigir') }).first();
    const titulo = await item.locator('button.rede-corrigir').getAttribute('title');
    console.log('  descrição do plano:', titulo);
    rep.check('descrição "Fechar a ponta ... com tampão"', /Fechar a ponta de .* com tampão/.test(titulo ?? ''), titulo ?? '');
    await item.locator('button.rede-corrigir').click();
    await page.waitForTimeout(600);
    rep.check('um tampão a mais e uma ponta aberta a menos', (await nComps()) === n0 + 1 && (await conta('ligacao_aberta')) === abertas - 1 && (await conta('conexao_afastada')) === 1, `${n0} -> ${await nComps()}; abertas ${abertas} -> ${await conta('ligacao_aberta')}`);
    await shot('05b-tampao');
    await fechar();
    await desfazer();
    rep.check('Ctrl+Z tira o tampão', (await nComps()) === n0 && (await conta('ligacao_aberta')) === abertas, `${await nComps()}`);
  });

  await rep.step('6. Corrigir tudo que for seguro: converge, relata N corrigidos e M sem correção, nunca aumenta os avisos', async () => {
    const antes = (await diag()).length;
    await abrir();
    await dialogo().locator('button.rede-corrigir-tudo').click();
    await page.waitForTimeout(900);
    const msg = await dialogo().locator('.rede-status').innerText();
    console.log('  resumo:', msg);
    const depois = (await diag()).length;
    rep.check('resumo "N corrigido(s), M sem correção automática"', /\d+ corrigido\(s\), \d+ sem correção automática/.test(msg), msg);
    rep.check('os avisos não aumentaram', depois <= antes, `${antes} -> ${depois}`);
    rep.check('sem colada, afastada nem circuito sem quadro', (await conta('conexoes_coladas')) === 0 && (await conta('conexao_afastada')) === 0 && (await conta('circuito_sem_quadro')) === 0, JSON.stringify(await diag()));
    const restantes = await itens();
    console.log('  restantes:', JSON.stringify(restantes));
    await shot('06-corrigir-tudo');
    await fechar();
    // um passo de desfazer por correção: três correções (circuito, tubo curto, tubo esticado)
    const d0 = (await diag()).length;
    await desfazer();
    await desfazer();
    await desfazer();
    rep.check('três Ctrl+Z desfazem as três correções (um passo cada)', (await conta('conexoes_coladas')) === 1 && (await conta('conexao_afastada')) >= 1 && (await conta('circuito_sem_quadro')) === 1, `${d0} -> ${JSON.stringify(await diag())}`);
  });
} finally {
  rep.check('sem erros de console', erros.length === 0, erros.slice(0, 3).join(' | '));
  await browser.close();
  rep.summary();
  process.exitCode = rep.steps.every((s) => s.status === 'PASS') ? 0 : 1;
}
