/* global process, window, document, performance, requestAnimationFrame, console */
// Roteiro repetivel de desempenho para os 5 gargalos do Hestia.
// Uso: node tools/desempenho/gargalos.mjs --saida <dir> [--reps 5] [--cena media|muito-grande|projeto-0.3.0|todas]
//      [--soak-min 30] [--capturar <sufixo>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import {
  arg,
  avaliar,
  esperarAssentar,
  esperarPranchaPronta,
  esperarPreparo,
  esperarSecaoPronta,
  load1,
  mediana,
  medirQuadros,
  prepararPagina,
  r1,
  rssArvoreMB,
  startStaticServer,
} from './infra.mjs';
import { executarSoak } from './soak.mjs';

const AQUI = resolve(fileURLToPath(import.meta.url), '..');
const RAIZ = resolve(AQUI, '..', '..');
const DIST_DIR = resolve(arg('--dist', join(RAIZ, 'apps', 'web', 'dist')));
const COMMIT_OPT = arg('--commit', '');

const SAIDA_DIR = resolve(arg('--saida', '/mnt/dev/tmp/rapido-031/bench'));
const REPS = Math.max(1, Number(arg('--reps', '5')));
const CENA_OPT = arg('--cena', 'todas');
const SOAK_MIN = Number(arg('--soak-min', '0'));
const SNAPSHOT_MINS = arg('--snapshot-mins', '');
const MANTER_HISTORICO = process.argv.includes('--manter-historico');
const CAPTURAR = arg('--capturar', '');

const CENAS = {
  media: '/mnt/dev/tmp/auditoria-031/cenas/media.hestia.json',
  'muito-grande': '/mnt/dev/tmp/auditoria-031/cenas/muito-grande.hestia.json',
  'projeto-0.3.0': '/home/dennylson/hestia-tools/estresse-030/projeto-0.3.0.hestia.json',
};

async function medirPrancha(page, sheetId, vpIds) {
  return medirQuadros(page, async () => {
    const t0 = performance.now();
    const visMs = await page.evaluate(
      (id) =>
        new Promise((resolve) => {
          const s = performance.now();
          window.__hestia.useUi.setState({ view: 'sheet', sheetId: id });
          requestAnimationFrame(() => resolve(performance.now() - s));
        }),
      sheetId,
    );
    await esperarPranchaPronta(page, vpIds, 120000);
    return { visMs, totalMs: performance.now() - t0 };
  });
}

async function medirSecao(page, secId) {
  return medirQuadros(page, async () => {
    const t0 = performance.now();
    const visMs = await page.evaluate(
      (id) =>
        new Promise((resolve) => {
          const s = performance.now();
          window.__hestia.editor.openSection(id);
          requestAnimationFrame(() => resolve(performance.now() - s));
        }),
      secId,
    );
    await esperarSecaoPronta(page, secId, 60000);
    return { visMs, totalMs: performance.now() - t0 };
  });
}

async function medirEdicoes(page, paredeId, reps) {
  return page.evaluate(async ({ id, n }) => {
    const h = window.__hestia;
    const raf = () => new Promise((r) => requestAnimationFrame(r));
    const inserir = [];
    const mover = [];
    const girar = [];
    const desfazer = [];
    const refazer = [];
    const baseWall = h.editor.project.elements[id];
    for (let i = 0; i < n; i++) {
      if (baseWall) {
        const clone = { ...baseWall, id: `w_bench_${i}`, a: { x: baseWall.a.x + 40 + i, y: baseWall.a.y + 40 }, b: { x: baseWall.b.x + 40 + i, y: baseWall.b.y + 40 } };
        delete clone.order;
        const ti = performance.now();
        h.editor.applyCommand({ type: 'addWall', wall: clone });
        await raf();
        inserir.push(performance.now() - ti);
        h.editor.undo();
      }
      const t0 = performance.now();
      h.editor.applyCommand({ type: 'transform', ids: [id], transform: { kind: 'translate', d: { x: 0.25, y: 0 } } });
      await raf();
      mover.push(performance.now() - t0);

      const t1 = performance.now();
      h.editor.undo();
      await raf();
      desfazer.push(performance.now() - t1);

      const t2 = performance.now();
      h.editor.redo();
      await raf();
      refazer.push(performance.now() - t2);
      h.editor.undo();

      const w = h.editor.project.elements[id];
      const t3 = performance.now();
      h.editor.applyCommand({ type: 'transform', ids: [id], transform: { kind: 'rotate', about: { x: w.a.x, y: w.a.y }, angle: 0.05 } });
      await raf();
      girar.push(performance.now() - t3);
      h.editor.undo();
    }
    const td = performance.now();
    h.editor.applyCommand({ type: 'deleteElements', ids: [id] });
    await raf();
    const apagarMs = performance.now() - td;
    h.editor.undo();
    return { inserir, mover, girar, apagarMs, desfazer, refazer };
  }, { id: paredeId, n: reps });
}

