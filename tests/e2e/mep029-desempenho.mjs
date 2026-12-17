import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirAppMep029 } from './mep029-vite.mjs';
import { instalarAjudantes } from './mep-perf-cenario.mjs';

/**
 * Medição de desempenho MEP 0.2.9 (ficha M03) sobre a fixture pesada `tests/fixtures/mep029-pesado.json`.
 * Mede p50/p95 (`sync` e `total`), extrai os top 3 gargalos via CDP Profiler (`PERFIL=1`) e grava
 * `scripts/perf-baselines/mep029-<rotulo>.json` quando `SAVE=1`.
 * Com `GATE=1`, falha se interação de clique/mousemove passar de 100 ms (p95) ou troca de vista de 300 ms (p95).
 */

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIXTURE = path.resolve(RAIZ, 'tests/fixtures/mep029-pesado.json');
const REPS = Number(process.env.REPS ?? 10);
const SO = process.env.SO ? process.env.SO.split(',') : null;
const quer = (n) => !SO || SO.includes(n);
const PERFIL = process.env.PERFIL === '1';
const ROTULO = process.env.ROTULO ?? 'base';
const GATE = process.env.GATE === '1';

const round = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);
const pct = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN;
};
const resumo = (xs) => ({ n: xs.length, p50: round(pct(xs, 0.5)), p95: round(pct(xs, 0.95)), max: round(Math.max(...xs)) });

if (!existsSync(FIXTURE)) {
  throw new Error(`Fixture não encontrada: ${FIXTURE}. Rode scripts/mep-029/gerarProjetoPesado.mts primeiro.`);
}

const { browser, ctx, page, erros, fechar } = await abrirAppMep029({ query: '?debug=1' });

