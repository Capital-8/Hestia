// Roteiro M20 em Chrome real: traçar prumada em corte, inserir registro em linha na prumada, conferir elevação e planta, e desfazer.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { makeReporter, worldToPage } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-corte';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();

const { page, fechar, erros } = await abrirAppMep029({ width: 1440, height: 860 });

const clicaMundo = async (t, z) => {
  const pt = await worldToPage(page, t, z);
  await page.mouse.move(pt.x, pt.y);
  await page.waitForTimeout(80);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(150);
};

try {
  await rep.step('1. cria projeto 2 pavimentos, corte e elevação', async () => {
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.newProject('house2');
      editor.store.exec({
        type: 'addView',
        view: { id: 'corte_m20', name: 'Corte M20', kind: 'section', a: { x: 0, y: 2 }, b: { x: 10, y: 2 }, depth: 4 },
      });
      editor.store.exec({
        type: 'addView',
        view: { id: 'elev_m20', name: 'Elevação M20', kind: 'elevation', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, depth: 5 },
      });
      useUi.setState({ minhaDisciplina: 'hidrossanitario', selection: [] });
    });
    await page.waitForTimeout(300);
  });

  await rep.step('2. abre corte e traça prumada vertical com 2 cliques', async () => {
    await page.evaluate(() => window.__hestia.editor.openSection('corte_m20'));
    await page.waitForFunction(() => Number.isFinite(window.__hestia?.editor?.viewport()?.width), null, { timeout: 30000 });
    await page.waitForFunction(() => !!window.__hestia?.editor?.sectionOf('corte_m20'), null, { timeout: 30000 });
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.setViewport({ ...editor.viewport(), cx: 3.5, cy: 1.6, zoom: 120 });
      editor.setTool('tubo');
      useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: 'fam_pvc_soldavel_tubo_corte' } }));
    });
    await page.waitForTimeout(200);
    await clicaMundo(3.0, 0.3);
    await clicaMundo(3.0, 2.8);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/corte-prumada.png` });

    const res = await page.evaluate(() => {
      const comps = Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component');
      const t = comps.find((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
      return { n: comps.length, x: t?.x, y: t?.y, z: t?.z, L: t?.values?.L, inc: t?.inclinacao?.[0] };
    });
    rep.check('prumada criada no corte', res.n === 1 && Math.abs((res.L ?? 0) - 2500) < 25, JSON.stringify(res));
    rep.check('prumada vertical na linha do corte', Math.abs((res.x ?? 0) - 3) < 0.05 && Math.abs((res.y ?? 0) - 2) < 0.05 && Math.abs(res.inc ?? 9) < 0.05, JSON.stringify(res));
  });

  await rep.step('3. insere registro em linha na prumada em corte e confere elevação + planta', async () => {
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.setTool('pecaLinha');
      useUi.setState((s) => ({ options: { ...s.options, pecaLinhaFamilyId: 'fam_agua_fria_registro_gaveta', pecaLinhaGiro: 0 } }));
    });
    await page.waitForTimeout(150);
    await clicaMundo(3.0, 1.55);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/corte-registro.png` });

    const posReg = await page.evaluate(() => {
      const { editor, engine } = window.__hestia;
      const p = editor.store.project;
      const comps = Object.values(p.elements).filter((e) => e.kind === 'component');
      const regs = comps.filter((c) => c.familyId === 'fam_agua_fria_registro_gaveta');
      const tubos = comps.filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
      const errosRede = engine.diagnosticarRede(p).filter((d) =>
        ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo),
      );
      return { regs: regs.length, tubos: tubos.length, regZ: regs[0]?.z ?? null, errosRede };
    });
    rep.check('registro inserido e prumada dividida em 2', posReg.regs === 1 && posReg.tubos === 2, JSON.stringify(posReg));
    rep.check('Verificar rede sem erros', posReg.errosRede.length === 0, JSON.stringify(posReg.errosRede));

    // Abre elevação e confere mensagem de ferramenta indisponível na elevação sem sair da vista
    await page.evaluate(() => window.__hestia.editor.openSection('elev_m20'));
    await page.waitForFunction(() => !!window.__hestia?.editor?.sectionOf('elev_m20'), null, { timeout: 30000 });
    const checkElev = await page.evaluate(() => {
      const { editor, engine, useUi } = window.__hestia;
      editor.setTool('wall');
      const st = useUi.getState();
      const sElev = editor.sectionOf('elev_m20');
      const corpos = sElev?.plano ? engine.corposNoCorte(editor.store.project, sElev.plano) : null;
      return {
        view: st.view,
        statusKey: typeof st.status === 'object' ? st.status?.key : null,
        corposCount: (corpos?.cut.length ?? 0) + (corpos?.beyond.length ?? 0),
      };
    });
    rep.check('elevação mantém vista e avisa ferramenta de planta', checkElev.view === 'section' && checkElev.statusKey === 'm20_ferramenta_nao_elevacao', JSON.stringify(checkElev));
    rep.check('prumada e registro aparecem em corpos da elevação', checkElev.corposCount >= 3, JSON.stringify(checkElev));

    // Fecha vista para planta e desfaz com Ctrl+Z
    await page.evaluate(() => window.__hestia.editor.closeSection());
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(120);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(120);
    const aposUndo = await page.evaluate(() => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component').length);
    rep.check('Ctrl+Z desfaz registro e prumada', aposUndo === 0, String(aposUndo));
  });

  await rep.step('4. sem erros de console/página', async () => {
    rep.check('0 erros no navegador', erros.length === 0, erros.join(' | '));
  });
} finally {
  await fechar();
}

rep.summary();
if (rep.steps.some((s) => s.status !== 'PASS')) process.exit(1);
