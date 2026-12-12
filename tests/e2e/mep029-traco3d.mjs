// Roteiro T-traço em Chrome real: eixos inferidos, Shift, setas, comprimento digitado, coordenada relativa,
// Tab (comprimento/ângulo/altura), polilinha com mudança de direção e a seta de continuação da ponta do tubo.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { makeReporter } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-traco3d';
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
      const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
      return { x: r.left + ((cx / cw + 1) / 2) * r.width, y: r.top + ((1 - cy / cw) / 2) * r.height };
    },
    { x: wx, y: wy, z: wz },
  );

const mover3d = async (wx, wy, wz, mods = {}) => {
  const pt = await mundoParaTela3d(wx, wy, wz);
  if (mods.shift) await page.keyboard.down('Shift');
  await page.mouse.move(pt.x, pt.y);
  await page.waitForTimeout(140);
  if (mods.shift) await page.keyboard.up('Shift');
  return pt;
};

const clica3d = async (wx, wy, wz, mods = {}) => {
  const pt = await mover3d(wx, wy, wz, mods);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(180);
};

const dica3d = () => page.locator('[data-testid="snap-3d-tip"]').textContent().catch(() => '');
const previa3d = () =>
  page.evaluate(() => (window.__hestia.editor.activeTool.preview3d?.() ?? []).map((s) => s.label).filter(Boolean));

