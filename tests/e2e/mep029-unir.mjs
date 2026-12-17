// Roteiro M14 em Chrome real: unir dois tubos em cotas diferentes com rota automática, Tab alternando e Enter confirmando.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { clickWorld, makeReporter } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-unir';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();

const { page, fechar, erros } = await abrirAppMep029({ width: 1440, height: 860 });

try {
  await rep.step('1. configura dois tubos ortogonais em cotas diferentes (0.2 m e 0.8 m)', async () => {
    await page.evaluate(() => {
      const { editor, engine, model, useUi } = window.__hestia;
      const fEsg = model.familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte');
      const fJoe = model.familiaDaBiblioteca('fam_pvc_esgoto_joelho90');
      if (!fEsg || !fJoe) throw new Error('Famílias Krona ausentes');
      const lv = useUi.getState().levelId;
      editor.store.transaction('setup-m14', () => {
        editor.store.exec({ type: 'upsertFamily', family: structuredClone(fEsg) });
        editor.store.exec({ type: 'upsertFamily', family: structuredClone(fJoe) });
        editor.store.exec({ type: 'addComponent', component: engine.trechoDeTubo([0, 0, 0.2], [2, 0, 0.2], fEsg, 100, { id: 't1_m14', levelId: lv }) });
        editor.store.exec({ type: 'addComponent', component: engine.trechoDeTubo([3.5, 2, 0.8], [3.5, 4, 0.8], fEsg, 100, { id: 't2_m14', levelId: lv }) });
      });
      useUi.setState({ viewDiscipline: 'hidrossanitario' });
      editor.setViewport({ ...editor.viewport(), cx: 2, cy: 1.5, zoom: 120 });
    });
    await page.waitForTimeout(200);
  });

  const snapAntes = await page.evaluate(() => structuredClone(window.__hestia.editor.store.project));

  await rep.step('2. aciona Join (UG), clica no 1º tubo, move para o 2º, alterna com Tab e confirma com Enter', async () => {
    await page.keyboard.press('u');
    await page.keyboard.press('g');
    await page.waitForTimeout(150);
    await clickWorld(page, 1.9, 0.0);
    await page.mouse.move(
      ...(await page.evaluate(() => {
        const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
        const vp = window.__hestia.editor.viewport();
        return [r.x + vp.width / 2 + (3.5 - vp.cx) * vp.zoom, r.y + vp.height / 2 - (2.1 - vp.cy) * vp.zoom];
      })),
    );
    await page.waitForTimeout(150);
    await page.keyboard.press('Tab');
    await page.waitForTimeout(120);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/unir-rota.png` });

    const res = await page.evaluate(() => {
      const { editor, engine } = window.__hestia;
      const p = editor.store.project;
      const errosRede = engine.diagnosticarRede(p).filter((d) =>
        ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo),
      );
      return { totalElems: Object.keys(p.elements).length, errosRede };
    });
    rep.check('união com rota adicionou trechos/conexões', res.totalElems > 2, String(res.totalElems));
    rep.check('Verificar rede sem erros', res.errosRede.length === 0, JSON.stringify(res.errosRede));

    await page.evaluate(() => window.__hestia.editor.store.undo());
    const igualAntes = await page.evaluate((esperado) => {
      const atual = window.__hestia.editor.store.project;
      const norm = (o) => JSON.stringify(o, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
      return norm(atual) === norm(esperado);
    }, snapAntes);
    rep.check('1 Ctrl+Z / undo restaura projeto', igualAntes);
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
