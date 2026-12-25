/* global window, console */
// Roteiro de uso continuo (soak) com coleta GC via CDP (pagina + workers) e regressao linear em MB/min.
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { criarColetorCdp } from './cdpHeap.mjs';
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

function parseSnapshotMins(opt) {
  if (!opt) return [];
  const lista = String(opt)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return [...new Set(lista)].sort((a, b) => a - b);
}

export async function executarSoak(browser, url, caminhoCena, minutos, saidaDir, browserPid, opcoes = {}) {
  const texto = readFileSync(caminhoCena, 'utf8');
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await prepararPagina(page);
  const coletor = await criarColetorCdp(browser, page);
  const amostras = [];
  const snapAlvos = parseSnapshotMins(opcoes.snapshotMins);
  const snapFeitos = new Set();
  const commit = opcoes.commit || 'HEAD';
  const manterHistorico = Boolean(opcoes.manterHistorico);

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
        await page.evaluate(
          ({ i, manter }) =>
            new Promise((resolve) => {
              const h = window.__hestia;
              h.editor.applyCommand({
                type: 'setDisciplineProfile',
                discipline: 'arquitetura',
                tones: { wall: i % 2 === 0 ? 'halftone' : 'normal' },
              });
              window.requestAnimationFrame(() => {
                if (!manter) h.editor.undo();
                resolve(undefined);
              });
            }),
          { i: ciclo, manter: manterHistorico },
        );
      }

      const agora = Date.now();
      const minAtual = (agora - tStart) / 60_000;
      for (const sm of snapAlvos) {
        if (!snapFeitos.has(sm) && minAtual >= sm) {
          snapFeitos.add(sm);
          const arqMain = join(saidaDir, `snap-${sm}m.heapsnapshot`);
          await coletor.capturarHeapSnapshot(arqMain, 'main');
          const arqWorker = join(saidaDir, `snap-${sm}m-worker.heapsnapshot`);
          const okW = await coletor.capturarHeapSnapshot(arqWorker, 'worker');
          console.log(`[soak snap ${sm}m] main=${arqMain} | worker=${okW ? arqWorker : 'nenhum'}`);
        }
      }

      if (agora >= proxAmostra) {
        const heap = await coletor.medirComColeta();
        const rssMB = rssArvoreMB(browserPid);
        const estado = await page.evaluate(() => {
          const st = window.__hestia.editor.store;
          return { versao: st.version, canUndo: st.canUndo };
        });
        const min = Math.round(((Date.now() - tStart) / 60_000) * 100) / 100;
        const l1 = load1();
        amostras.push({
          min,
          ciclo,
          versao: estado.versao,
          canUndo: estado.canUndo,
          rssMB,
          ...heap,
          load1: l1,
        });
        console.log(
          `[soak ${min.toFixed(2)} min] RSS=${rssMB} MB | Antes=${heap.totalAntesMB} (m=${heap.mainAntesMB} w=${heap.workersAntesMB}) | ` +
            `PosGC=${heap.totalDepoisMB} (m=${heap.mainDepoisMB} w=${heap.workersDepoisMB}, nW=${heap.workersN}) | load1=${l1.toFixed(2)}`,
        );
        proxAmostra = agora + 60_000;
      }
    }

    const rssSlope = calcularInclinacao(amostras, 'rssMB');
    const totalAntesSlope = calcularInclinacao(amostras, 'totalAntesMB');
    const totalDepoisSlope = calcularInclinacao(amostras, 'totalDepoisMB');
    const mainDepoisSlope = calcularInclinacao(amostras, 'mainDepoisMB');
    const workersDepoisSlope = calcularInclinacao(amostras, 'workersDepoisMB');

    const amostras5 = amostras.filter((a) => a.min >= 4.5);
    const rssSlope5 = amostras5.length >= 2 ? calcularInclinacao(amostras5, 'rssMB') : null;
    const totalAntesSlope5 = amostras5.length >= 2 ? calcularInclinacao(amostras5, 'totalAntesMB') : null;
    const totalDepoisSlope5 = amostras5.length >= 2 ? calcularInclinacao(amostras5, 'totalDepoisMB') : null;
    const mainDepoisSlope5 = amostras5.length >= 2 ? calcularInclinacao(amostras5, 'mainDepoisMB') : null;
    const workersDepoisSlope5 = amostras5.length >= 2 ? calcularInclinacao(amostras5, 'workersDepoisMB') : null;

    const resumo = {
      commit,
      minutos,
      manterHistorico,
      rssSlope,
      totalAntesSlope,
      totalDepoisSlope,
      mainDepoisSlope,
      workersDepoisSlope,
      rssSlope5,
      totalAntesSlope5,
      totalDepoisSlope5,
      mainDepoisSlope5,
      workersDepoisSlope5,
      amostras,
    };

    const md = [
      `# Soak contínuo (${minutos} min) — \`muito-grande\` — commit \`${commit}\``,
      '',
      `- Histórico de \`setDisciplineProfile\`: **${manterHistorico ? 'mantido (não desfeito)' : 'desfeito a cada ciclo (separado do vazamento)'}**`,
      `- Inclinação RSS (árvore do navegador, 0–${minutos} min): **${rssSlope} MB/min**`,
      `- Inclinação Heap Total antes da coleta GC (0–${minutos} min): **${totalAntesSlope} MB/min**`,
      `- Inclinação Heap Total pós-GC (main + workers, 0–${minutos} min): **${totalDepoisSlope} MB/min** (main: ${mainDepoisSlope} MB/min, workers: ${workersDepoisSlope} MB/min)`,
      ...(totalDepoisSlope5 !== null
        ? [
            `- Inclinação RSS (min 5–${minutos}): **${rssSlope5} MB/min**`,
            `- Inclinação Heap Total antes da coleta GC (min 5–${minutos}): **${totalAntesSlope5} MB/min**`,
            `- Inclinação Heap Total pós-GC (main + workers, min 5–${minutos}): **${totalDepoisSlope5} MB/min** (main: ${mainDepoisSlope5} MB/min, workers: ${workersDepoisSlope5} MB/min)`,
          ]
        : []),
      '',
      '| Minuto | RSS (MB) | Main antes | Workers antes | Total antes | Main pós-GC | Workers pós-GC | Total pós-GC | Workers | load1 |',
      '|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
      ...amostras.map(
        (a) =>
          `| ${a.min.toFixed(2)} | ${a.rssMB} | ${a.mainAntesMB} | ${a.workersAntesMB} | ${a.totalAntesMB} | ${a.mainDepoisMB} | ${a.workersDepoisMB} | ${a.totalDepoisMB} | ${a.workersN} | ${a.load1.toFixed(2)} |`,
      ),
    ];

    writeFileSync(join(saidaDir, 'soak.md'), md.join('\n') + '\n');
    writeFileSync(join(saidaDir, 'soak.json'), JSON.stringify(resumo, null, 2));
    if (minutos >= 30) {
      writeFileSync(join(saidaDir, 'soak-30min.md'), md.join('\n') + '\n');
      writeFileSync(join(saidaDir, 'soak-30min.json'), JSON.stringify(resumo, null, 2));
    }
    console.log(md.join('\n'));
  } finally {
    await coletor.fechar();
    await page.close();
  }
}