async function executarCena(browser, browserPid, url, nomeCena, caminhoCena, opts) {
  const texto = readFileSync(caminhoCena, 'utf8');
  const f = nomeCena === 'media' ? 0.5 : 1;
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await prepararPagina(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => Boolean(window.__hestia), null, { timeout: 180000 });
    await page.waitForTimeout(500);

    // 1. Abrir projeto (planta utilizavel + preparo total 2o plano)
    const l0 = load1();
    const open = await medirQuadros(page, async () => {
      const t0 = Date.now();
      const ok = await page.evaluate(async ({ t, n }) => {
        const r = await window.__hestia.abrirPorFases(t, n);
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        return Boolean(r && r.ok);
      }, { t: texto, n: `${nomeCena}.hestia.json` });
      if (!ok) throw new Error(`Falha ao abrir ${nomeCena}`);
      const plantaMs = Date.now() - t0;
      const preparoMs = await esperarPreparo(page, 120000);
      return { plantaMs, preparoMs: plantaMs + preparoMs };
    });
    await page.evaluate(() => {
      window.__hestia.useUi.setState({ tela: 'editor', view: 'plan', liberarEdicao: true });
      window.__hestia.editor.zoomExtents();
    });
    await esperarAssentar(page, 200, 10000);
    const rssAbrir = rssArvoreMB(browserPid);
    if (opts.capturar && nomeCena === 'media') {
      await page.screenshot({ path: join(SAIDA_DIR, `planta-${opts.capturar}.png`) });
    }

    // Reabrir sem mudanca (item 1)
    const openRe = await medirQuadros(page, async () => {
      const t0 = Date.now();
      await page.evaluate(async ({ t, n }) => {
        await window.__hestia.abrirPorFases(t, n);
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      }, { t: texto, n: `${nomeCena}.hestia.json` });
      return { reMs: Date.now() - t0 };
    });
    await esperarPreparo(page, 120000);

    const info = await page.evaluate(() => {
      const p = window.__hestia.editor.project;
      const views = p.views || [];
      const sheets = p.sheets || [];
      const sec = views.find((v) => v.kind === 'section');
      const shCortes = sheets.find((s) => /corte/i.test(s.name || ''));
      const sh3d = sheets.find((s) => (s.viewports || []).some((vp) => vp.view && vp.view.kind === '3d'));
      const paredeId = Object.keys(p.elements).find((id) => p.elements[id]?.kind === 'wall');
      const idsGeo = (s) => (s?.viewports || []).filter((vp) => ['plan', 'section', '3d'].includes(vp.view?.kind)).map((vp) => vp.id);
      return {
        secId: sec?.id ?? null,
        shCortesId: shCortes?.id ?? null,
        shCortesVpIds: idsGeo(shCortes),
        sh3dId: sh3d?.id ?? null,
        sh3dVpIds: idsGeo(sh3d),
        paredeId: paredeId ?? null,
      };
    });

    // 2. Corte (1a vez e reabrir sem mudanca; apos 1 edicao roda depois das capturas limpas)
    const sec1 = info.secId ? await medirSecao(page, info.secId) : null;
    if (opts.capturar && nomeCena === 'media' && info.secId) {
      await page.screenshot({ path: join(SAIDA_DIR, `corte-${opts.capturar}.png`) });
    }
    let secRe = null;
    if (info.secId) {
      await page.evaluate(() => window.__hestia.useUi.setState({ view: 'plan' }));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
      secRe = await medirSecao(page, info.secId);
    }

    // Prancha de cortes (1a vez e reabrir sem mudanca)
    const shC1 = info.shCortesId ? await medirPrancha(page, info.shCortesId, info.shCortesVpIds) : null;
    if (opts.capturar && nomeCena === 'media' && info.shCortesId) {
      await page.screenshot({ path: join(SAIDA_DIR, `prancha-${opts.capturar}.png`) });
    }
    let shCRe = null;
    if (info.shCortesId) {
      await page.evaluate(() => window.__hestia.useUi.setState({ view: 'plan' }));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
      shCRe = await medirPrancha(page, info.shCortesId, info.shCortesVpIds);
    }

    // 3D ao vivo + RSS
    await medirQuadros(page, async () => {
      await page.evaluate(() => {
        window.__hestia.useUi.setState({ view: '3d' });
        return new Promise((res) => requestAnimationFrame(res));
      });
      await esperarAssentar(page, 600, 60000);
      return {};
    });
    const rss3d = rssArvoreMB(browserPid);
    if (opts.capturar && nomeCena === 'media') {
      await page.screenshot({ path: join(SAIDA_DIR, `3d-${opts.capturar}.png`) });
    }

    // Evidencia explicita: A-201 Cortes apos mover 1 parede, desfazer e reabrir a prancha
    if (opts.capturar && nomeCena === 'media' && info.shCortesId && info.paredeId) {
      await page.evaluate((id) => {
        const h = window.__hestia;
        h.useUi.setState({ view: 'plan' });
        h.editor.applyCommand({ type: 'transform', ids: [id], transform: { kind: 'translate', d: { x: 0.25, y: 0 } } });
        h.editor.undo();
      }, info.paredeId);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
      await medirPrancha(page, info.shCortesId, info.shCortesVpIds);
      const counts = await page.evaluate((ids) => ids.map((id) => Number(document.querySelector(`[data-vp-layer="${id}"]`)?.getAttribute('data-vp-paths') || '0')), info.shCortesVpIds);
      if (counts.some((c) => c <= 0)) throw new Error(`A-201 com vista vazia apos editar/desfazer: ${JSON.stringify(counts)}`);
      await page.screenshot({ path: join(SAIDA_DIR, 'prancha-apos-editar-desfazer.png') });
    }

    // 3. Prancha c/ 3D (1a vez e reabrir sem mudanca)
    const sh3d1 = info.sh3dId ? await medirPrancha(page, info.sh3dId, info.sh3dVpIds) : null;
    let sh3dRe = null;
    let sh3dEdit = null;
    if (info.sh3dId) {
      await page.evaluate(() => window.__hestia.useUi.setState({ view: 'plan' }));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
      sh3dRe = await medirPrancha(page, info.sh3dId, info.sh3dVpIds);
    }

    // Cortes e prancha 3D apos 1 edicao (depois das capturas limpas)
    let secEdit = null;
    if (info.secId && info.paredeId) {
      await page.evaluate((id) => {
        const h = window.__hestia;
        h.useUi.setState({ view: 'plan' });
        h.editor.applyCommand({ type: 'transform', ids: [id], transform: { kind: 'translate', d: { x: 0.2, y: 0 } } });
      }, info.paredeId);
      secEdit = await medirSecao(page, info.secId);
      await page.evaluate(() => window.__hestia.editor.undo());
    }
    if (info.sh3dId && info.paredeId) {
      await page.evaluate((id) => {
        const h = window.__hestia;
        h.useUi.setState({ view: 'plan' });
        h.editor.applyCommand({ type: 'transform', ids: [id], transform: { kind: 'translate', d: { x: 0.2, y: 0 } } });
      }, info.paredeId);
      sh3dEdit = await medirPrancha(page, info.sh3dId, info.sh3dVpIds);
      await page.evaluate(() => window.__hestia.editor.undo());
    }

    // 4. Edicoes na planta
    await page.evaluate(() => window.__hestia.useUi.setState({ view: 'plan' }));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const editRes = info.paredeId ? await medirEdicoes(page, info.paredeId, opts.reps) : null;

    // 5. Trocar so a aparencia
    const apar = await page.evaluate(async (reps) => {
      const h = window.__hestia;
      const tempos = [];
      for (let i = 0; i < reps; i++) {
        const t0 = performance.now();
        h.editor.applyCommand({ type: 'setDisciplineProfile', discipline: 'arquitetura', tones: { wall: i % 2 === 0 ? 'halftone' : 'normal' } });
        await new Promise((r) => requestAnimationFrame(r));
        tempos.push(performance.now() - t0);
      }
      return tempos;
    }, opts.reps);

    // 5x abrir/fechar em muito-grande
    let rssCiclos = null;
    if (nomeCena === 'muito-grande') {
      rssCiclos = [];
      for (let i = 0; i < 5; i++) {
        await page.evaluate(async ({ t, n }) => {
          await window.__hestia.abrirPorFases(t, n);
        }, { t: texto, n: `ciclo-${i}.hestia.json` });
        await esperarPreparo(page, 120000);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        rssCiclos.push(rssArvoreMB(browserPid));
      }
    }

    const lEnd = load1();
    const row = (item, metaMs, medidoMs, piorMs, l = lEnd) => ({ item, metaMs, medidoMs: r1(medidoMs), piorQuadroMs: r1(piorMs), load1: l });
    const linhas = [
      row(`${nomeCena}: 1. Abrir planta utilizável`, 2000 * f, open.plantaMs, open.maxF, l0),
      row(`${nomeCena}: 1. Preparo total 2º plano`, 8000 * f, open.preparoMs, open.maxL, l0),
      row(`${nomeCena}: 1. Reabrir sem mudança`, 2000 * f, openRe.reMs, openRe.maxF, l0),
    ];
    if (sec1) linhas.push(row(`${nomeCena}: 2. Corte 1ª vez (vis ${r1(sec1.visMs)} / total)`, 1000 * f, sec1.totalMs, sec1.maxF));
    if (secRe) linhas.push(row(`${nomeCena}: 2. Corte reabrir sem mudança (vis ${r1(secRe.visMs)})`, 100 * f, secRe.totalMs, secRe.maxF));
    if (secEdit) linhas.push(row(`${nomeCena}: 2. Corte após 1 edição (vis ${r1(secEdit.visMs)})`, 300 * f, secEdit.totalMs, secEdit.maxF));
    if (shC1) linhas.push(row(`${nomeCena}: 2. Prancha de cortes 1ª vez (vis ${r1(shC1.visMs)})`, 3000 * f, shC1.totalMs, shC1.maxF));
    if (shCRe) linhas.push(row(`${nomeCena}: 2. Prancha de cortes reabrir (vis ${r1(shCRe.visMs)})`, 200 * f, shCRe.totalMs, shCRe.maxF));
    if (sh3d1) linhas.push(row(`${nomeCena}: 3. Prancha c/ 3D 1ª vez (vis ${r1(sh3d1.visMs)})`, 3000 * f, sh3d1.totalMs, sh3d1.maxF));
    if (sh3dRe) linhas.push(row(`${nomeCena}: 3. Prancha c/ 3D reabrir (vis ${r1(sh3dRe.visMs)})`, 200 * f, sh3dRe.totalMs, sh3dRe.maxF));
    if (sh3dEdit) linhas.push(row(`${nomeCena}: 3. Prancha c/ 3D após 1 edição (vis ${r1(sh3dEdit.visMs)})`, 1000 * f, sh3dEdit.totalMs, sh3dEdit.maxF));
    if (editRes) {
      linhas.push(row(`${nomeCena}: 4. Inserir 1 parede (mediana ${opts.reps}x)`, 100 * f, mediana(editRes.inserir), Math.max(...editRes.inserir)));
      linhas.push(row(`${nomeCena}: 4. Mover 1 parede (mediana ${opts.reps}x)`, 100 * f, mediana(editRes.mover), Math.max(...editRes.mover)));
      linhas.push(row(`${nomeCena}: 4. Girar 1 parede (mediana ${opts.reps}x)`, 100 * f, mediana(editRes.girar), Math.max(...editRes.girar)));
      linhas.push(row(`${nomeCena}: 4. Apagar 1 parede`, 100 * f, editRes.apagarMs, editRes.apagarMs));
      linhas.push(row(`${nomeCena}: 4. Desfazer (mediana ${opts.reps}x)`, 100 * f, mediana(editRes.desfazer), Math.max(...editRes.desfazer)));
      linhas.push(row(`${nomeCena}: 4. Refazer (mediana ${opts.reps}x)`, 100 * f, mediana(editRes.refazer), Math.max(...editRes.refazer)));
    }
    linhas.push(row(`${nomeCena}: 5. Trocar só aparência (mediana ${opts.reps}x)`, 50 * f, mediana(apar), Math.max(...apar)));

    return {
      cena: nomeCena,
      rssAbrirMB: rssAbrir,
      rss3dMB: rss3d,
      rssCiclosMB: rssCiclos,
      heapPosAbrirMB: open.memMB,
      erros: errors.length,
      linhas: linhas.map((l) => ({ ...l, status: avaliar(l.medidoMs, l.metaMs) })),
    };
  } finally {
    await page.close();
  }
}

