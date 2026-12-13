// Desenho no 3D, base comum (0.2.9, ondas 0 e 1): plano de trabalho, prévia = clique, contrato de modos, snaps e cotas temporárias.
// Servidor próprio (vite dev, porta 5198, só localhost); o navegador e o servidor são encerrados pelo PID.
// Uso: node tests/e2e/desenho3d-base.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';

const PORTA = 5198;
const URL_APP = `http://127.0.0.1:${PORTA}/?debug=1`;
// O PID é o do próprio vite (sem npx no meio): encerrar por ele não deixa processo órfão.
const servidor = spawn(process.execPath, [path.resolve('node_modules/vite/bin/vite.js'), '--port', String(PORTA), '--strictPort', '--host', '127.0.0.1'], { cwd: 'apps/web', stdio: ['ignore', 'pipe', 'pipe'], detached: false });
const pidServidor = servidor.pid;
let pronto = false;
servidor.stdout.on('data', (d) => { if (String(d).includes('Local:')) pronto = true; });
servidor.stderr.on('data', (d) => process.stderr.write(String(d)));
const encerrar = (cod) => {
  try { process.kill(pidServidor, 'SIGTERM'); } catch { /* já saiu */ }
  process.exit(cod);
};
process.on('SIGINT', () => encerrar(130));
for (let i = 0; i < 240 && !pronto; i++) await new Promise((r) => setTimeout(r, 500));
if (!pronto) { console.error('servidor não subiu'); encerrar(2); }

const exe = chromeExecutable() ?? '/usr/bin/google-chrome';
const browser = await chromium.launch({ executablePath: exe, args: CHROME_ARGS });
const rep = makeReporter();
const check = rep.check.bind(rep);
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

const ev = (fn, arg) => page.evaluate(fn, arg);
/** Pixel da página para um ponto do mundo (z absoluto), pela câmera atual do 3D. */
const telaDe = (x, y, z) => ev(([px, py, pz]) => {
  const m = window.__hestia3dModel.orbit.camera;
  m.updateMatrixWorld(true);
  const v = [px, py, pz, 1];
  const mul = (e, w) => [0, 1, 2, 3].map((r) => e[r] * w[0] + e[4 + r] * w[1] + e[8 + r] * w[2] + e[12 + r] * w[3]);
  const c = mul(m.projectionMatrix.elements, mul(m.matrixWorldInverse.elements, v));
  const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
  return { x: r.left + ((c[0] / c[3]) * 0.5 + 0.5) * r.width, y: r.top + (-(c[1] / c[3]) * 0.5 + 0.5) * r.height };
}, [x, y, z]);
const mover = async (x, y, z) => { const p = await telaDe(x, y, z); await page.mouse.move(p.x, p.y, { steps: 3 }); await page.waitForTimeout(250); return p; };
const clicar = async (x, y, z) => { const p = await mover(x, y, z); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(250); return p; };
const componentes = () => ev(() => Object.values(window.__hestia.editor.project.elements).filter((e) => e.kind === 'component').map((c) => ({ id: c.id, f: c.familyId, lv: c.levelId, x: c.x, y: c.y, z: c.z, h: c.values?.hInst })));
const modo = (nome) => page.getByRole('radio', { name: nome, exact: true }).click();

