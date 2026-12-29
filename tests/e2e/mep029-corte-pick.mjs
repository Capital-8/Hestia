// Roteiro M21 em Chrome real: selecionar corpos e ligações MEP no corte e no 3D e bloquear seleção em meio-tom.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { makeReporter, worldToPage } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-corte-pick';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();

const { page, fechar, erros } = await abrirAppMep029({ width: 1440, height: 860 });

try {
  await rep.step('1. configura tubo + joelho e vista de corte', async () => {
    await page.evaluate(() => {
      const { editor, engine, model, useUi } = window.__hestia;
      const lv = useUi.getState().levelId;
      const fTubo = model.familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte');
      const fCurva = model.familiaDaBiblioteca('fam_pvc_esgoto_curva90_longa');
      editor.store.transaction('setup-m21', () => {
        editor.store.exec({ type: 'upsertFamily', family: structuredClone(fTubo) });
        editor.store.exec({ type: 'upsertFamily', family: structuredClone(fCurva) });
        editor.store.exec({ type: 'addComponent', component: engine.trechoDeTubo([1, 2, 0.8], [3, 2, 0.8], fTubo, 100, { id: 'tubo_m21', levelId: lv }) });
        editor.store.exec({
          type: 'addComponent',
          component: {
            id: 'curva_m21', kind: 'component', familyId: fCurva.id, typeId: fCurva.tipoPadrao ?? null,
            levelId: lv, x: 3.15, y: 2, z: 0.8, rotation: 0, inclinacao: [0, 0], mirrored: false, values: { DN: 100 }, mark: '', order: 1,
          },
        });
        editor.store.exec({
          type: 'addView',
          view: { id: 'corte_m21', name: 'Corte M21', kind: 'section', a: { x: 0, y: 2 }, b: { x: 5, y: 2 }, depth: 2 },
        });
      });
      useUi.setState({ minhaDisciplina: 'hidrossanitario', selection: [], tool: 'select' });
    });
    await page.waitForTimeout(200);
  });

  await rep.step('2. no corte seleciona corpo e ligação MEP; em meio-tom bloqueia', async () => {
    await page.evaluate(() => window.__hestia.editor.openSection('corte_m21'));
    await page.waitForFunction(() => Number.isFinite(window.__hestia?.editor?.viewport()?.width), null, { timeout: 30000 });
    await page.waitForFunction(() => !!window.__hestia?.editor?.sectionOf('corte_m21'), null, { timeout: 30000 });
    await page.evaluate(() => {
      const { editor } = window.__hestia;
      editor.setViewport({ ...editor.viewport(), cx: 2.2, cy: 0.8, zoom: 160 });
    });
    await page.waitForTimeout(200);

    // Clique no corpo do tubo (t = 2.0, z = 0.8)
    const ptTubo = await worldToPage(page, 2.0, 0.8);
    await page.mouse.click(ptTubo.x, ptTubo.y);
    await page.waitForTimeout(150);
    const selTubo = await page.evaluate(() => window.__hestia.useUi.getState().selection);
    rep.check('clique no tubo seleciona no corte', selTubo.includes('tubo_m21'), JSON.stringify(selTubo));

    // Clique na ponta livre do tubo (t = 1.0, z = 0.8)
    const ptPorta = await worldToPage(page, 1.0, 0.8);
    await page.mouse.click(ptPorta.x, ptPorta.y);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${OUT}/corte-ligacao.png` });
    const ligCorte = await page.evaluate(() => ({
      lig: window.__hestia.useUi.getState().ligacaoSelecionada,
      propsText: document.body.innerText.includes('Livre'),
    }));
    rep.check('clique na ponta seleciona ligação e mostra Livre', ligCorte.lig?.componentId === 'tubo_m21' && ligCorte.lig?.ligacaoId === 'a' && ligCorte.propsText, JSON.stringify(ligCorte));

    // Muda para Arquitetura (hidrossanitário em meio-tom) e tenta clicar no tubo
    await page.evaluate(() => {
      window.__hestia.useUi.setState({ minhaDisciplina: 'arquitetura', selection: [], ligacaoSelecionada: null });
    });
    await page.waitForTimeout(150);
    await page.mouse.click(ptTubo.x, ptTubo.y);
    await page.waitForTimeout(150);
    const selBloq = await page.evaluate(() => window.__hestia.useUi.getState().selection);
    rep.check('disciplina em meio-tom não seleciona no corte', selBloq.length === 0, JSON.stringify(selBloq));
  });

  await rep.step('3. no 3D seleciona ligação na ponta do tubo e mostra nas propriedades', async () => {
    await page.evaluate(() => {
      window.__hestia.editor.closeSection();
      window.__hestia.useUi.setState({ minhaDisciplina: 'hidrossanitario', view: '3d', selection: [], ligacaoSelecionada: null });
    });
    await page.waitForFunction(() => !!window.__hestia3d?.camera && window.__hestia3dMontagem?.montados >= window.__hestia3dMontagem?.total, null, { timeout: 30000 });
    await page.evaluate(() => {
      window.__hestia3dModel?.fit?.();
      window.__hestia.useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    });
    await page.waitForTimeout(300);

    const pt3d = await page.evaluate(() => {
      const cam = window.__hestia3d.camera;
      cam.updateMatrixWorld();
      const inv = cam.matrixWorldInverse.elements;
      const prj = cam.projectionMatrix.elements;
      const [wx, wy, wz] = [1, 2, 0.8];
      const vx = inv[0] * wx + inv[4] * wy + inv[8] * wz + inv[12];
      const vy = inv[1] * wx + inv[5] * wy + inv[9] * wz + inv[13];
      const vz = inv[2] * wx + inv[6] * wy + inv[10] * wz + inv[14];
      const vw = inv[3] * wx + inv[7] * wy + inv[11] * wz + inv[15];
      const cx = prj[0] * vx + prj[4] * vy + prj[8] * vz + prj[12] * vw;
      const cy = prj[1] * vx + prj[5] * vy + prj[9] * vz + prj[13] * vw;
      const cw = prj[3] * vx + prj[7] * vy + prj[11] * vz + prj[15] * vw;
      const ndcX = cx / cw;
      const ndcY = cy / cw;
      const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
      return { x: r.left + ((ndcX + 1) / 2) * r.width, y: r.top + ((1 - ndcY) / 2) * r.height };
    });

    await page.mouse.move(pt3d.x, pt3d.y);
    await page.waitForTimeout(100);
    await page.mouse.click(pt3d.x, pt3d.y);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/3d-ligacao.png` });

    const res3d = await page.evaluate(() => ({
      lig: window.__hestia.useUi.getState().ligacaoSelecionada,
      sel: window.__hestia.useUi.getState().selection,
      propsText: document.body.innerText.includes('Livre'),
    }));
    rep.check('clique na ponta no 3D seleciona ligação e mostra Livre', res3d.lig?.componentId === 'tubo_m21' && res3d.lig?.ligacaoId === 'a' && res3d.propsText, JSON.stringify(res3d));
  });

  await rep.step('4. sem erros de console/página', async () => {
    rep.check('0 erros no navegador', erros.length === 0, erros.join(' | '));
  });
} finally {
  await fechar();
}

rep.summary();
if (rep.steps.some((s) => s.status !== 'PASS')) process.exit(1);