async function main() {
  mkdirSync(SAIDA_DIR, { recursive: true });
  const { server, url } = await startStaticServer(DIST_DIR);
  const exe = existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const browserPid = typeof browser.process === 'function' ? (browser.process()?.pid ?? 0) : process.pid;
  const resultados = [];
  try {
    if (SOAK_MIN > 0) {
      const commitSoak = COMMIT_OPT || execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: RAIZ, encoding: 'utf8' }).trim();
      await executarSoak(browser, url, CENAS['muito-grande'], SOAK_MIN, SAIDA_DIR, browserPid, {
        commit: commitSoak,
        snapshotMins: SNAPSHOT_MINS,
        manterHistorico: MANTER_HISTORICO,
      });
      return;
    }
    const alvos = CENA_OPT === 'todas' ? Object.entries(CENAS) : [[CENA_OPT, CENAS[CENA_OPT]]];
    for (const [nome, arq] of alvos) {
      if (!arq || !existsSync(arq)) continue;
      resultados.push(await executarCena(browser, browserPid, url, nome, arq, { reps: REPS, capturar: CAPTURAR }));
    }
    const commit = COMMIT_OPT || execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: RAIZ, encoding: 'utf8' }).trim();
    const md = [
      `# Medição gargalos.mjs — commit \`${commit}\``,
      '',
      '| Item | Meta (ms) | Medido (ms) | Pior (ms) | load1 | Status |',
      '|---|---:|---:|---:|---:|---|',
    ];
    for (const r of resultados) {
      for (const l of r.linhas) {
        md.push(`| ${l.item} | ${l.metaMs} | ${l.medidoMs} | ${l.piorQuadroMs} | ${l.load1.toFixed(2)} | ${l.status} |`);
      }
      md.push(`| ${r.cena}: Memória RSS abrir / 3D / Heap (árvore PID) | 4096 MB | ${r.rssAbrirMB} / ${r.rss3dMB} / ${r.heapPosAbrirMB} MB | — | — | ${r.rss3dMB <= 4096 ? 'PASSOU' : 'NÃO PASSOU'} |`);
      if (r.rssCiclosMB?.length) {
        md.push(`| ${r.cena}: RSS 5× abrir/fechar (MB) | estável | ${r.rssCiclosMB.join(' / ')} | — | — | ${Math.max(...r.rssCiclosMB) <= 4096 ? 'PASSOU' : 'NÃO PASSOU'} |`);
      }
    }
    writeFileSync(join(SAIDA_DIR, 'gargalos.md'), md.join('\n') + '\n');
    writeFileSync(join(SAIDA_DIR, 'gargalos.json'), JSON.stringify({ commit, resultados }, null, 2));
    console.log(md.join('\n'));
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
