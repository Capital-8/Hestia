// Conferência visual e de estabilidade do modelo "Casa vitrine com estrutura" no navegador (app em localhost).
// Uso: PORTA=5484 node tools/vitrine/estrutura-vitrine-fotos.mjs [pasta-saida]
import { mkdirSync, writeFileSync } from 'node:fs';
import { abrir, abrirModelo, ir, SAIDA } from './estrutura-lib.mjs';
const saida = process.argv[2] ?? SAIDA;
mkdirSync(saida, { recursive: true });
const { browser, page } = await abrir(1900, 1100);
const tempos = {};
const marca = async (nome, f) => { const t0 = Date.now(); const r = await f(); tempos[nome] = Date.now() - t0; return r; };
const canvas = () => page.locator('.canvas-wrap canvas').first();
const foto = (nome, seletor = '.canvas-wrap canvas') => page.locator(seletor).first().screenshot({ path: `${saida}/${nome}.png` });
const FASE = process.env.FASE ?? 'tudo';
const cam = async (t, d, az, el) => {
  await page.evaluate(([t, d, az, el]) => { const o = window.__hestia3d; o.target.set(t[0], t[1], t[2]); o.distance = d; o.azimuth = az; o.elevation = el; o.apply(); }, [t, d, az, el]);
  const bb = await canvas().boundingBox(); await page.mouse.move(bb.x + 12, bb.y + bb.height - 12); await page.mouse.wheel(0, 1); await page.mouse.move(3, 3);
  await page.waitForTimeout(900);
  await page.waitForFunction(() => { const m = window.__hestia3dMontagem; return !m || m.montados >= m.total; }, null, { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(1500);
};
try {
  tempos.abrirProjeto = await abrirModelo(page);
  const info = await page.evaluate(() => { const p = window.__hestia.editor.store.project; return { sheets: p.sheets.map((s) => ({ id: s.id, number: s.number, name: s.name, vp: s.viewports.length })), views3d: (p.view3dViews ?? []).map((v) => v.id), planViews: (p.planViews ?? []).map((v) => ({ id: v.id, levelId: v.levelId, name: v.name })) }; });
  writeFileSync(`${saida}/info.json`, JSON.stringify(info, null, 1));
  // 3D: estrutura isolada, pórtico sem lajes, arquitetura + estrutura (4 ângulos cada)
  const angulos = [['sudoeste', [10, 15, 2], 48, -0.75, 0.5], ['nordeste-balanco', [5, 24, 2], 30, 0.9, 0.35], ['fundacao', [10, 15, -0.5], 40, -0.6, 0.9], ['lateral-oeste', [5, 22, 3], 34, 3.14, 0.12]];
  if (FASE === 'tudo') for (const [vid, nome] of [['v3d_estrutura', '3d-estrutura'], ['v3d_portico', '3d-portico'], ['v3d_arq_estrutura', '3d-arq-estrutura']]) {
    await marca(`abrir ${vid}`, async () => { await ir(page, { kind: '3d', viewId: vid }); await page.waitForSelector('.canvas-wrap canvas'); await page.waitForTimeout(2500); });
    for (const [a, t, d, az, el] of angulos) { await cam(t, d, az, el); await foto(`${nome}-${a}`); }
  }
  // plantas de formas
  if (FASE === 'tudo') for (const pv of info.planViews) {
    await marca(`planta ${pv.id}`, async () => { await ir(page, { kind: 'plan', levelId: pv.levelId, planViewId: pv.id }); await page.waitForTimeout(2500); });
    await foto(`planta-${pv.id}`);
  }
  // pranchas
  for (const sh of info.sheets) {
    await marca(`prancha ${sh.number}`, async () => { await ir(page, { kind: 'sheet', sheetId: sh.id }); await page.waitForTimeout(2500); });
    await foto(`prancha-${sh.number}`, '.sheet-stage');
  }
  tempos.erros = page.errs.filter((e) => !/8791/.test(e));
  writeFileSync(`${saida}/tempos-fotos.json`, JSON.stringify(tempos, null, 1));
  console.log(JSON.stringify(tempos, null, 1));
} finally { await browser.close(); }
