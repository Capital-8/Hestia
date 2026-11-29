// Encaixe da esquadria (caixilho, folha, vidro) no furo, em parede curva inclinada, com referência em curva vertical e em
// inclinada reta. No app real (build de produção servido em APP_URL), monta três paredes de 6 m com janela círculo, janela
// arco abatido e porta em arco (tipos com folha), e captura o 3D de perto (dois lados, ortogonal e oblíqua), a elevação e o
// corte de cada uma em $SHOTS. Prefixo das capturas: SHOTS_PREFIXO (ex.: "antes" ou "depois").
//   APP_URL=http://127.0.0.1:4832/ CHROME_PATH=/usr/bin/google-chrome SHOTS=~/hestia-tools/shots-esquadrias SHOTS_PREFIXO=antes node tests/e2e/encaixe-curva-inclinada.mjs
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';
import { chromium } from 'playwright-core';

const URL_APP = process.env.APP_URL ?? 'http://127.0.0.1:4832/';
const OUT = process.env.SHOTS ?? path.join(process.env.HOME, 'hestia-tools/shots-esquadrias');
const PRE = process.env.SHOTS_PREFIXO ?? 'encaixe';
mkdirSync(OUT, { recursive: true });
const rep = makeReporter();
const browser = await chromium.launch({ executablePath: chromeExecutable() ?? process.env.CHROME_PATH, args: CHROME_ARGS });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
await page.goto(`${URL_APP}?debug=1`);
await page.waitForFunction(() => window.__hestia);
await page.getByText('Novo projeto').first().click();
await page.waitForSelector('.canvas-wrap canvas');
await page.waitForTimeout(500);

// Paredes: y = 0 vertical curva; y = 6 inclinada reta +10°; y = 12 curva inclinada +10° (flecha +1 m).
const PAREDES = [
  { nome: 'curva-vertical', id: 'w_cv', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, extra: { sag: 1 } },
  { nome: 'inclinada-reta', id: 'w_ir', a: { x: 0, y: 6 }, b: { x: 6, y: 6 }, extra: { tilt: 10 } },
  { nome: 'curva-inclinada', id: 'w_ci', a: { x: 0, y: 12 }, b: { x: 6, y: 12 }, extra: { sag: 1, tilt: 10 } },
];
const VAOS = [
  // Janela círculo: tipo de janela de duas folhas com forma (ot_j120 copiado, folhas 2, símbolo de correr).
  { id: 'circ', type: 'ot_enc_circ', kind: 'window', offset: 1.6, sill: 1.2, shape: { kind: 'circle', width: 0.8, height: 0.8 }, base: 'ot_j120', w: 0.8, h: 0.8 },
  // Janela arco abatido (vão de 1,4 × 1,6, peitoril 0,9).
  { id: 'arco', type: 'ot_enc_arco', kind: 'window', offset: 3.0, sill: 0.9, shape: { kind: 'segmental', width: 1.4, height: 1.6, rise: 0.3 }, base: 'ot_j120', w: 1.4, h: 1.6 },
  // Porta em arco (sem peitoril), folha simples.
  { id: 'porta', type: 'ot_enc_porta', kind: 'door', offset: 4.6, sill: 0, shape: { kind: 'round', width: 0.9, height: 2.1 }, base: 'ot_p80', w: 0.9, h: 2.1 },
];

