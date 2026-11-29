// Vistas do furo com forma (EV-INCL-2): no app real (build de produção servido em APP_URL), monta um projeto com paredes RETA,
// CURVA, INCLINADA +10° e CURVA INCLINADA +10°, cada uma com um vão círculo e um arco abatido, e captura a ELEVAÇÃO e o CORTE de cada parede em
// $SHOTS. Também mede no próprio engine (computeSection, na página) a área do vão na elevação e a faixa aberta no corte, para
// o relatório. Inclui a curva inclinada +10° (EV-INCL-3) e captura a planta de cada parede (furo na cota do corte).
//   npm run build && (npx vite preview --port 4834 --strictPort --host 127.0.0.1 &) && CHROME_PATH=/usr/bin/google-chrome SHOTS=<pasta> node tests/e2e/esquadrias-vistas.mjs
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME_ARGS, chromeExecutable, makeReporter } from './helpers.mjs';

const URL_APP = process.env.APP_URL ?? 'http://127.0.0.1:4834/';
const OUT = process.env.SHOTS ?? path.join(process.env.HOME, 'hestia-tools/shots-esquadrias');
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

const PAREDES = [
  { nome: 'reta', id: 'w_reta', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, extra: {} },
  { nome: 'curva', id: 'w_curva', a: { x: 0, y: 6 }, b: { x: 6, y: 6 }, extra: { sag: 1 } },
  { nome: 'inclinada', id: 'w_incl', a: { x: 0, y: 12 }, b: { x: 6, y: 12 }, extra: { tilt: 10 } },
  { nome: 'curva inclinada', id: 'w_curvainc', a: { x: 0, y: 18 }, b: { x: 6, y: 18 }, extra: { sag: 1, tilt: 10 } },
];
const VAOS = [
  { id: 'o_circ', type: 'ot_circ', kind: 'window', offset: 1.2, sill: 1.2, shape: { kind: 'circle', width: 0.8, height: 0.8 }, w: 0.8, h: 0.8 },
  { id: 'o_arco', type: 'ot_arco', kind: 'door', offset: 3.6, sill: 0, shape: { kind: 'segmental', width: 1.4, height: 2.4, rise: 0.3 }, w: 1.4, h: 2.4 },
];