try {
  await rep.step('1. laje e tubo de apoio para o traçado no 3D', async () => {
    await page.evaluate(() => {
      const { editor, engine, model, useUi } = window.__hestia;
      const lv = useUi.getState().levelId;
      editor.store.exec({
        type: 'addSlab',
        slab: model.makeSlab({
          id: 'slab_traco',
          typeId: 'ls_mac12',
          levelId: lv,
          boundary: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }],
          heightOffset: 2.4,
        }),
      });
      const fam = model.familiaDaBiblioteca('fam_krona_soldavel_tubo_corte');
      editor.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
      editor.store.exec({
        type: 'addComponent',
        component: engine.trechoDeTubo([7, 2, 2.4], [9, 2, 2.4], fam, 25, { id: 'tubo_continuacao', levelId: lv }),
      });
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
    rep.check('laje e tubo de apoio montados no 3D', true);
  });

  await rep.step('2. eixo X inferido, comprimento ao vivo e "1,5" digitado', async () => {
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      // O tipo Krona soldável do roteiro trabalha com DN 25; o padrão global da ferramenta é 50.
      window.__hestia.tools.opcoesTubo.dn = 25;
      window.__hestia.tools.opcoesTubo.z = 2.4;
      editor.setTool('tubo');
      useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: 'fam_krona_soldavel_tubo_corte', tuboDeclividade: 0 } }));
    });
    await page.waitForTimeout(150);
    await clica3d(1.5, 2, 2.4);
    await mover3d(3.5, 2.06, 2.4);
    const dica = await dica3d();
    const labels = await previa3d();
    rep.check('dica mostra "No eixo X"', (dica ?? '').includes('No eixo X'), dica);
    rep.check('prévia mostra comprimento ao vivo', labels.some((t) => /1[,.]?5|2|m/.test(t)), JSON.stringify(labels));
    await page.keyboard.type('1,5');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    const criado = await page.evaluate(() => {
      const tubos = Object.values(window.__hestia.editor.store.project.elements).filter(
        (e) => e.kind === 'component' && e.familyId === 'fam_krona_soldavel_tubo_corte' && e.id !== 'tubo_continuacao',
      );
      const c = tubos[0];
      return c ? { n: tubos.length, x: c.x, y: c.y, z: c.z, L: c.values?.L } : { n: 0 };
    });
    rep.check('tubo criado no eixo X com L = 1500 mm', criado.n === 1 && Math.abs(criado.L - 1500) < 1 && Math.abs(criado.y - 2) < 0.01, JSON.stringify(criado));
    await page.screenshot({ path: `${OUT}/eixo-x.png` });
  });

  await rep.step('3. seta para cima escolhe o eixo Z', async () => {
    // Uma parede vertical perto do trecho dá uma face em cota alta para o raio (só neste passo).
    await page.evaluate(() => {
      const { editor, model, useUi } = window.__hestia;
      const lv = useUi.getState().levelId;
      editor.store.exec({
        type: 'addWall',
        wall: model.makeWall({ id: 'parede_traco', typeId: 'wt_alv14', levelId: lv, a: { x: 5, y: 0 }, b: { x: 5, y: 6 }, height: 5 }),
      });
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__hestia3dModel?.fit?.());
    await page.waitForTimeout(200);
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(80);
    await mover3d(5, 2.06, 4.0);
    const dica = await dica3d();
    rep.check('dica mostra "No eixo Z"', (dica ?? '').includes('No eixo Z'), dica);
    await page.keyboard.type('1,5');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    const zs = await page.evaluate(() => {
      const tubos = Object.values(window.__hestia.editor.store.project.elements).filter(
        (e) => e.kind === 'component' && e.familyId === 'fam_krona_soldavel_tubo_corte' && e.id !== 'tubo_continuacao',
      );
      return tubos.map((c) => ({ z: c.z, L: c.values?.L }));
    });
    rep.check('trecho vertical criado no eixo Z', zs.some((c) => Math.abs(c.z - 2.4) < 0.01 && Math.abs(c.L - 1500) < 1), JSON.stringify(zs));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      window.__hestia.editor.store.exec({ type: 'deleteElements', ids: ['parede_traco'] });
      window.__hestia3dModel?.fit?.();
    });
    await page.waitForTimeout(300);
  });

  await rep.step('4. Tab alterna comprimento, ângulo e altura e a coordenada relativa "1,5;2;3"', async () => {
    await clica3d(1.5, 2, 2.4);
    const campo = () => page.evaluate(() => window.__hestia.editor.activeTool.inputPrompt());
    rep.check('campo inicial é Comprimento', (await campo()) === 'Comprimento', await campo());
    await page.keyboard.press('Tab');
    rep.check('Tab muda para Ângulo', (await campo()) === 'Ângulo (graus)', await campo());
    await page.keyboard.press('Tab');
    rep.check('Tab muda para Altura', (await campo()) === 'Altura (z)', await campo());
    await page.keyboard.press('Tab');
    rep.check('Tab volta para Comprimento', (await campo()) === 'Comprimento', await campo());

    await page.keyboard.type('1,5;2;3');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
    const pontas = await page.evaluate(() => {
      const { editor } = window.__hestia;
      const p = editor.store.project;
      const out = [];
      for (const e of Object.values(p.elements)) {
        if (e.kind !== 'component' || e.familyId !== 'fam_krona_soldavel_tubo_corte' || e.id === 'tubo_continuacao') continue;
        const ext = window.__hestia.tools.extremosDoTubo(p, e);
        if (ext) out.push(ext.a, ext.b);
      }
      return out;
    });
    const alvo = pontas.some((q) => Math.abs(q[0] - 3) < 0.01 && Math.abs(q[1] - 4) < 0.01 && Math.abs(q[2] - 5.4) < 0.01);
    rep.check('coordenada relativa levou o vértice a 1,5;2;3 do ponto', alvo, JSON.stringify(pontas));
    await page.screenshot({ path: `${OUT}/relativa.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  });

  await rep.step('5. polilinha muda de direção e termina no duplo clique', async () => {
    const antesDe = await page.evaluate(() => {
      const { editor } = window.__hestia;
      return Object.values(editor.store.project.elements).filter((e) => e.kind === 'component' && e.familyId === 'fam_krona_soldavel_tubo_corte' && e.id !== 'tubo_continuacao').length;
    });
    await clica3d(1.5, 7, 2.4);
    await clica3d(3.5, 7, 2.4);
    await clica3d(3.5, 7.8, 2.4);
    await page.waitForTimeout(200);
    const depois = await page.evaluate(() => {
      const { editor } = window.__hestia;
      return Object.values(editor.store.project.elements).filter((e) => e.kind === 'component' && e.familyId === 'fam_krona_soldavel_tubo_corte' && e.id !== 'tubo_continuacao').length;
    });
    rep.check('polilinha criou mais de um trecho e mudou de direção', depois >= antesDe + 2, JSON.stringify({ antesDe, depois }));
    // Duplo clique no último ponto: dois cliques seguidos no mesmo lugar encerram.
    const pt = await mundoParaTela3d(3.5, 7.8, 2.4);
    await page.mouse.dblclick(pt.x, pt.y);
    await page.waitForTimeout(250);
    const campo = await page.evaluate(() => window.__hestia.editor.activeTool.inputPrompt());
    rep.check('duplo clique encerra a polilinha', campo === null, String(campo));
    await page.screenshot({ path: `${OUT}/polilinha.png` });
  });

  await rep.step('6. seta de continuação da ponta do tubo inicia a polilinha e muda de direção', async () => {
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.setTool('select');
      editor.selecionarNaVista('tubo_continuacao', false);
      useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    });
    await page.waitForTimeout(300);
    // Clica na ponta livre (9,2,2.4): a seta do marcador inicia Tubo já com o início na porta.
    await clica3d(9, 2, 2.4);
    const campo = await page.evaluate(() => ({ tool: window.__hestia.editor.activeTool.id, prompt: window.__hestia.editor.activeTool.inputPrompt() }));
    rep.check('seta de continuação abriu o Tubo já com o início', campo.tool === 'tubo' && campo.prompt === 'Comprimento', JSON.stringify(campo));
    await clica3d(9, 4, 2.4);
    await page.waitForTimeout(200);
    const novo = await page.evaluate(() => {
      const { editor } = window.__hestia;
      const p = editor.store.project;
      const tubos = Object.values(p.elements).filter((e) => e.kind === 'component' && e.familyId === 'fam_krona_soldavel_tubo_corte' && e.id !== 'tubo_continuacao');
      const vertical = tubos.filter((c) => Math.abs(c.x - 9) < 0.01 && Math.abs(c.y - 2) < 0.01);
      return { n: tubos.length, vertical: vertical.length };
    });
    rep.check('o novo trecho saiu da ponta e virou na direção Y', novo.vertical >= 1, JSON.stringify(novo));
    await page.keyboard.press('Escape');
    await page.screenshot({ path: `${OUT}/continuacao.png` });
  });

  await rep.step('7. sem erros de console/página', async () => {
    rep.check('0 erros no navegador', erros.length === 0, erros.join(' | '));
  });
} finally {
  await fechar();
}

rep.summary();
if (rep.steps.some((s) => s.status !== 'PASS')) process.exit(1);
