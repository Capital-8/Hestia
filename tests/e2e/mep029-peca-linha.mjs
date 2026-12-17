// Roteiro M15 em Chrome real: inserir registro de gaveta a 450 mm em tubo de água fria, conferir divisão e remover fundindo de volta.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { makeReporter } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-peca-linha';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();

const { page, fechar, erros } = await abrirAppMep029({ width: 1440, height: 860 });

try {
  await rep.step('1. configura tubo de água fria DN 25 (2 m)', async () => {
    await page.evaluate(() => {
      const { editor, engine, model, useUi } = window.__hestia;
      const fTubo = model.familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte');
      const fReg = model.familiaDaBiblioteca('fam_agua_fria_registro_gaveta');
      if (!fTubo || !fReg) throw new Error('Famílias de água fria ausentes');
      const lv = useUi.getState().levelId;
      editor.store.transaction('setup-m15', () => {
        editor.store.exec({ type: 'upsertFamily', family: structuredClone(fTubo) });
        editor.store.exec({ type: 'upsertFamily', family: structuredClone(fReg) });
        editor.store.exec({
          type: 'addComponent',
          component: engine.trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], fTubo, 25, { id: 'tubo_m15', levelId: lv }),
        });
      });
      useUi.setState({ minhaDisciplina: 'hidrossanitario' });
      editor.setViewport({ ...editor.viewport(), cx: 1.0, cy: 0.0, zoom: 250 });
    });
    await page.waitForTimeout(200);
  });

  const snapAntes = await page.evaluate(() => structuredClone(window.__hestia.editor.store.project));

  await rep.step('2. ativa Peça em linha, passa no tubo e digita 450mm + Enter', async () => {
    await page.evaluate(() => {
      window.__hestia.editor.setTool('pecaLinha');
      window.__hestia.useUi.setState((s) => ({
        options: { ...s.options, pecaLinhaFamilyId: 'fam_agua_fria_registro_gaveta', pecaLinhaGiro: 0 },
      }));
    });
    await page.waitForTimeout(150);
    await page.mouse.move(
      ...(await page.evaluate(() => {
        const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
        const vp = window.__hestia.editor.viewport();
        return [r.x + vp.width / 2 + (0.8 - vp.cx) * vp.zoom, r.y + vp.height / 2 - (0.0 - vp.cy) * vp.zoom];
      })),
    );
    await page.waitForTimeout(150);
    for (const ch of ['4', '5', '0', 'm', 'm']) await page.keyboard.press(ch);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/peca-linha.png` });

    const res = await page.evaluate(() => {
      const { editor, engine } = window.__hestia;
      const p = editor.store.project;
      const comps = Object.values(p.elements).filter((e) => e.kind === 'component');
      const regs = comps.filter((c) => c.familyId === 'fam_agua_fria_registro_gaveta');
      const tubos = comps.filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
      const errosRede = engine.diagnosticarRede(p).filter((d) =>
        ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo),
      );
      return { regs: regs.length, tubos: tubos.length, regPos: regs[0]?.x ?? null, errosRede };
    });
    rep.check('registro inserido e tubo dividido em 2', res.regs === 1 && res.tubos === 2, JSON.stringify(res));
    rep.check('registro na posição ~450 mm', res.regPos !== null && Math.abs(res.regPos - 0.45) < 0.02, String(res.regPos));
    rep.check('Verificar rede sem erros', res.errosRede.length === 0, JSON.stringify(res.errosRede));
  });

  await rep.step('3. remove peça de linha pelo menu e desfaz com Ctrl+Z', async () => {
    await page.evaluate(() => window.__hestia.editor.setTool('select'));
    await page.waitForTimeout(150);
    const pt = await page.evaluate(() => {
      const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
      const vp = window.__hestia.editor.viewport();
      const reg = Object.values(window.__hestia.editor.store.project.elements).find((e) => e.kind === 'component' && e.familyId === 'fam_agua_fria_registro_gaveta');
      return {
        x: r.x + vp.width / 2 + ((reg?.x ?? 0.45) - vp.cx) * vp.zoom,
        y: r.y + vp.height / 2 - ((reg?.y ?? 0) - vp.cy) * vp.zoom,
        regId: reg?.id ?? null,
      };
    });
    await page.mouse.move(pt.x, pt.y);
    await page.waitForTimeout(100);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(120);
    const sel1 = await page.evaluate(() => window.__hestia.useUi.getState().selection);
    await page.mouse.move(pt.x, pt.y);
    await page.waitForTimeout(80);
    await page.mouse.click(pt.x, pt.y, { button: 'right' });
    await page.waitForTimeout(250);
    const items = await page.locator('[role="menuitem"]').allInnerTexts().catch(() => []);
    if (!items.some((x) => /Remover peça de linha/i.test(x))) {
      throw new Error(`sel=${JSON.stringify(sel1)} items=${JSON.stringify(items)}`);
    }
    await page.getByRole('menuitem', { name: /Remover peça de linha/i }).first().click();
    await page.waitForTimeout(250);

    const aposRem = await page.evaluate(() => {
      const comps = Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component');
      return {
        regs: comps.filter((c) => c.familyId === 'fam_agua_fria_registro_gaveta').length,
        tubos: comps.filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte').length,
      };
    });
    rep.check('remover fundiu tubo de volta', aposRem.regs === 0 && aposRem.tubos === 1, JSON.stringify(aposRem));

    await page.evaluate(() => {
      window.__hestia.editor.store.undo();
      window.__hestia.editor.store.undo();
    });
    const restaurado = await page.evaluate((esp) => {
      const cur = window.__hestia.editor.store.project;
      const norm = (o) => JSON.stringify(o, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
      return norm(cur) === norm(esp);
    }, snapAntes);
    rep.check('undo restaura projeto', restaurado);
    rep.check('zero erros no console', erros.length === 0, erros.join(' | '));
  });
} finally {
  await fechar();
}

rep.summary();
const falhou = rep.steps.some((s) => s.status === 'FAIL');
process.exit(falhou ? 1 : 0);