// Projeto: tipos de vão com forma, paredes e vãos (comandos do modelo, pelo hook de depuração).
await rep.step('1 · Projeto com as três paredes e os vãos com forma', async () => {
  await page.evaluate(({ paredes, vaos }) => {
    const { editor: ed, model: M } = window.__hestia;
    const base = ed.project.openingTypes.ot_j120;
    for (const v of vaos) {
      ed.applyCommand({ type: 'upsertOpeningType', openingType: { ...base, id: v.type, name: v.id, width: v.shape.width, height: v.shape.height, sill: v.sill, leaves: 0, plan: 'fixed', closure: 'none', shape: v.shape } });
    }
    for (const w of paredes) {
      ed.applyCommand({ type: 'addWall', wall: M.makeWall({ id: w.id, typeId: 'wt_alv14', levelId: 'lv_0', height: 3, a: w.a, b: w.b, ...w.extra }) });
      for (const v of vaos) {
        ed.applyCommand({ type: 'addOpening', opening: { id: `${v.id}_${w.nome}`, kind: v.kind, typeId: v.type, hostId: w.id, offset: v.offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' }, legado: true });
      }
    }
  }, { paredes: PAREDES, vaos: VAOS });
  const n = await page.evaluate(() => Object.keys(window.__hestia.editor.project.elements).filter((k) => k.startsWith('o_')).length);
  rep.check('vãos criados (paredes × 2)', n === PAREDES.length * 2, `n=${n}`);
});

// Planta de cada parede (tela), antes de criar as vistas (que deixam marcas na planta).
await rep.step('4 · Planta de cada parede (furo na cota do corte)', async () => {
  await page.evaluate(() => window.__hestia.useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null }));
  await page.waitForTimeout(500);
  for (const par of PAREDES) {
    await page.evaluate((y) => {
      const r = document.querySelector('.canvas-wrap').getBoundingClientRect();
      window.__hestia.editor.setViewport({ cx: 3, cy: y, zoom: 60, width: Math.round(r.width), height: Math.round(r.height) });
    }, PAREDES.find((x) => x.nome === par.nome).a.y);
    await page.waitForTimeout(400);
    await page.locator('.canvas-wrap').screenshot({ path: path.join(OUT, `planta-${par.nome.replace(/ /g, '-')}.png`) });
    rep.check(`planta de ${par.nome} capturada`, true, path.join(OUT, `planta-${par.nome.replace(/ /g, '-')}.png`));
  }
});

// Medidas no engine (na página): área da elevação do vão e faixa aberta do corte, para comparar com o contorno esperado.
// Linha de elevação: paralela à corda da parede (vista de frente, 3 m para fora do meio da corda), como o usuário a desenharia.
const LINHA_DA_CORDA = `(p, wid) => {
  const w = p.elements[wid];
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const n = { x: -d.y, y: d.x };
  const m = { x: (w.a.x + w.b.x) / 2 - n.x * 3, y: (w.a.y + w.b.y) / 2 - n.y * 3 };
  return { a: { x: m.x - d.x * 4, y: m.y - d.y * 4 }, b: { x: m.x + d.x * 4, y: m.y + d.y * 4 }, depth: 7 };
}`;
const medir = (nome, vao) => page.evaluate(({ nome, vao, LINHA_DA_CORDA }) => {
  const { editor: ed, engine: E } = window.__hestia;
  const linhaDaCorda = eval(LINHA_DA_CORDA);
  const p = ed.project;
  const wid = { reta: 'w_reta', curva: 'w_curva', inclinada: 'w_incl', 'curva inclinada': 'w_curvainc' }[nome];
  const oid = `${vao}_${nome}`;
  const el = E.computeSection(p, linhaDaCorda(p, wid));
  const eo = el.openings.find((x) => x.openingId === oid);
  const area = (m) => m.reduce((s, poly) => s + poly.reduce((a, ring, i) => {
    let a2 = 0; for (let k = 0; k < ring.length; k++) { const P = ring[k]; const Q = ring[(k + 1) % ring.length]; a2 += P.x * Q.y - Q.x * P.y; }
    return a + (i === 0 ? 1 : -1) * Math.abs(a2 / 2);
  }, 0), 0);
  return { elevArea: eo ? area(eo.polygons) : null, contorno: !!eo?.contorno };
}, { nome, vao, LINHA_DA_CORDA });

for (const par of PAREDES) {
  await rep.step(`2 · ${par.nome}: elevação e corte`, async () => {
    for (const vao of ['o_circ', 'o_arco']) {
      const m = await medir(par.nome, vao);
      rep.check(`${vao} na elevação (área, contorno)`, m.elevArea !== null, JSON.stringify(m));
    }
    const views = await page.evaluate(({ par, VAOS, LINHA_DA_CORDA }) => {
      const { editor: ed, engine: E } = window.__hestia;
      const p = ed.project;
      const f = E.frameOfWall(p, par.id);
      const g = E.openingGeometry(p, p.elements[`o_circ_${par.nome}`], f);
      const c = g.center; const n = g.n;
      const lin = eval(LINHA_DA_CORDA)(p, par.id);
      const elev = { id: `vE_${par.nome}`, name: `Elevação ${par.nome}`, kind: 'elevation', a: lin.a, b: lin.b, depth: 7 };
      const corte = { id: `vC_${par.nome}`, name: `Corte ${par.nome}`, kind: 'section', a: { x: c.x - n.x * 2, y: c.y - n.y * 2 }, b: { x: c.x + n.x * 2, y: c.y + n.y * 2 }, depth: 6 };
      // Corte pelo arco abatido (vão no piso): a base tem de ficar no piso e o furo não pode passar dele.
      const ga = E.openingGeometry(p, p.elements[`o_arco_${par.nome}`], f);
      const corteArco = { id: `vA_${par.nome}`, name: `Corte arco ${par.nome}`, kind: 'section', a: { x: ga.center.x - ga.n.x * 2, y: ga.center.y - ga.n.y * 2 }, b: { x: ga.center.x + ga.n.x * 2, y: ga.center.y + ga.n.y * 2 }, depth: 6 };
      ed.applyCommand({ type: 'addView', view: elev });
      ed.applyCommand({ type: 'addView', view: corte });
      ed.applyCommand({ type: 'addView', view: corteArco });
      return { elev: elev.id, corte: corte.id, arco: corteArco.id };
    }, { par, VAOS, LINHA_DA_CORDA });
    for (const [chave, id] of [['elevacao', views.elev], ['corte', views.corte], ['corte-arco', views.arco]]) {
      await page.evaluate((vid) => window.__hestia.editor.openSection(vid), id);
      await page.waitForTimeout(700);
      await page.locator('.canvas-wrap').screenshot({ path: path.join(OUT, `${chave}-${par.nome}.png`) });
      rep.check(`${chave} de ${par.nome} capturada`, true, path.join(OUT, `${chave}-${par.nome}.png`));
    }
  });
}

rep.summary();
console.log(`\nerros do console: ${errors.length}`);
for (const e of errors.slice(0, 10)) console.log(`  ${e.slice(0, 200)}`);
await browser.close();
process.exit(rep.steps.some((s) => s.status === 'FAIL') ? 1 : 0);
