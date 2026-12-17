// Roteiro M22 em Chrome real: traçar tubo no 3D sobre laje + Ctrl trava cota, ligar 2 pontas com Tab+Enter, inserir peça em linha e desfazer.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { makeReporter } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-3d';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();

const { page, fechar, erros } = await abrirAppMep029({ width: 1440, height: 860 });

const mundoParaTela3d = (wx, wy, wz) =>
  page.evaluate(
    ({ x, y, z }) => {
      const cam = window.__hestia3d.camera;
      cam.updateMatrixWorld();
      const inv = cam.matrixWorldInverse.elements;
      const prj = cam.projectionMatrix.elements;
      const vx = inv[0] * x + inv[4] * y + inv[8] * z + inv[12];
      const vy = inv[1] * x + inv[5] * y + inv[9] * z + inv[13];
      const vz = inv[2] * x + inv[6] * y + inv[10] * z + inv[14];
      const vw = inv[3] * x + inv[7] * y + inv[11] * z + inv[15];
      const cx = prj[0] * vx + prj[4] * vy + prj[8] * vz + prj[12] * vw;
      const cy = prj[1] * vx + prj[5] * vy + prj[9] * vz + prj[13] * vw;
      const cw = prj[3] * vx + prj[7] * vy + prj[11] * vz + prj[15] * vw;
      const ndcX = cx / cw;
      const ndcY = cy / cw;
      const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
      return { x: r.left + ((ndcX + 1) / 2) * r.width, y: r.top + ((1 - ndcY) / 2) * r.height };
    },
    { x: wx, y: wy, z: wz },
  );

const clica3d = async (wx, wy, wz, ctrl = false) => {
  const pt = await mundoParaTela3d(wx, wy, wz);
  if (ctrl) await page.keyboard.down('Control');
  await page.mouse.move(pt.x, pt.y);
  await page.waitForTimeout(100);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(180);
  if (ctrl) await page.keyboard.up('Control');
};

