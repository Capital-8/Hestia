// Validação visual da esquadria em parede curva E inclinada (0.3.0): uma parede de 8 m (sag 1, tilt 10) com porta, janela
// e janela em arco; captura 3D (frente, trás, oblíqua), planta e corte pelo vão em $SHOTS.
//   APP_URL=http://127.0.0.1:4833/ SHOTS="$HOME/Área de trabalho/esquadria-030" node tests/e2e/esquadria-curva-inclinada.mjs
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';
import { chromium } from 'playwright-core';

const URL_APP = process.env.APP_URL ?? 'http://127.0.0.1:4833/';
const OUT = process.env.SHOTS ?? path.join(process.env.HOME, 'Área de trabalho/esquadria-030');
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();
const browser = await chromium.launch({ executablePath: chromeExecutable() ?? process.env.CHROME_PATH, args: CHROME_ARGS });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
await page.goto(`${URL_APP}?debug=1`);
await page.waitForFunction(() => window.__hestia, null, { timeout: 180000 });
await page.getByText('Novo projeto').first().click();
await page.waitForSelector('.canvas-wrap canvas');
await page.waitForTimeout(500);

const [LW, SAG, TILT] = (process.env.PAREDE ?? '8,1.2,10').split(',').map(Number);
const [O1, O2, O3] = (process.env.OFFSETS ?? '1.5,4.0,6.4').split(',').map(Number);
const VAOS = [
  { id: 'porta', type: 'ot_p80', kind: 'door', offset: O1 },
  { id: 'janela', type: 'ot_j120', kind: 'window', offset: O2 },
  { id: 'arco', type: 'ot_cv_arco', kind: 'window', offset: O3, sill: 0.9, shape: { kind: 'segmental', width: 1.2, height: 1.4, rise: 0.25 }, base: 'ot_j120', w: 1.2, h: 1.4 },
];
await rep.step('1 · parede curva e inclinada com porta, janela e janela em arco', async () => {
  const r = await page.evaluate(({ vaos, LW, SAG, TILT }) => {
    const { editor: ed, model: M } = window.__hestia;
    for (const v of vaos.filter((x) => x.shape)) {
      const base = ed.project.openingTypes[v.base];
      ed.applyCommand({ type: 'upsertOpeningType', openingType: { ...base, id: v.type, name: v.id, width: v.w, height: v.h, sill: v.sill, shape: v.shape } });
    }
    ed.applyCommand({ type: 'addWall', wall: M.makeWall({ id: 'w_ci', typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: { x: 0, y: 0 }, b: { x: LW, y: 0 }, sag: SAG, tilt: TILT }) });
    const erros = [];
    for (const v of vaos) {
      try { ed.applyCommand({ type: 'addOpening', opening: { id: `o_${v.id}`, kind: v.kind, typeId: v.type, hostId: 'w_ci', offset: v.offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } }); }
      catch (e) { erros.push(`${v.id}: ${e.message}`); }
    }
    return erros;
  }, { vaos: VAOS, LW, SAG, TILT });
  rep.check('esquadrias aceitas na parede curva e inclinada', r.length === 0, r.join('; '));
});

const semSelecao = () => page.evaluate(() => window.__hestia.useUi.setState({ selection: [] }));
const camera = (x, y, o) => page.evaluate(({ x, y, o }) => {
  const c = window.__hestia3d;
  c.target.set(x, y, 1.3); c.distance = o.dist; c.azimuth = o.az; c.elevation = o.el; c.apply();
}, { x, y, o });
const acordar = async () => {
  const box = await page.locator('.canvas-wrap').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2 + 1);
  await page.waitForTimeout(500);
};
const shot = async (nome) => {
  await semSelecao();
  await acordar();
  await page.waitForTimeout(1200);
  await page.locator('.canvas-wrap').screenshot({ path: path.join(OUT, `${nome}.png`) });
  rep.check(`captura ${nome}.png`, true);
};

await rep.step('2 · 3D: frente, trás e oblíqua', async () => {
  await page.evaluate(() => window.__hestia.editor.setView('3d'));
  await page.waitForFunction(() => !!window.__hestia3d && window.__hestia3dMontagem && window.__hestia3dMontagem.montados === window.__hestia.editor.project.levels.length, null, { timeout: 120000 }).catch(() => undefined);
  await page.waitForTimeout(2000);
  await camera(LW / 2, SAG / 2, { dist: 1.6 * LW, az: -Math.PI / 2, el: 0.05 }); await shot('3d-frente');
  await camera(LW / 2, SAG / 2, { dist: 1.6 * LW, az: Math.PI / 2, el: 0.05 }); await shot('3d-tras');
  await camera(LW / 2, SAG / 2, { dist: 1.2 * LW, az: 0.8, el: 0.4 }); await shot('3d-obliqua');
  const alvo = await page.evaluate(() => {
    const { editor: ed, engine: E } = window.__hestia;
    const p = ed.project; const f = E.frameOfWall(p, 'w_ci');
    const r = {};
    for (const id of ['o_porta', 'o_janela', 'o_arco']) { const g = E.openingGeometry(p, p.elements[id], f); r[id] = { x: g.center.x, y: g.center.y, n: g.n }; }
    return r;
  });
  const perto = async (id, nome, lado, z = 1.5, dist = 3.6, el = 0.15) => {
    const a = alvo[id]; const ang = Math.atan2(a.n.y, a.n.x);
    await page.evaluate(({ x, y, ang, lado, z, dist, el }) => {
      const c = window.__hestia3d; c.target.set(x, y, z); c.distance = dist; c.azimuth = ang + (lado > 0 ? 0 : Math.PI); c.elevation = el; c.apply();
    }, { x: a.x, y: a.y, ang, lado, z, dist, el });
    await shot(nome);
  };
  await perto('o_porta', '3d-porta-perto', 1);
  await perto('o_porta', '3d-porta-topo', 1, 2.0, 1.4, -0.35);
  await perto('o_janela', '3d-janela-base', 1, 1.0, 1.4, -0.05);
  await perto('o_janela', '3d-janela-perto', 1);
  await perto('o_arco', '3d-arco-perto', 1);
  await perto('o_arco', '3d-arco-perto-tras', -1);
});

await rep.step('3 · planta e corte pelo vão', async () => {
  await page.evaluate(() => window.__hestia.editor.setView('plan'));
  await page.waitForTimeout(1500);
  await shot('planta');
  const id = await page.evaluate(() => {
    const { editor: ed, engine: E } = window.__hestia;
    const p = ed.project;
    const f = E.frameOfWall(p, 'w_ci');
    const g = E.openingGeometry(p, p.elements.o_janela, f);
    const n = g.n, c = g.center;
    ed.applyCommand({ type: 'addView', view: { id: 'vC_ci', name: 'Corte', kind: 'section', a: { x: c.x - n.x * 2.5, y: c.y - n.y * 2.5 }, b: { x: c.x + n.x * 2.5, y: c.y + n.y * 2.5 }, depth: 6 } });
    return 'vC_ci';
  });
  await page.evaluate((vid) => window.__hestia.editor.openSection(vid), id);
  await page.waitForTimeout(1200);
  await shot('corte-janela');
});

rep.summary();
console.log(`\nerros do console: ${errors.length}`);
for (const e of errors.slice(0, 10)) console.log(`  ${e.slice(0, 200)}`);
await browser.close();
process.exit(rep.steps.some((s) => s.status === 'FAIL') ? 1 : 0);
