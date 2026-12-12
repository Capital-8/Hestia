// Roteiro MEP 0.2.9 em Chrome real: com Tubo/Eletroduto/Ligar ativos, o clique perto de um ponto de ligação livre no 3D
// começa o traçado NELE (sem selecionar nem mover a peça); a alça "+" da peça selecionada cresce no hover e o arrasto nela
// começa o traçado; arrasto mínimo no corpo não move. Um navegador e um servidor por execução; `fechar()` no finally.
import { mkdirSync } from 'node:fs';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { makeReporter } from './helpers.mjs';

const OUT = process.env.SHOTS ?? 'test-results/mep029-clique-3d';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();

const { page, fechar, erros } = await abrirAppMep029({ width: 1600, height: 900 });

const shot = (nome) => page.screenshot({ path: `${OUT}/${nome}.png` });

/** Cria o projeto mínimo: um vaso sanitário no nível 0 e a vista 3D enquadrada nele. */
async function preparar() {
  const porta = await page.evaluate(async () => {
    const { editor, model, useUi } = window.__hestia;
    editor.newProject('blank');
    const fam = model.familiaDaBiblioteca('fam_vaso_sanitario');
    const lv = editor.project.levels[0].id;
    const tipo = fam.tipos.find((t) => t.id === fam.tipoPadrao) ?? fam.tipos[0];
    editor.store.transaction('roteiro-clique-3d', () => {
      editor.store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
      editor.store.exec({
        type: 'addComponent',
        component: {
          id: 'vaso1',
          kind: 'component',
          familyId: fam.id,
          typeId: tipo?.id ?? null,
          levelId: lv,
          order: 1,
          x: 2,
          y: 2,
          z: 0,
          rotation: 0,
          mirrored: false,
          values: { ...(tipo?.valores ?? {}) },
          mark: 'vaso1',
        },
      });
    });
    useUi.setState({ selection: [], levelId: lv, selectedLevel: null });
    editor.setView('3d');
    const st = useUi.getState();
    if (!st.openViews.some((v) => v.kind === '3d')) useUi.setState({ openViews: [...st.openViews, { kind: '3d' }] });
    const abertas = window.__hestia.tools.ligacoesAbertas(editor.project);
    const p = abertas.find((l) => l.componentId === 'vaso1' && l.lig.dominio === 'esgoto');
    return p ? [...p.lig.posicaoMundo] : null;
  });
  if (!porta) throw new Error('vaso sem porta de esgoto');
  await page.waitForFunction(() => !!window.__hestia3d && !!window.__hestia3dModel, null, { timeout: 90_000 });
  await page.waitForTimeout(1200);
  await page.evaluate(([x, y, z]) => {
    const c = window.__hestia3d;
    c.target.set(x, y, z);
    c.distance = 2.2;
    c.azimuth = -Math.PI / 2;
    c.elevation = 0.12;
    c.apply();
  }, porta);
  await page.waitForTimeout(500);
  return porta;
}

/** Converte um ponto do mundo (m) na posição da página (px), pela câmera 3D viva. */
const pontoNaTela = (x, y, z) => page.evaluate(({ x, y, z }) => {
  const c = window.__hestia3d;
  c.camera.updateMatrixWorld(true);
  const v = c.target.clone().set(x, y, z).applyMatrix4(c.camera.matrixWorldInverse).applyMatrix4(c.camera.projectionMatrix);
  const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
  return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (1 - (v.y * 0.5 + 0.5)) * r.height, z: v.z };
}, { x, y, z });

const estado = () => page.evaluate(() => {
  const { editor, useUi } = window.__hestia;
  const c = editor.project.elements.vaso1;
  return {
    x: c?.x, y: c?.y, z: c?.z, rotation: c?.rotation,
    tool: editor.activeTool.id,
    emAndamento: editor.activeTool.emAndamento?.() === true,
    selecao: [...useUi.getState().selection],
    componentes: Object.values(editor.project.elements).filter((e) => e.kind === 'component').length,
  };
});

const clique = async (x, y, mods = {}) => {
  await page.mouse.move(x, y);
  await page.waitForTimeout(90);
  await page.mouse.down({ ...mods });
  await page.mouse.up({ ...mods });
  await page.waitForTimeout(220);
};

const ativar = async (ferramenta) => {
  await page.evaluate((f) => {
    const { editor, tools, useUi } = window.__hestia;
    tools.opcoesTubo.dn = 100;
    tools.opcoesTubo.z = 0;
    tools.opcoesTubo.familiaId = 'fam_krona_esgoto_tubo_corte';
    tools.opcoesEletroduto.dn = 25;
    tools.opcoesEletroduto.z = 0;
    useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: 'fam_krona_esgoto_tubo_corte' } }));
    editor.setTool(f);
  }, ferramenta);
  await page.waitForTimeout(180);
};

