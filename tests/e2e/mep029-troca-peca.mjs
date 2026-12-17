// Roteiro M11 em Chrome real: seleciona joelho 90°, troca por curva 90° longa no painel (kit ListaSuspensa), confere rede e 1 desfazer.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { makeReporter } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-troca-peca';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();

const { page, fechar, erros } = await abrirAppMep029({ width: 1440, height: 860 });

try {
  await rep.step('1. cria canto com joelho 90° e seleciona a peça', async () => {
    await page.evaluate(() => {
      const { editor, engine, model, useUi } = window.__hestia;
      const fTubo = model.familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte');
      const fJoelho = model.familiaDaBiblioteca('fam_pvc_esgoto_joelho90');
      const fCurva = model.familiaDaBiblioteca('fam_pvc_esgoto_curva90_longa');
      if (!fTubo || !fJoelho || !fCurva) throw new Error('Famílias da biblioteca ausentes');
      const lv = useUi.getState().levelId;
      editor.store.transaction('setup-m11', () => {
        for (const f of [fTubo, fJoelho, fCurva]) editor.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
        const t1 = engine.trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], fTubo, 100, { id: 't1_m11', levelId: lv });
        const t2 = engine.trechoDeTubo([2, 0, 0.5], [2, 2, 0.5], fTubo, 100, { id: 't2_m11', levelId: lv });
        const pos = engine.posicionarConexao(fJoelho, [2, 0, 0.5], {
          tipo: 'curva90',
          familiaId: 'fam_pvc_esgoto_joelho90',
          direcoes: [[-1, 0, 0], [0, 1, 0]],
          diametros: [100, 100],
        });
        if (!t1 || !t2 || !pos) throw new Error('Falha ao posicionar canto M11');
        editor.store.exec({ type: 'addComponent', component: t1 });
        editor.store.exec({ type: 'addComponent', component: t2 });
        editor.store.exec({
          type: 'addComponent',
          component: { id: 'j1_m11', kind: 'component', familyId: fJoelho.id, typeId: pos.typeId ?? null, levelId: lv, x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, values: pos.values, mark: 'J-1' },
        });
        const idA = fTubo.ligacoes[0].id;
        const idB = fTubo.ligacoes[1].id;
        editor.store.exec({ type: 'connectComponents', a: 'j1_m11', ligacaoA: pos.ligacoes[0], b: 't1_m11', ligacaoB: idB });
        editor.store.exec({ type: 'connectComponents', a: 'j1_m11', ligacaoA: pos.ligacoes[1], b: 't2_m11', ligacaoB: idA });
      });
      useUi.setState({ viewDiscipline: 'hidrossanitario', selection: ['j1_m11'], propsOpen: true });
    });
    await page.waitForSelector('#p-comp-peca', { timeout: 5000 });
  });

  const snapAntes = await page.evaluate(() => JSON.stringify(window.__hestia.editor.store.project));

  await rep.step('2. troca peça pelo seletor do painel e verifica rede + Ctrl+Z', async () => {
    await page.click('#p-comp-peca');
    await page.waitForSelector('[role="listbox"] [role="option"]', { timeout: 3000 });
    const opc = page.locator('[role="listbox"] [role="option"]', { hasText: /curva/i }).first();
    await opc.click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/troca-peca.png` });

    const res = await page.evaluate(() => {
      const { editor, engine } = window.__hestia;
      const p = editor.store.project;
      const j = p.elements['j1_m11'];
      const errosRede = engine.diagnosticarRede(p).filter((d) =>
        ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo),
      );
      return { fam: j?.kind === 'component' ? j.familyId : null, errosRede };
    });
    rep.check('peça trocada para curva 90 longa', res.fam === 'fam_pvc_esgoto_curva90_longa', String(res.fam));
    rep.check('Verificar rede sem erros', res.errosRede.length === 0, JSON.stringify(res.errosRede));

    await page.evaluate(() => window.__hestia.editor.store.undo());
    const snapDepois = await page.evaluate(() => JSON.stringify(window.__hestia.editor.store.project));
    rep.check('1 Ctrl+Z / undo restaura projeto', snapDepois === snapAntes);
  });

  await rep.step('3. zero erros no console', async () => {
    rep.check('zero erros no console', erros.length === 0, erros.join(' | '));
  });
} finally {
  await fechar();
}

rep.summary();
const falhou = rep.steps.some((s) => s.status === 'FAIL');
process.exit(falhou ? 1 : 0);
