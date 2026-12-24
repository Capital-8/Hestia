/* global window, performance, console */
// Roteiro de uso continuo (soak) com regressao linear de RSS e Heap JS (MB/min).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { esperarPreparo, load1, prepararPagina, rssArvoreMB } from './infra.mjs';

function calcularInclinacao(amostras, chave) {
  const n = amostras.length;
  if (n < 2) return 0;
  const mx = amostras.reduce((s, a) => s + a.min, 0) / n;
  const my = amostras.reduce((s, a) => s + a[chave], 0) / n;
  let num = 0;
  let den = 0;
  for (const a of amostras) {
    num += (a.min - mx) * (a[chave] - my);
    den += (a.min - mx) * (a.min - mx);
  }
  return den > 0 ? Math.round((num / den) * 100) / 100 : 0;
}

export async function executarSoak(browser, url, caminhoCena, minutos, saidaDir, browserPid) {
  const texto = readFileSync(caminhoCena, 'utf8');
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await prepararPagina(page);
  const amostras = [];
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => Boolean(window.__hestia), null, { timeout: 180000 });
    await page.evaluate(async ({ t, n }) => {
      await window.__hestia.abrirPorFases(t, n);
    }, { t: texto, n: 'soak.hestia.json' });
    await esperarPreparo(page, 120000);
    await page.evaluate(() => {
      window.__hestia.useUi.setState({ tela: 'editor', view: 'plan', liberarEdicao: true });
    });
    const ids = await page.evaluate(() => {
      const p = window.__hestia.editor.project;
      const paredeId = Object.keys(p.elements).find((id) => p.elements[id]?.kind === 'wall') ?? null;
      const secId = (p.views || []).find((v) => v.kind === 'section')?.id ?? null;
      const sh3dId = (p.sheets || []).find((s) => (s.viewports || []).some((vp) => vp.view?.kind === '3d'))?.id ?? null;
      return { paredeId, secId, sh3dId };
    });

    const tStart = Date.now();
    const fim = tStart + minutos * 60_000;
    let ciclo = 0;
    let proxAmostra = tStart;
    while (Date.now() < fim) {
      ciclo++;
      if (ids.paredeId) {
        await page.evaluate((id) => {
          const h = window.__hestia;
          h.useUi.setState({ view: 'plan' });
          h.editor.applyCommand({ type: 'transform', ids: [id], transform: { kind: 'translate', d: { x: 0.2, y: 0 } } });
          h.editor.undo();
        }, ids.paredeId);
      }
      await page.waitForTimeout(3000);
      if (ids.secId && ciclo % 2 === 0) {
        await page.evaluate((id) => window.__hestia.editor.openSection(id), ids.secId);
        await page.waitForTimeout(3000);
      }
      if (ciclo % 3 === 0) {
        await page.evaluate(() => window.__hestia.useUi.setState({ view: '3d' }));
        await page.waitForTimeout(3000);
      }
      if (ids.sh3dId && ciclo % 4 === 0) {
        await page.evaluate((id) => window.__hestia.useUi.setState({ view: 'sheet', sheetId: id }), ids.sh3dId);
        await page.waitForTimeout(3000);
      }
      if (ciclo % 5 === 0) {
        await page.evaluate((i) => {
          window.__hestia.editor.applyCommand({
            type: 'setDisciplineProfile',
            discipline: 'arquitetura',
            tones: { wall: i % 2 === 0 ? 'halftone' : 'normal' },
          });
        }, ciclo);
      }
      const agora = Date.now();
      if (agora >= proxAmostra) {
        const heapMB = await page.evaluate(() =>
          performance.memory ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : 0,
        );
        const rssMB = rssArvoreMB(browserPid);
        const min = Math.round(((agora - tStart) / 60_000) * 100) / 100;
        const l1 = load1();
        amostras.push({ min, rssMB, heapMB, load1: l1 });
        console.log(`[soak ${min.toFixed(1)} min] RSS=${rssMB} MB | Heap=${heapMB} MB | load1=${l1.toFixed(2)}`);
        proxAmostra = agora + 60_000;
      }
    }
    const rssSlope = calcularInclinacao(amostras, 'rssMB');
    const heapSlope = calcularInclinacao(amostras, 'heapMB');
    const md = [
      `# Soak contínuo (${minutos} min) — \`muito-grande\``,
      '',
      `- Inclinação RSS (árvore do navegador): **${rssSlope} MB/min**`,
      `- Inclinação Heap JS: **${heapSlope} MB/min**`,
      '',
      '| Minuto | RSS (MB) | Heap JS (MB) | load1 |',
      '|---:|---:|---:|---:|',
      ...amostras.map((a) => `| ${a.min.toFixed(2)} | ${a.rssMB} | ${a.heapMB} | ${a.load1.toFixed(2)} |`),
    ];
    writeFileSync(join(saidaDir, 'soak-30min.md'), md.join('\n') + '\n');
    writeFileSync(join(saidaDir, 'soak-30min.json'), JSON.stringify({ minutos, rssSlope, heapSlope, amostras }, null, 2));
    console.log(md.join('\n'));
  } finally {
    await page.close();
  }
}