try {
  await rep.step('1. Tubo ativo: clique perto da porta livre começa o traçado nela, sem selecionar nem mover a peça', async () => {
    const porta = await preparar();
    await page.evaluate(() => window.__hestia.useUi.setState({ selection: ['vaso1'] }));
    await ativar('tubo');
    const p = await pontoNaTela(...porta);
    const antes = await estado();
    await clique(p.x + 7, p.y + 4);
    const depois = await estado();
    rep.check('ferramenta continua Tubo e já está traçando', depois.tool === 'tubo' && depois.emAndamento, JSON.stringify(depois));
    rep.check('peça não se moveu', depois.x === antes.x && depois.y === antes.y && depois.z === antes.z && depois.rotation === antes.rotation, `${antes.x},${antes.y} -> ${depois.x},${depois.y}`);
    rep.check('o clique não deixou a peça selecionada de novo', depois.selecao.length === 0, depois.selecao.join(','));
    await shot('01-tubo-origem-na-porta');

    const destino = await pontoNaTela(porta[0] + 0.8, porta[1], porta[2]);
    await clique(destino.x, destino.y);
    const fim = await estado();
    rep.check('segundo clique criou o trecho a partir da porta', fim.componentes > depois.componentes, `${depois.componentes} -> ${fim.componentes}`);
    const inicio = await page.evaluate(([px, py, pz]) => {
      const { editor } = window.__hestia;
      return Object.values(editor.project.elements)
        .filter((e) => e.kind === 'component' && e.familyId === 'fam_krona_esgoto_tubo_corte')
        .map((e) => Math.hypot(e.x - px, e.y - py, e.z - pz))
        .sort((a, b) => a - b)[0];
    }, porta);
    rep.check('o trecho nasceu na porta livre', inicio !== undefined && inicio < 0.02, String(inicio));
    await shot('02-tubo-criado');
    await page.keyboard.press('Escape');
  });

  await rep.step('2. Ligar ativo: clique perto da porta escolhe a origem nela, sem mover a peça', async () => {
    const porta = await page.evaluate(() => {
      const { editor } = window.__hestia;
      const p = window.__hestia.tools.ligacoesAbertas(editor.project).find((l) => l.componentId === 'vaso1' && l.lig.id === 'agua');
      return [...p.lig.posicaoMundo];
    });
    await page.evaluate(() => window.__hestia.useUi.setState({ selection: ['vaso1'] }));
    await ativar('ligar');
    const p = await pontoNaTela(...porta);
    const antes = await estado();
    await clique(p.x - 6, p.y + 3);
    const depois = await estado();
    rep.check('Ligar começou na porta', depois.tool === 'ligar' && depois.emAndamento, JSON.stringify(depois));
    rep.check('peça não se moveu', depois.x === antes.x && depois.y === antes.y && depois.z === antes.z, `${antes.x},${antes.y} -> ${depois.x},${depois.y}`);
    await shot('03-ligar-origem');
    await page.keyboard.press('Escape');
  });

  await rep.step('3. Selecionar: hover destaca o "+" e arrastar a alça inicia o traçado sem mover a peça', async () => {
    const porta = await page.evaluate(() => {
      const { editor } = window.__hestia;
      const p = window.__hestia.tools.ligacoesAbertas(editor.project).find((l) => l.componentId === 'vaso1' && l.lig.id === 'agua');
      return [...p.lig.posicaoMundo];
    });
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.setTool('select');
      useUi.setState({ selection: ['vaso1'], selectedLevel: null });
    });
    await page.waitForTimeout(250);
    const p = await pontoNaTela(...porta);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(300);
    const cursor = await page.evaluate(() => ({
      cursor: document.querySelector('.canvas-wrap').style.cursor,
      escala: (() => {
        const alca = window.__hestia3dModel.scene.getObjectByName('alca agua');
        return alca?.parent?.scale?.x ?? 0;
      })(),
    }));
    rep.check('cursor de clique sobre a alça', cursor.cursor === 'pointer', cursor.cursor);
    rep.check('alça destacada (maior) no hover', cursor.escala > 1, String(cursor.escala));
    await shot('04-hover-alca');

    const antes = await estado();
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(120);
    await page.mouse.down();
    await page.mouse.move(p.x + 100, p.y + 20, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const depois = await estado();
    rep.check('arrastar a alça virou traçado (Tubo) sem mover a peça', depois.tool === 'tubo' && depois.emAndamento && depois.x === antes.x && depois.y === antes.y, JSON.stringify(depois));
    await shot('05-arrasto-alca');
    await page.keyboard.press('Escape');
  });

  await rep.step('4. Selecionar: arrasto mínimo no corpo não move a peça', async () => {
    await page.evaluate(() => {
      const { editor, useUi } = window.__hestia;
      editor.setTool('select');
      useUi.setState({ selection: ['vaso1'], selectedLevel: null });
    });
    const corpo = await page.evaluate(() => {
      const c = window.__hestia3d;
      const v = c.target.clone().set(2, 2, 0.2).project(c.camera);
      const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
      return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (1 - (v.y * 0.5 + 0.5)) * r.height };
    });
    const antes = await estado();
    await page.mouse.move(corpo.x, corpo.y);
    await page.waitForTimeout(80);
    await page.mouse.down();
    await page.mouse.move(corpo.x + 4, corpo.y);
    await page.mouse.up();
    await page.waitForTimeout(250);
    const depois = await estado();
    rep.check('4 px de tremor não moveram a peça', depois.x === antes.x && depois.y === antes.y && depois.rotation === antes.rotation, `${antes.x},${antes.y} -> ${depois.x},${depois.y}`);
    await shot('06-arrasto-minimo');
  });

  await rep.step('5. sem erros de console no roteiro', async () => {
    rep.check('sem erro de console', erros.length === 0, erros.slice(0, 3).join(' | ').slice(0, 240));
  });
} finally {
  await fechar();
}

rep.summary();
process.exit(rep.steps.some((s) => s.status === 'FAIL') ? 1 : 0);