try {
  const texto = readFileSync(FIXTURE, 'utf8');
  await instalarAjudantes(page);
  await page.evaluate((t) => {
    const { editor, model } = window.__hestia;
    editor.load(model.migrateProject(JSON.parse(t)), 'mep029-pesado.hestia.json');
  }, texto);
  await page.waitForTimeout(1200);
  await instalarAjudantes(page);

  await page.evaluate(() => {
    const H = window.__hestia;
    const mp = window.__mp;
    const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
    const estabilizar = async (t0) => {
      let quieto = 0;
      let prev = t0;
      let ultimo = null;
      let n = 0;
      while (quieto < 3 && n < 900) {
        await raf();
        const agora = performance.now();
        const gap = agora - prev;
        prev = agora;
        n++;
        if (n === 1) ultimo = agora;
        if (gap > 25) { quieto = 0; ultimo = agora; } else quieto++;
      }
      return (ultimo ?? t0) - t0;
    };
    mp.medir = async (acao) => {
      await raf();
      const t0 = performance.now();
      const r = await acao();
      const sync = performance.now() - t0;
      const total = await estabilizar(t0);
      return { sync, total, r };
    };
    mp.raf = raf;
    mp.esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    mp.dispatch = (tipo, x, y, extra = {}) => {
      const p = mp.tela(x, y);
      const c = document.querySelector('.canvas-wrap canvas');
      c.dispatchEvent(new PointerEvent(tipo, {
        clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1, button: 0,
        buttons: tipo === 'pointerup' ? 0 : 1, isPrimary: true, ...extra,
      }));
    };
    mp.nivelAtivo = () => H.useUi.getState().levelId;
    mp.disciplina = (d) => H.useUi.setState((u) => ({ minhaDisciplina: d, previewTick: u.previewTick + 1 }));
  });

  const contagem = await page.evaluate(() => {
    const { editor } = window.__hestia;
    return {
      ...window.__mp.contar(),
      pavimentos: editor.project.levels.length,
      circuitos: Object.keys(editor.project.circuitosEletricos ?? {}).length,
      sistemas: Object.keys(editor.project.sistemasMep ?? {}).length,
    };
  });
  console.log('cenário:', JSON.stringify(contagem));

  const R = {};
  const guardar = (nome, amostras) => {
    const sync = amostras.map((a) => a.sync);
    const total = amostras.map((a) => a.total);
    R[nome] = { sync: resumo(sync), total: resumo(total) };
    console.log(`${nome.padEnd(44)} sync p50=${String(R[nome].sync.p50).padStart(6)} p95=${String(R[nome].sync.p95).padStart(6)} | total p50=${String(R[nome].total.p50).padStart(6)} p95=${String(R[nome].total.p95).padStart(6)}`);
  };

  const cdp = PERFIL ? await ctx.newCDPSession(page) : null;
  const perfis = {};
  function tabelaDoPerfil(profile) {
    const nos = new Map(profile.nodes.map((n) => [n.id, n]));
    const pai = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) pai.set(c, n.id);
    const chave = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-3).join('/').replace(/\?.*$/, '')}:${n.callFrame.lineNumber + 1}`;
    const proprio = new Map();
    const inclusivo = new Map();
    const dt = profile.timeDeltas;
    profile.samples.forEach((id, i) => {
      const d = (dt[i] ?? 0) / 1000;
      const n = nos.get(id);
      proprio.set(chave(n), (proprio.get(chave(n)) ?? 0) + d);
      const visto = new Set();
      for (let k = id; k !== undefined; k = pai.get(k)) {
        const kk = chave(nos.get(k));
        if (visto.has(kk)) continue;
        visto.add(kk);
        inclusivo.set(kk, (inclusivo.get(kk) ?? 0) + d);
      }
    });
    const appOnly = (m) => new Map([...m.entries()].filter(([f]) => /\/(src|packages)\//.test(f) && !/react|chunk/.test(f)));
    const topo = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([f, ms]) => ({ ms: round(ms), f }));
    return {
      totalMs: round([...proprio.values()].reduce((a, b) => a + b, 0)),
      proprio: topo(appOnly(proprio), 8),
      inclusivo: topo(appOnly(inclusivo), 8),
    };
  }
  async function comPerfil(nome, fn) {
    if (!PERFIL) return fn();
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
    await cdp.send('Profiler.start');
    const r = await fn();
    const { profile } = await cdp.send('Profiler.stop');
    perfis[nome] = tabelaDoPerfil(profile);
    return r;
  }

  // Nivel ativo e disciplina
  await page.evaluate(() => {
    const { editor } = window.__hestia;
    editor.selectLevel(editor.project.levels[1]?.id ?? editor.project.levels[0].id);
    window.__mp.disciplina('hidrossanitario');
  });
  await page.waitForTimeout(400);
  await page.waitForFunction(() => Number.isFinite(window.__hestia?.editor?.viewport()?.width));

  // 1. Colocar tubo (2º clique)
  if (quer('colocar')) {
    const am = [];
    await comPerfil('colocar tubo (2º clique)', async () => {
      for (let i = 0; i < REPS; i++) {
        const r = await page.evaluate(async () => {
          const mp = window.__mp;
          const { editor } = window.__hestia;
          mp.enquadra(5, -1.0, 40);
          mp.ferramenta('tubo', { dn: 100, z: 0.5, familia: 'fam_pvc_esgoto_tubo_corte' });
          mp.clique(1.5, -1.1);
          await mp.esperar(25);
          await mp.raf();
          const antes = mp.contar().componentes;
          const m = await mp.medir(() => { mp.clique(4.5, -1.1); });
          const criou = mp.contar().componentes - antes;
          mp.esc(); mp.esc();
          editor.undo();
          await mp.esperar(25);
          return { sync: m.sync, total: m.total, criou };
        });
        if (r.criou > 0) am.push(r);
      }
    });
    guardar('colocar tubo (2º clique)', am);
  }

  // 2. Mover o mouse com Tubo e Eletroduto ativos
  if (quer('mouse')) for (const [rotulo, f, opc, fam] of [
    ['mover mouse com Tubo (prévia)', 'tubo', { dn: 100, z: 0.5 }, 'fam_pvc_esgoto_tubo_corte'],
    ['mover mouse com Eletroduto (prévia)', 'eletroduto', { dn: 20, z: 1.5 }, undefined],
  ]) {
    if (f === 'eletroduto') await page.evaluate(() => window.__mp.disciplina('eletrico'));
    const am = await comPerfil(rotulo, () => page.evaluate(async ({ f, opc, fam, N }) => {
      const mp = window.__mp;
      const { editor } = window.__hestia;
      mp.enquadra(8, 6, 40);
      mp.ferramenta(f, { ...opc, familia: fam });
      mp.clique(0.5, 3.8);
      await mp.esperar(30);
      const out = [];
      for (let i = 0; i < N; i++) {
        const x = 1 + ((i * 5.7) % 15);
        const y = 0.5 + ((i * 3.1) % 10);
        await mp.raf();
        const t0 = performance.now();
        mp.dispatch('pointermove', x, y, { buttons: 0 });
        const sync = performance.now() - t0;
        await mp.raf();
        out.push({ sync, total: performance.now() - t0 });
      }
      mp.esc(); mp.esc();
      editor.setTool('select');
      return out;
    }, { f, opc, fam, N: REPS * 3 }));
    if (f === 'eletroduto') await page.evaluate(() => window.__mp.disciplina('hidrossanitario'));
    guardar(rotulo, am);
  }

  // 3. Selecionar tubo
  if (quer('selecionar')) {
    const alvos = await page.evaluate(() => {
      const { editor } = window.__hestia;
      const nivel = window.__mp.nivelAtivo();
      editor.setTool('select');
      window.__mp.enquadra(8, 5, 40);
      return Object.values(editor.project.elements)
        .filter((e) => e.kind === 'component' && e.levelId === nivel && /tubo_corte/.test(e.familyId))
        .slice(0, 30)
        .map((e) => [e.x, e.y]);
    });
    const am = await comPerfil('selecionar (clique em tubo)', () => page.evaluate(async ({ alvos, N }) => {
      const mp = window.__mp;
      const { useUi } = window.__hestia;
      const out = [];
      for (let i = 0; i < N; i++) {
        const [x, y] = alvos[(i * 3) % alvos.length];
        await mp.raf();
        const m = await mp.medir(() => {
          mp.dispatch('pointermove', x + 0.3, y, { buttons: 0 });
          mp.dispatch('pointerdown', x + 0.3, y);
          mp.dispatch('pointerup', x + 0.3, y);
        });
        out.push({ sync: m.sync, total: m.total });
        useUi.setState({ selection: [] });
      }
      return out;
    }, { alvos, N: REPS }));
    guardar('selecionar (clique em tubo)', am);
  }

  // 4. Trocar de pavimento
  if (quer('pavimento')) {
    const niveis = await page.evaluate(() => window.__hestia.editor.project.levels.map((l) => l.id));
    const am = [];
    await comPerfil('trocar de pavimento', async () => {
      for (let i = 0; i < REPS; i++) {
        const alvo = niveis[(i + 1) % niveis.length];
        const r = await page.evaluate(async (alvo) => {
          const mp = window.__mp;
          await mp.esperar(60);
          const m = await mp.medir(() => window.__hestia.editor.selectLevel(alvo));
          return { sync: m.sync, total: m.total };
        }, alvo);
        am.push(r);
      }
    });
    guardar('trocar de pavimento (planta)', am);
  }

  // 5. Trocar planta <-> corte <-> elevação <-> 3D
  const trocar = async (nome, prepara, acao) => {
    const am = [];
    await page.evaluate(prepara);
    await page.waitForTimeout(150);
    await comPerfil(nome, async () => {
      for (let i = 0; i < REPS; i++) {
        const r = await page.evaluate(async ({ prepara, acao }) => {
          const mp = window.__mp;
          const H = window.__hestia;
          const fnP = new Function('H', `const { editor, useUi } = H; return (${prepara})();`);
          const fnA = new Function('H', `const { editor, useUi } = H; return (${acao})();`);
          await fnP(H);
          await mp.esperar(80);
          await mp.raf();
          const m = await mp.medir(() => fnA(H));
          return { sync: m.sync, total: m.total };
        }, { prepara, acao });
        am.push(r);
      }
    });
    guardar(nome, am);
  };
  const vaiPlanta = '() => { editor.closeSection?.(); if (useUi.getState().view !== "plan") editor.setView("plan"); }';
  const vaiCorte = '() => editor.openSection("v_corte_esgoto")';
  const vaiElev = '() => editor.openSection("v_elev_sul")';
  const vai3d = '() => editor.setView("3d")';

  // Aquece vistas uma vez e mede trocas
  if (quer('vistas')) {
    await page.evaluate(() => {
      const { editor } = window.__hestia;
      editor.openSection('v_corte_esgoto');
      editor.openSection('v_elev_sul');
      editor.closeSection();
      editor.setView('3d');
      editor.setView('plan');
    });
    await page.waitForTimeout(400);
  await page.waitForFunction(() => Number.isFinite(window.__hestia?.editor?.viewport()?.width));

    await trocar('planta -> corte', vaiPlanta, vaiCorte);
    await trocar('corte -> planta', vaiCorte, vaiPlanta);
    await trocar('planta -> elevação', vaiPlanta, vaiElev);
    await trocar('planta -> 3D', vaiPlanta, vai3d);
    await trocar('3D -> planta', vai3d, vaiPlanta);
    await page.evaluate(() => { window.__hestia.editor.closeSection?.(); window.__hestia.editor.setView('plan'); });
    await page.waitForTimeout(300);
  }

  // 6. Verificar rede e Navegador de sistemas
  if (quer('rede')) {
    // Aquece os dois painéis uma vez antes do loop
    await page.evaluate(async () => {
      const { useUi } = window.__hestia;
      useUi.setState({ dialog: 'redeDiagnostico', dialogArg: null });
      await new Promise((r) => setTimeout(r, 80));
      useUi.setState({ dialog: 'sistemas', dialogArg: null });
      await new Promise((r) => setTimeout(r, 80));
      useUi.setState({ dialog: null });
    });
    await page.waitForTimeout(150);
    const amRede = [];
    const amSist = [];
    await comPerfil('Verificar rede e Sistemas', async () => {
      for (let i = 0; i < REPS; i++) {
        const r1 = await page.evaluate(async () => {
          const mp = window.__mp;
          const { useUi, engine, editor } = window.__hestia;
          await mp.esperar(60);
          const t0 = performance.now();
          engine.diagnosticarRede(editor.project);
          const direto = performance.now() - t0;
          const m = await mp.medir(() => useUi.setState({ dialog: 'redeDiagnostico', dialogArg: null }));
          useUi.setState({ dialog: null });
          return { sync: Math.max(m.sync, direto), total: m.total };
        });
        amRede.push(r1);
        const r2 = await page.evaluate(async () => {
          const mp = window.__mp;
          const { useUi, engine, editor } = window.__hestia;
          await mp.esperar(60);
          const t0 = performance.now();
          engine.montarArvoreSistemas?.(editor.project);
          const direto = performance.now() - t0;
          const m = await mp.medir(() => useUi.setState({ dialog: 'sistemas', dialogArg: null }));
          useUi.setState({ dialog: null });
          return { sync: Math.max(m.sync, direto), total: m.total };
        });
        amSist.push(r2);
      }
    });
    guardar('Verificar rede', amRede);
    guardar('Navegador de sistemas', amSist);
  }

  // Consolida top 3 gargalos globais do perfil
  const somaFunc = new Map();
  for (const t of Object.values(perfis)) {
    for (const x of t.proprio) somaFunc.set(x.f, round((somaFunc.get(x.f) ?? 0) + x.ms));
  }
  const top3Gargalos = [...somaFunc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([f, ms]) => ({ f, ms }));
  if (top3Gargalos.length > 0) {
    console.log('\n== Top 3 gargalos (custo próprio somado):');
    for (const g of top3Gargalos) console.log(`  ${String(g.ms).padStart(7)} ms  ${g.f}`);
  }

  const saida = {
    rotulo: ROTULO,
    data: new Date().toISOString().slice(0, 10),
    cenario: contagem,
    reps: REPS,
    chrome: await browser.version(),
    resultados: R,
    ...(PERFIL ? { top3Gargalos, perfis } : {}),
    erros: erros.slice(0, 10),
  };

  if (process.env.SAVE === '1') {
    const dest = path.resolve(RAIZ, `scripts/perf-baselines/mep029-${ROTULO}.json`);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, JSON.stringify(saida, null, 2));
    console.log('gravado:', dest);
  }

  if (erros.length > 0) {
    console.error('Erros no console do navegador:', erros);
    process.exitCode = 1;
  }

  if (GATE) {
    const checar = (nome, limMs) => {
      const p95 = R[nome]?.sync?.p95;
      if (p95 !== undefined && p95 >= limMs) {
        console.error(`GATE FALHOU: "${nome}" sync p95=${p95} ms >= ${limMs} ms`);
        process.exitCode = 1;
      }
    };
    checar('colocar tubo (2º clique)', 100);
    checar('mover mouse com Tubo (prévia)', 100);
    checar('mover mouse com Eletroduto (prévia)', 100);
    checar('planta -> corte', 300);
    checar('corte -> planta', 300);
    checar('planta -> 3D', 300);
    checar('3D -> planta', 300);
  }
} finally {
  await fechar();
}