try {
  await rep.step('1. cria projeto com laje em Z=2.4m e abre vista 3D', async () => {
    await page.evaluate(() => {
      const { editor, model, useUi } = window.__hestia;
      const lv = useUi.getState().levelId;
      const laje = model.makeSlab({
        id: 'slab_m22',
        typeId: 'ls_mac12',
        levelId: lv,
        boundary: [
          { x: 0, y: 0 },
          { x: 6, y: 0 },
          { x: 6, y: 6 },
          { x: 0, y: 6 },
        ],
        heightOffset: 2.4,
      });
      const lajeBaixa = model.makeSlab({
        id: 'slab_baixo_m22',
        typeId: 'ls_mac12',
        levelId: lv,
        boundary: [
          { x: 6.5, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 6 },
          { x: 6.5, y: 6 },
        ],
        heightOffset: 0.2,
      });
      editor.store.exec({ type: 'addSlab', slab: laje });
      editor.store.exec({ type: 'addSlab', slab: lajeBaixa });
      useUi.setState({ minhaDisciplina: 'hidrossanitario', view: '3d', selection: [], seen3d: false });
    });
    await page.waitForFunction(
      () => !!window.__hestia3d?.camera && window.__hestia3dMontagem?.montados >= window.__hestia3dMontagem?.total,
      null,
      { timeout: 30000 },
    );
    await page.evaluate(() => {
      window.__hestia3dModel?.fit?.();
      window.__hestia.useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    });
    await page.waitForTimeout(300);
  });

  await rep.step('2. TuboTool no 3D sobre laje + Ctrl trava Z no segundo clique', async () => {
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.setTool('tubo');
      useUi.setState((s) => ({
        options: { ...s.options, componentFamilyId: 'fam_pvc_soldavel_tubo_corte', tuboDeclividade: 0 },
      }));
    });
    await page.waitForTimeout(150);

    // 1º clique sobre a laje (1.5, 2.0, 2.4)
    await clica3d(1.5, 2.0, 2.4, false);
    // Sobre laje baixa (8.0, 2.0, 0.2): sem Ctrl acompanha z=0.2; com Ctrl trava em Z=2.4
    const pFora = await mundoParaTela3d(8.0, 2.0, 0.2);
    await page.mouse.move(pFora.x, pFora.y);
    await page.waitForTimeout(120);
    const livreZ = await page.evaluate(() => (window.__hestia.editor.activeTool.preview3d?.() ?? []).find((s) => s.dashed)?.b?.[2] ?? null);
    await page.keyboard.down('Control');
    await page.mouse.move(pFora.x, pFora.y);
    await page.waitForTimeout(120);
    const prevZ = await page.evaluate(() => (window.__hestia.editor.activeTool.preview3d?.() ?? []).find((s) => s.dashed)?.b?.[2] ?? null);
    rep.check('sobre laje baixa: sem Ctrl pega z=0.2 e com Ctrl trava Z=2.4', Math.abs((livreZ ?? 9) - 0.2) < 0.05 && Math.abs((prevZ ?? 0) - 2.4) < 0.05, JSON.stringify({ livreZ, prevZ }));

    const pCtrlMove = await mundoParaTela3d(4.5, 2.0, 2.4);
    await page.mouse.move(pCtrlMove.x, pCtrlMove.y);
    await page.waitForTimeout(120);
    await page.mouse.click(pCtrlMove.x, pCtrlMove.y);
    await page.keyboard.up('Control');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/3d-tubo.png` });

    const res = await page.evaluate(
      (zPrevia) => {
        const tubos = Object.values(window.__hestia.editor.store.project.elements).filter(
          (e) => e.kind === 'component' && e.familyId === 'fam_pvc_soldavel_tubo_corte',
        );
        return { n: tubos.length, z: tubos[0]?.z ?? null, L: tubos[0]?.values?.L ?? null, prevZ: zPrevia };
      },
      prevZ,
    );
    rep.check('prévia 3D com Ctrl mantém Z da origem', Math.abs((res.prevZ ?? 0) - 2.4) < 0.05, JSON.stringify(res));
    rep.check('tubo criado no 3D em Z=2.4 e L=3000mm', res.n === 1 && Math.abs((res.z ?? 0) - 2.4) < 0.05 && Math.abs((res.L ?? 0) - 3000) < 40, JSON.stringify(res));
  });

  await rep.step('3. LigarTool no 3D (2 cliques + Tab + Enter) e PecaLinhaTool + Ctrl+Z', async () => {
    // Cria segundo trecho em Z=2.4 deslocado em Y=[3.5] para formar rota em L via LigarTool
    await page.evaluate(() => {
      const { editor, engine, model, useUi } = window.__hestia;
      const p = editor.store.project;
      const fam = p.componentFamilies?.['fam_pvc_soldavel_tubo_corte'] ?? model.familiaDaBiblioteca('fam_pvc_soldavel_tubo_corte');
      if (!p.componentFamilies?.[fam.id]) editor.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
      const tubo1 = Object.values(p.elements).find((e) => e.kind === 'component' && e.familyId === fam.id);
      const dn = Number(tubo1?.values?.DN ?? 50);
      editor.store.exec({
        type: 'addComponent',
        component: engine.trechoDeTubo([6.0, 3.5, 2.4], [7.5, 3.5, 2.4], fam, dn, { id: 'tubo2_m22', levelId: useUi.getState().levelId }),
      });
      window.__hestia3dModel?.fit?.();
      editor.setTool('ligar');
    });
    await page.waitForTimeout(300);

    await clica3d(4.5, 2.0, 2.4);
    const st1 = await page.evaluate(() => ({ status: window.__hestia.useUi.getState().status, prev: window.__hestia.editor.activeTool.preview3d?.() }));
    await clica3d(6.0, 3.5, 2.4);
    const st2 = await page.evaluate(() => ({ status: window.__hestia.useUi.getState().status, prev: window.__hestia.editor.activeTool.preview3d?.() }));
    await page.keyboard.press('Tab');
    await page.waitForTimeout(80);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);

    const aposLigar = await page.evaluate(
      ({ s1, s2 }) => {
        const { editor, engine } = window.__hestia;
        const p = editor.store.project;
        const tubos = Object.values(p.elements).filter((e) => e.kind === 'component' && e.familyId === 'fam_pvc_soldavel_tubo_corte').length;
        const errosRede = engine.diagnosticarRede(p).filter((d) =>
          ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo),
        );
        return { tubos, errosRede, s1, s2, s3: window.__hestia.useUi.getState().status };
      },
      { s1: st1, s2: st2 },
    );
    rep.check('LigarTool no 3D conecta os 2 trechos sem erros', aposLigar.tubos >= 3 && aposLigar.errosRede.length === 0, JSON.stringify(aposLigar));

    // PecaLinhaTool: insere registro no meio do 1º trecho (x = 3.0, y = 2.0, z = 2.4)
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.setTool('pecaLinha');
      useUi.setState((s) => ({ options: { ...s.options, pecaLinhaFamilyId: 'fam_agua_fria_registro_gaveta', pecaLinhaGiro: 0 } }));
    });
    await page.waitForTimeout(150);
    await clica3d(3.0, 2.0, 2.4);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/3d-registro.png` });

    const aposReg = await page.evaluate(() => {
      const { editor, engine } = window.__hestia;
      const p = editor.store.project;
      const regs = Object.values(p.elements).filter((e) => e.kind === 'component' && e.familyId === 'fam_agua_fria_registro_gaveta').length;
      const errosRede = engine.diagnosticarRede(p).filter((d) =>
        ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo),
      );
      return { regs, errosRede };
    });
    rep.check('PecaLinhaTool insere registro em linha no 3D sem erros', aposReg.regs === 1 && aposReg.errosRede.length === 0, JSON.stringify(aposReg));

    // Ctrl+Z desfaz inserção do registro
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    const regsDepoisUndo = await page.evaluate(
      () => Object.values(window.__hestia.editor.store.project.elements).filter((e) => e.kind === 'component' && e.familyId === 'fam_agua_fria_registro_gaveta').length,
    );
    rep.check('Ctrl+Z desfaz registro no 3D', regsDepoisUndo === 0, JSON.stringify({ regsDepoisUndo }));
  });

  await rep.step('4. sem erros de console/página', async () => {
    rep.check('0 erros no navegador', erros.length === 0, erros.join(' | '));
  });
} finally {
  await fechar();
}

rep.summary();
if (rep.steps.some((s) => s.status !== 'PASS')) process.exit(1);