try {
  await page.goto(URL_APP);
  // Tela inicial: Novo projeto -> Em branco (como o fluxo principal dos e2e).
  await page.getByText('Novo projeto', { exact: true }).first().click({ timeout: 120000 });
  await page.getByRole('button', { name: /Em branco/ }).click({ timeout: 3000 }).catch(() => {});
  await page.waitForSelector('.canvas-wrap canvas', { timeout: 120000 });
  await page.waitForFunction(() => window.__hestia && window.__hestia.model, null, { timeout: 120000 });
  await page.waitForTimeout(800);

  await rep.step('cena: pavimento 2 a 3,0 m com laje, parede e janela; 3D aberto', async () => {
    await ev(() => {
      const { editor, model, useUi } = window.__hestia;
      editor.newProject('blank');
      const s = editor.store;
      s.exec({ type: 'upsertLevel', level: model.makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3.0 }) });
      s.exec({ type: 'addSlab', slab: model.makeSlab({ id: 'sl_p2', typeId: 'ls_mac12', levelId: 'lv_1', boundary: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }], heightOffset: 0 }) });
      s.exec({ type: 'addWall', wall: model.makeWall({ id: 'w_p2', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 8, y: 0 }, height: 2.8 }) });
      useUi.setState({ levelId: 'lv_0' });
      editor.setView('3d');
      const st = useUi.getState();
      if (!st.openViews.some((v) => v.kind === '3d')) useUi.setState({ openViews: [...st.openViews, { kind: '3d' }] });
    });
    await page.waitForFunction(() => window.__hestia3dMontagem && window.__hestia3dMontagem.montados === window.__hestia.editor.project.levels.length, null, { timeout: 120000 });
    await ev(() => { window.__hestia3dModel.fit(); });
    // câmera de cima, inclinada, para ver a laje do pavimento 2
    await ev(() => { const o = window.__hestia3dModel.orbit; o.setView?.({ azimuth: -0.6, elevation: 0.9 }); });
    await page.waitForTimeout(500);
    check('3D montado', await ev(() => window.__hestia.useUi.getState().view === '3d'));
  });

  await rep.step('contrato de modos: Parede no 3D avisa e o clique não seleciona (antes: caía na seleção em silêncio)', async () => {
    await ev(() => { window.__hestia.editor.setTool('wall'); });
    await page.waitForTimeout(200);
    const aviso = await ev(() => { const s = window.__hestia.useUi.getState().status; return typeof s === 'string' ? s : (s?.key ?? ''); });
    check('aviso ao escolher a ferramenta', String(aviso).includes('eds_msg_ferramenta_sem_3d') || /3D/.test(String(aviso)), String(aviso));
    await clicar(4, 4, 3.0);
    const sel = await ev(() => window.__hestia.useUi.getState().selection.length);
    check('clique não selecionou nada', sel === 0, String(sel));
    const st2 = await ev(() => { const s = window.__hestia.useUi.getState().status; return typeof s === 'string' ? s : (s?.key ?? ''); });
    check('aviso permanece após o clique', String(st2).includes('eds_msg_ferramenta_sem_3d'), String(st2));
    await ev(() => { window.__hestia.editor.setTool('select'); });
  });

  await rep.step('plano de trabalho: barra visível, modo face grava no nível da laje (pavimento 2, z relativo 0)', async () => {
    await ev(() => {
      const { editor, model, useUi } = window.__hestia;
      const f = model.familiaDaBiblioteca('fam_luz_plafon');
      editor.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
      useUi.setState({ options: { ...useUi.getState().options, componentFamilyId: f.id, componentTypeId: null, caixaNoForro: false, plano3d: { modo: 'nivel' } } });
      editor.setTool('component');
    });
    await page.waitForTimeout(300);
    check('barra do plano de trabalho visível', (await page.locator('[data-testid=plano3d-barra]').count()) === 1);
    await modo('Face');
    await page.waitForTimeout(200);
    check('modo face escolhido', await ev(() => window.__hestia.useUi.getState().options.plano3d.modo === 'face'));
    const pp = await mover(4, 4, 3.0);
    const segs = await ev(() => {
      let n = 0;
      window.__hestia3dModel.scene.traverse((o) => { if (o.userData?.ghost && o.isLineSegments) n += 1; });
      return n;
    });
    check('grade/prévia desenhadas na cena', segs > 0, String(segs));
    await clicar(4, 4, 3.0);
    const c = (await componentes()).find((q) => q.f === 'fam_luz_plafon');
    check('peça gravada no pavimento 2', c?.lv === 'lv_1', JSON.stringify(c));
    check('z relativo ~ forro do pavimento (não 3,0 deslocado)', c && c.z > 2 && c.z < 3.2, String(c?.z));
    await page.screenshot({ path: 'test-results/desenho3d-face.png' }).catch(() => {});
  });

  await rep.step('modo nível ativo: a mesma laje não rouba o ponto; a peça fica no térreo', async () => {
    await modo('Nível ativo');
    await clicar(2, 2, 3.0);
    const lista = (await componentes()).filter((q) => q.f === 'fam_luz_plafon');
    check('segunda peça no térreo (lv_0)', lista.some((q) => q.lv === 'lv_0'), JSON.stringify(lista.map((q) => q.lv)));
  });

  await rep.step('ponto elétrico: a prévia já traz a altura da nota e o clique grava a mesma', async () => {
    await ev(() => { window.__hestia.editor.setTool('select'); window.__hestia.useUi.setState({ levelId: 'lv_0' }); });
    await ev(async () => {
      const m = await import('/src/ui/ribbon/pontoEletrico.ts');
      m.iniciarPontoEletrico('pontoTomada');
    });
    await modo('Face');
    await mover(3, 0, 4.2);
    const previa = await ev(async () => { const m = await import('/src/ui/viewport/inserirBloco.ts'); const a = m.useInsercaoBloco.getState().ativo; return a ? { lv: a.levelId, h: a.rascunho.values?.hInst, z: a.rascunho.z } : null; });
    check('inserção ativa no nível da parede (pav. 2)', previa?.lv === 'lv_1', JSON.stringify(previa));
    check('prévia com altura de instalação (mm)', Number(previa?.h) > 200, JSON.stringify(previa));
    await clicar(3, 0, 4.2);
    const tom = (await componentes()).find((q) => q.f === 'fam_tomada_2p_t');
    check('tomada gravada no pavimento 2 com a mesma altura da prévia', tom?.lv === 'lv_1' && Number(tom?.h) === Number(previa?.h), JSON.stringify(tom));
    await ev(async () => { (await import('/src/ui/viewport/inserirBloco.ts')).cancelarInsercaoBloco(); });
  });

  await rep.step('cotas temporárias: aparecem no plano, clique e digitar leva a peça à distância pedida', async () => {
    await ev(() => {
      const { editor, useUi } = window.__hestia;
      useUi.setState({ levelId: 'lv_1', options: { ...useUi.getState().options, plano3d: { modo: 'nivel' } } });
      editor.setTool('component');
    });
    await mover(4, 3, 3.0);
    await page.waitForTimeout(600); // o cursor parou: as cotas congelam e o rótulo fica ao alcance do clique
    const n = await page.locator('[data-testid=cotas3d] .cota3d').count();
    check('rótulos de cota no 3D', n >= 2, String(n));
    const botao = page.locator('[data-testid="cota3d-v-"]');
    check('cota até a parede (lado -Y) existe', (await botao.count()) === 1);
    await botao.click();
    const campo = page.locator('[data-testid=cotas3d] input');
    await campo.fill('1,5');
    await campo.press('Enter');
    await page.waitForTimeout(300);
    const todas = (await componentes()).filter((q) => q.f === 'fam_luz_plafon' && q.lv === 'lv_1');
    const ultima = todas.at(-1);
    check('peça colocada a ~1,5 m da face da parede sul', ultima && Math.abs(ultima.y - 1.57) < 0.12, JSON.stringify(ultima));
  });

  await rep.step('snaps 3D: o traçado do tubo pinta a guia do eixo X de vermelho e mostra a dica', async () => {
    await ev(() => {
      const { editor, useUi } = window.__hestia;
      useUi.setState({ levelId: 'lv_1', options: { ...useUi.getState().options, plano3d: { modo: 'nivel' }, componentFamilyId: 'fam_krona_soldavel_tubo_corte' } });
      editor.setTool('tubo');
    });
    await mover(2, 6, 3.0);
    // O primeiro ponto do traçado entra pelo ponteiro 3D que a vista montou (o mesmo do clique).
    await ev(() => { window.__hestia.editor.pointer('click', window.__hestiaPtr3d); });
    await mover(6, 6.03, 3.0);
    const guia = await ev(() => {
      let achou = false;
      window.__hestia3dModel.scene.traverse((o) => { if (o.isLineSegments && o.material?.color?.getHex?.() === 0xef4444) achou = true; });
      return achou;
    });
    check('guia do eixo X (vermelha) na cena', guia);
    const dica = await page.locator('[data-testid=snap-3d-tip]').innerText().catch(() => '');
    check('dica do eixo visível', /X/.test(dica), dica);
    await ev(() => { window.__hestia.editor.setTool('select'); });
  });

  await rep.step('sem erros de página', async () => {
    const ruido = errors.filter((e) => !/favicon|GPU|WebGL|Failed to load resource|WebSocket connection to|ERR_CONNECTION_REFUSED/i.test(e));
    check('nenhum pageerror', ruido.length === 0, ruido.slice(0, 3).join(' | '));
  });
} catch (e) {
  console.error('FALHA geral', e);
  console.error('erros da página:', errors.slice(0, 8));
  await page.screenshot({ path: 'test-results/desenho3d-falha.png' }).catch(() => {});
  rep.steps.push({ name: 'geral', status: 'FAIL', error: String(e).slice(0, 200), checks: [] });
}

rep.summary();
await browser.close();
const falhou = rep.steps.some((s) => s.status === 'FAIL');
encerrar(falhou ? 1 : 0);