await rep.step('1 · Projeto: três paredes com janela círculo, janela arco abatido e porta em arco (com folhas)', async () => {
  const info = await page.evaluate(({ paredes, vaos }) => {
    const { editor: ed, model: M } = window.__hestia;
    const out = [];
    for (const v of vaos) {
      const base = ed.project.openingTypes[v.base];
      ed.applyCommand({ type: 'upsertOpeningType', openingType: { ...base, id: v.type, name: v.id, width: v.w, height: v.h, sill: v.sill, shape: v.shape } });
      out.push(`${v.type}: folhas=${ed.project.openingTypes[v.base].leaves}`);
    }
    for (const w of paredes) {
      ed.applyCommand({ type: 'addWall', wall: M.makeWall({ id: w.id, typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: w.a, b: w.b, ...w.extra }) });
      for (const v of vaos) {
        ed.applyCommand({ type: 'addOpening', opening: { id: `o_${v.id}_${w.nome}`, kind: v.kind, typeId: v.type, hostId: w.id, offset: v.offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' }, legado: true });
      }
    }
    return out;
  }, { paredes: PAREDES, vaos: VAOS });
  rep.check('tipos e vãos criados', true, info.join('; '));
});

// Câmera (espera do host 3D): alvo no centro do vão, distância e ângulos. Azimute 0 e π olham as faces (normal em ±y).
const camera = (x, y, o) => page.evaluate(({ x, y, o }) => {
  const c = window.__hestia3d;
  c.target.set(x, y, 1.4);
  c.distance = o.dist;
  c.azimuth = o.az;
  c.elevation = o.el;
  c.apply();
}, { x, y, o });
// Um gesto de ponteiro sobre a tela faz o 3D redesenhar com a câmera nova (o `apply` sozinho não pede quadro).
const acordar = async () => {
  const box = await page.locator('.canvas-wrap').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2 + 1);
  await page.waitForTimeout(400);
};
const shot = async (nome) => {
  await acordar();
  await page.waitForTimeout(900);
  const d = await page.evaluate(() => [window.__hestia3d.distance, window.__hestia3d.azimuth, window.__hestia3d.elevation, window.__hestia3d.target.x, window.__hestia3d.target.y]);
  console.log('  cam', nome, JSON.stringify(d.map((v) => +v.toFixed(3))));
  await page.locator('.canvas-wrap').screenshot({ path: path.join(OUT, `${PRE}-${nome}.png`) });
  rep.check(`captura ${PRE}-${nome}.png`, true);
};

await rep.step('2 · 3D de perto: cada parede, ortogonal às faces (dois lados) e oblíqua', async () => {
  await page.evaluate(() => { window.__hestia.editor.setView('3d'); });
  await page.waitForFunction(() => !!window.__hestia3d && window.__hestia3dMontagem && window.__hestia3dMontagem.montados === window.__hestia.editor.project.levels.length, null, { timeout: 90000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  for (const par of PAREDES) {
    const cx = 3, cy = par.a.y;
    await camera(cx, cy, { dist: 4.5, az: 0, el: 0.05 });
    await shot(`${par.nome}-3d-frente`);
    await camera(cx, cy, { dist: 4.5, az: Math.PI, el: 0.05 });
    await shot(`${par.nome}-3d-tras`);
    await camera(cx, cy, { dist: 3.2, az: 0.9, el: 0.35 });
    await shot(`${par.nome}-3d-oblicua`);
  }
});

await rep.step('3 · Elevação e corte de cada parede (vão com esquadria)', async () => {
  await page.evaluate(() => window.__hestia.editor.setView('plan'));
  for (const par of PAREDES) {
    const views = await page.evaluate((par) => {
      const { editor: ed, engine: E } = window.__hestia;
      const p = ed.project;
      const f = E.frameOfWall(p, par.id);
      const g = E.openingGeometry(p, p.elements[`o_circ_${par.nome}`], f);
      const n = g.n;
      const c = g.center;
      const wa = p.elements[par.id];
      const L = Math.hypot(wa.b.x - wa.a.x, wa.b.y - wa.a.y);
      const d = { x: (wa.b.x - wa.a.x) / L, y: (wa.b.y - wa.a.y) / L };
      const nn = { x: -d.y, y: d.x };
      const m = { x: (wa.a.x + wa.b.x) / 2 - nn.x * 3, y: (wa.a.y + wa.b.y) / 2 - nn.y * 3 };
      const el = { id: `vE_${par.nome}`, name: `Elevação ${par.nome}`, kind: 'elevation', a: { x: m.x - d.x * 4, y: m.y - d.y * 4 }, b: { x: m.x + d.x * 4, y: m.y + d.y * 4 }, depth: 7 };
      const co = { id: `vC_${par.nome}`, name: `Corte ${par.nome}`, kind: 'section', a: { x: c.x - n.x * 2, y: c.y - n.y * 2 }, b: { x: c.x + n.x * 2, y: c.y + n.y * 2 }, depth: 6 };
      ed.applyCommand({ type: 'addView', view: el });
      ed.applyCommand({ type: 'addView', view: co });
      return { el: el.id, co: co.id };
    }, par);
    for (const [chave, id] of [['elevacao', views.el], ['corte', views.co]]) {
      await page.evaluate((vid) => window.__hestia.editor.openSection(vid), id);
      await page.waitForTimeout(700);
      await page.locator('.canvas-wrap').screenshot({ path: path.join(OUT, `${PRE}-${chave}-${par.nome}.png`) });
      rep.check(`${chave} de ${par.nome}`, true);
    }
  }
});

rep.summary();
console.log(`\nerros do console: ${errors.length}`);
for (const e of errors.slice(0, 10)) console.log(`  ${e.slice(0, 200)}`);
await browser.close();
process.exit(rep.steps.some((s) => s.status === 'FAIL') ? 1 : 0);
