// Medição de desempenho do MEP (fase 5, P1/P2) em Chrome real, num projeto de teste gerado por programa (mep-perf-cenario.mjs):
// 4 pavimentos, ~500 tubos de esgoto e água fria com conexões automáticas, eletrodutos com quadro, caixas e circuitos.
// Mede, por interação, p50/p95 de REPS repetições: colocar tubo (2º clique), mover o mouse com Tubo e Eletroduto ativos (com e sem
// ponto inicial), selecionar, trocar planta <-> corte <-> elevação <-> 3D, trocar de pavimento, Verificar rede e Navegador de sistemas.
// Cada medida tem `sync` (JS do próprio evento) e `total` (do gesto até o desenho estabilizar: três quadros seguidos sem engasgo).
// Com PERFIL=1 grava o perfil de CPU (CDP Profiler) das interações e a tabela de funções por custo próprio e por responsável.
//
// Uso:  CHROME_PATH=/usr/bin/google-chrome APP='http://127.0.0.1:5311/?debug=1' node tests/e2e/mep-perf.mjs
// Variáveis: REPS (padrão 15), SO (lista de medidas, separada por vírgula), PERFIL=1, CENARIO (JSON salvo do projeto; se não existir é
//   gerado e gravado), PAVIMENTOS/ESGOTO/AGUA/CAIXAS (tamanho do cenário), ROTULO (nome do arquivo), SAVE=1 (grava em
//   scripts/perf-baselines/mep-<pav>pav-<rotulo>.json).
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CHROME_ARGS, chromeExecutable } from './helpers.mjs';
import { montarCenario, instalarAjudantes } from './mep-perf-cenario.mjs';

const APP = process.env.APP ?? 'http://127.0.0.1:5311/?debug=1';
const REPS = Number(process.env.REPS ?? 15);
const SO = process.env.SO ? process.env.SO.split(',') : null;
const PERFIL = process.env.PERFIL === '1';
const PAV = Number(process.env.PAVIMENTOS ?? 4);
const TAM = { pavimentos: PAV, filasEsgoto: Number(process.env.ESGOTO ?? 3), filasAgua: Number(process.env.AGUA ?? 2), caixas: Number(process.env.CAIXAS ?? 6) };
const CENARIO = process.env.CENARIO ?? path.resolve('test-results/mep-perf/cenario-' + PAV + 'pav.json');
const ROTULO = process.env.ROTULO ?? 'medida';
const exe = chromeExecutable() ?? process.env.CHROME_PATH;
const round = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);
const pct = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN; };
const resumo = (xs) => ({ n: xs.length, p50: round(pct(xs, 0.5)), p95: round(pct(xs, 0.95)), max: round(Math.max(...xs)) });

const browser = await chromium.launch({ executablePath: exe, args: CHROME_ARGS });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } });
const page = await ctx.newPage();
const erros = [];
page.on('pageerror', (e) => erros.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/status of 404|Failed to load resource/.test(m.text())) erros.push(m.text().slice(0, 200)); });
await page.goto(APP);
await page.waitForFunction(() => window.__hestia, null, { timeout: 180_000 });
await page.getByRole('button', { name: /Novo projeto/ }).first().click();
await page.waitForSelector('.canvas-wrap canvas', { timeout: 180_000 });
await page.waitForTimeout(1500);

// ---------- cenário ----------
let geracao = null;
if (process.env.GERAR !== '1' && existsSync(CENARIO)) {
  const texto = readFileSync(CENARIO, 'utf8');
  await instalarAjudantes(page);
  await page.evaluate((t) => { const { editor, model } = window.__hestia; editor.load(model.migrateProject(JSON.parse(t)), 'mep.hestia.json'); }, texto);
  await page.waitForTimeout(1500);
  await instalarAjudantes(page);
} else {
  geracao = await montarCenario(page, TAM);
  mkdirSync(path.dirname(CENARIO), { recursive: true });
  writeFileSync(CENARIO, await page.evaluate(() => JSON.stringify(window.__hestia.editor.project)));
  console.log('cenário gerado em', Math.round(geracao.segundos), 's:', JSON.stringify(geracao.contagem));
}
const contagem = await page.evaluate(() => window.__mp.contar());
console.log('cenário:', JSON.stringify(contagem));

// ---------- ajudantes de medida na página ----------
await page.evaluate(() => {
  const H = window.__hestia; const { editor, useUi, engine, model } = H; const mp = window.__mp;
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
  /** Espera o desenho estabilizar: 3 quadros seguidos com intervalo < 25 ms. Devolve o instante do último quadro engasgado (ou do 1º quadro). */
  const estabilizar = async (t0) => {
    let quieto = 0; let prev = t0; let ultimo = null; let n = 0;
    while (quieto < 3 && n < 900) {
      await raf(); const agora = performance.now(); const gap = agora - prev; prev = agora; n++;
      if (n === 1) ultimo = agora; // latência até o 1º quadro depois do gesto
      if (gap > 25) { quieto = 0; ultimo = agora; } else quieto++;
    }
    return ultimo - t0;
  };
  /** Mede uma ação: `sync` (a ação em si) e `total` (até estabilizar). */
  mp.medir = async (acao) => { await raf(); const t0 = performance.now(); const r = await acao(); const sync = performance.now() - t0; const total = await estabilizar(t0); return { sync, total, r }; };
  mp.estabilizar = estabilizar;
  mp.raf = raf;
  mp.esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  mp.dispatch = (tipo, x, y, extra = {}) => { const p = mp.tela(x, y); const c = document.querySelector('.canvas-wrap canvas'); c.dispatchEvent(new PointerEvent(tipo, { clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1, button: 0, buttons: tipo === 'pointerup' ? 0 : 1, isPrimary: true, ...extra })); };
  mp.nivelAtivo = () => useUi.getState().levelId;
  mp.disciplina = (d) => useUi.setState((u) => ({ minhaDisciplina: d, previewTick: u.previewTick + 1 }));
});

const R = {};
const quer = (nome) => !SO || SO.includes(nome);
const guardar = (nome, amostras) => {
  const sync = amostras.map((a) => a.sync); const total = amostras.map((a) => a.total);
  R[nome] = { sync: resumo(sync), total: resumo(total) };
  console.log(`${nome.padEnd(44)} sync p50 ${String(R[nome].sync.p50).padStart(7)} p95 ${String(R[nome].sync.p95).padStart(7)} | total p50 ${String(R[nome].total.p50).padStart(7)} p95 ${String(R[nome].total.p95).padStart(7)} (n=${amostras.length})`);
};

// ---------- perfil de CPU ----------
const cdp = PERFIL ? await ctx.newCDPSession(page) : null;
const perfis = {};
async function comPerfil(nome, fn) {
  if (!PERFIL) return fn();
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  const r = await fn();
  const { profile } = await cdp.send('Profiler.stop');
  perfis[nome] = tabelaDoPerfil(profile);
  return r;
}
function tabelaDoPerfil(profile) {
  const nos = new Map(profile.nodes.map((n) => [n.id, n]));
  const pai = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) pai.set(c, n.id);
  const chave = (n) => `${n.callFrame.functionName || '(anônima)'} ${n.callFrame.url.split('/').slice(-3).join('/').replace(/\?.*$/, '')}:${n.callFrame.lineNumber + 1}`;
  const proprio = new Map(); const inclusivo = new Map(); const chamadores = new Map();
  const dt = profile.timeDeltas;
  profile.samples.forEach((id, i) => {
    const d = (dt[i] ?? 0) / 1000;
    const n = nos.get(id);
    proprio.set(chave(n), (proprio.get(chave(n)) ?? 0) + d);
    // Responsável: a cadeia de chamadores do trecho (até 4 quadros acima), para cada função em custo próprio.
    const cadeia = []; for (let k = pai.get(id); k !== undefined && cadeia.length < 4; k = pai.get(k)) cadeia.push(nos.get(k).callFrame.functionName || '(anônima)');
    const mc = chamadores.get(chave(n)) ?? new Map(); const kc = cadeia.join(' < '); mc.set(kc, (mc.get(kc) ?? 0) + d); chamadores.set(chave(n), mc);
    const visto = new Set();
    for (let k = id; k !== undefined; k = pai.get(k)) { const kk = chave(nos.get(k)); if (visto.has(kk)) continue; visto.add(kk); inclusivo.set(kk, (inclusivo.get(kk) ?? 0) + d); }
  });
  // PERFIL_FUNC=nome: as cadeias de chamadores (até 12 quadros acima) das amostras que passam pela função, por custo.
  const cadeias = new Map();
  if (process.env.PERFIL_FUNC) {
    profile.samples.forEach((id, i) => {
      const d = (dt[i] ?? 0) / 1000; const pilha = [];
      for (let k = id; k !== undefined; k = pai.get(k)) pilha.push(nos.get(k).callFrame.functionName || '(anônima)');
      const ix = pilha.findIndex((f) => f === process.env.PERFIL_FUNC); if (ix < 0) return;
      const c = pilha.slice(ix + 1, ix + 13).join(' < '); cadeias.set(c, (cadeias.get(c) ?? 0) + d);
    });
  }
  const topo = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([f, ms]) => ({ ms: round(ms), f }));
  const total = [...proprio.values()].reduce((a, b) => a + b, 0);
  const doApp = (m) => new Map([...m.entries()].filter(([f]) => /\/(src|packages)\/|\/(model|engine|geom|render|tools|io)\/src\//.test(f) && !/react/.test(f)));
  const semOciosa = (m) => new Map([...m.entries()].filter(([f]) => !/^\(idle\)|^\(root\)|^\(program\)/.test(f)));
  const propriosTopo = topo(semOciosa(proprio), 14).map((x) => ({ ...x, chamadores: [...(chamadores.get(x.f) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, ms]) => `${round(ms)} ms: ${c}`) }));
  return { totalMs: round(total), ...(cadeias.size ? { cadeiasDe: [...cadeias.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, ms]) => `${round(ms)} ms: ${c}`) } : {}), proprio: propriosTopo, inclusivo: topo(doApp(inclusivo), 90) };
}

// ---------- 1. colocar tubo (2º clique) ----------
async function medirColocar(nome, ferramenta, opc, a, b) {
  const am = [];
  const ant = await page.evaluate(() => window.__hestia.useUi.getState().levelId);
  await page.evaluate(({ f, opc, a }) => { window.__mp.ferramenta(f, opc); window.__mp.enquadra((a[0] + 3), a[1], 40); }, { f: ferramenta, opc, a });
  await comPerfil(nome, async () => {
    for (let i = 0; i < REPS; i++) {
      const r = await page.evaluate(async ({ f, opc, a, b }) => {
        const mp = window.__mp; const { editor } = window.__hestia;
        mp.ferramenta(f, opc);
        mp.clique(a[0], a[1]);
        await mp.esperar(30); await mp.raf();
        const antes = mp.contar().componentes;
        const m = await mp.medir(() => { mp.clique(b[0], b[1]); });
        const criou = mp.contar().componentes - antes;
        mp.esc(); mp.esc();
        editor.undo();
        await mp.esperar(30);
        return { sync: m.sync, total: m.total, criou };
      }, { f: ferramenta, opc, a, b });
      if (r.criou > 0) am.push(r);
    }
  });
  await page.evaluate((n) => window.__hestia.editor.selectLevel(n), ant);
  if (am.length < REPS) console.log(`  AVISO ${nome}: só ${am.length}/${REPS} cliques criaram peça`);
  guardar(nome, am);
}

// ---------- 2. mover o mouse com a ferramenta ativa ----------
async function medirMouse(nome, ferramenta, opc, comInicio, familia) {
  const am = await comPerfil(nome, () => page.evaluate(async ({ f, opc, comInicio, familia, N }) => {
    const mp = window.__mp; const { editor } = window.__hestia;
    mp.enquadra(9, 6, 40);
    mp.ferramenta(f, { ...opc, familia });
    if (comInicio) { mp.clique(0.3, -0.8); await mp.esperar(40); }
    const out = [];
    for (let i = 0; i < N; i++) {
      const x = 0.5 + ((i * 7.31) % 17), y = -1 + ((i * 3.77) % 13);
      await mp.raf();
      const t0 = performance.now(); mp.dispatch('pointermove', x, y, { buttons: 0 }); const sync = performance.now() - t0;
      await mp.raf(); const total = performance.now() - t0;
      out.push({ sync, total, x, y });
    }
    mp.esc(); mp.esc(); editor.setTool('select');
    return out;
  }, { f: ferramenta, opc, comInicio, familia, N: REPS * 4 }));
  if (process.env.VERBOSO) console.log('  lentos:', am.filter((a) => a.sync > 50).map((a) => `${Math.round(a.sync)}@(${a.x.toFixed(1)},${a.y.toFixed(1)})`).join(' '));
  guardar(nome, am);
}

// ---------- 3. selecionar ----------
async function medirSelecionar() {
  const alvos = await page.evaluate(() => {
    const { editor } = window.__hestia; const nivel = window.__mp.nivelAtivo();
    editor.setTool('select'); window.__mp.enquadra(9, 6, 40);
    return Object.values(editor.project.elements).filter((e) => e.kind === 'component' && e.levelId === nivel && /tubo_corte/.test(e.familyId)).slice(0, 40).map((e) => [e.x, e.y]);
  });
  const am = await comPerfil('selecionar (clique em tubo)', () => page.evaluate(async ({ alvos, N }) => {
    const mp = window.__mp; const { useUi } = window.__hestia; const out = [];
    for (let i = 0; i < N; i++) {
      const [x, y] = alvos[(i * 7) % alvos.length];
      await mp.raf();
      const m = await mp.medir(() => { mp.dispatch('pointermove', x + 0.4, y, { buttons: 0 }); mp.dispatch('pointerdown', x + 0.4, y); mp.dispatch('pointerup', x + 0.4, y); });
      out.push({ sync: m.sync, total: m.total, sel: useUi.getState().selection.length });
      useUi.setState({ selection: [] });
    }
    return out;
  }, { alvos, N: REPS }));
  if (process.env.VERBOSO) console.log('  amostras:', am.map((a) => `${Math.round(a.sync)}/${a.sel}`).join(' '));
  console.log('  selecionou algo em', am.filter((a) => a.sel > 0).length, 'de', am.length);
  guardar('selecionar (clique em tubo)', am);
  const hover = await page.evaluate(async ({ alvos, N }) => {
    const mp = window.__mp; const out = [];
    for (let i = 0; i < N; i++) {
      const [x, y] = alvos[(i * 5) % alvos.length];
      await mp.raf();
      const t0 = performance.now(); mp.dispatch('pointermove', x + 0.3, y + 0.05, { buttons: 0 }); const sync = performance.now() - t0;
      await mp.raf(); out.push({ sync, total: performance.now() - t0 });
    }
    return out;
  }, { alvos, N: REPS * 4 });
  guardar('mover mouse com Selecionar (hover)', hover);
}

// ---------- 4. vistas ----------
async function prepararVistas() {
  return page.evaluate(() => {
    const { editor, model } = window.__hestia;
    const ids = {};
    const add = (nome, v) => { const id = model.newId('v'); editor.applyCommand({ type: 'addView', view: { id, name: nome, ...v } }); return id; };
    ids.corte1 = add('Corte esgoto', { kind: 'section', a: { x: -2, y: 0.9 }, b: { x: 20, y: 0.9 }, depth: 6 });
    ids.corte2 = add('Corte agua', { kind: 'section', a: { x: 4.5, y: -2 }, b: { x: 4.5, y: 14 }, depth: 8 });
    ids.elev1 = add('Elevacao sul', { kind: 'elevation', a: { x: -2, y: -4 }, b: { x: 20, y: -4 }, depth: 20 });
    ids.elev2 = add('Elevacao oeste', { kind: 'elevation', a: { x: -4, y: 14 }, b: { x: -4, y: -2 }, depth: 24 });
    return ids;
  });
}
async function medirTrocas(ids) {
  const passo = (nome, preparar, acao, volta) => async () => {
    const am = [];
    await comPerfil(nome, async () => {
      for (let i = 0; i < REPS; i++) {
        const r = await page.evaluate(async ({ preparar, acao, volta }) => {
          const mp = window.__mp; const H = window.__hestia; const { editor, useUi } = H;
          const L = (s) => new Function('H', 'mp', `const { editor, useUi } = H; return (${s});`)(H, mp);
          await L(preparar)(); await mp.esperar(120); await mp.raf();
          const m = await mp.medir(() => L(acao)());
          const v = useUi.getState().view;
          await L(volta)(); await mp.esperar(60);
          return { sync: m.sync, total: m.total, view: v };
        }, { preparar, acao, volta });
        am.push(r);
      }
    });
    guardar(nome, am);
  };
  const planta = '(async () => { editor.closeSection?.(); if (useUi.getState().view !== "plan") editor.setView("plan"); })';
  const vistas = [
    ['planta -> corte (esgoto)', planta, `(() => editor.openSection("${ids.corte1}"))`, planta],
    ['planta -> corte (transversal)', planta, `(() => editor.openSection("${ids.corte2}"))`, planta],
    ['planta -> elevação (sul)', planta, `(() => editor.openSection("${ids.elev1}"))`, planta],
    ['planta -> elevação (oeste)', planta, `(() => editor.openSection("${ids.elev2}"))`, planta],
    ['corte -> elevação', `(async () => { editor.openSection("${ids.corte1}"); })`, `(() => editor.openSection("${ids.elev1}"))`, planta],
    ['corte -> planta', `(async () => { editor.openSection("${ids.corte1}"); })`, `(() => editor.closeSection())`, planta],
    ['planta -> 3D', planta, '(() => editor.setView("3d"))', planta],
    ['3D -> planta', '(async () => { editor.setView("3d"); })', '(() => editor.setView("plan"))', planta],
  ];
  // 1ª abertura de cada vista (sem cache do corte): uma amostra, porque pode levar minutos no código sem otimização.
  for (const [rot, id] of [['corte esgoto', ids.corte1], ['corte transversal', ids.corte2], ['elevação sul', ids.elev1], ['elevação oeste', ids.elev2]]) {
    if (!quer('vistas') && !quer('primeira')) continue;
    const r = await page.evaluate(async (id) => {
      const mp = window.__mp; const { editor } = window.__hestia;
      editor.closeSection?.(); await mp.esperar(200);
      const m = await mp.medir(() => editor.openSection(id));
      editor.closeSection(); await mp.esperar(100);
      return { sync: m.sync, total: m.total };
    }, id);
    guardar(`1ª abertura: ${rot}`, [r]);
  }
  for (const [nome, p, a, v] of vistas) {
    if (!quer('vistas') && !(quer('3d') && /3D/.test(nome))) continue;
    // aquece uma vez (primeira abertura de cada vista paga o cálculo; é medida à parte: ver "1ª abertura")
    await passo(nome, p, a, v)();
  }
}
// ---------- 5. trocar de pavimento ----------
async function medirPavimento() {
  const niveis = await page.evaluate(() => window.__hestia.editor.project.levels.map((l) => l.id));
  const am = [];
  await comPerfil('trocar de pavimento', async () => {
    for (let i = 0; i < REPS; i++) {
      const alvo = niveis[(i + 1) % niveis.length];
      const r = await page.evaluate(async (alvo) => {
        const mp = window.__mp; const { editor } = window.__hestia;
        await mp.esperar(80);
        const m = await mp.medir(() => editor.selectLevel(alvo));
        return { sync: m.sync, total: m.total };
      }, alvo);
      am.push(r);
    }
  });
  guardar('trocar de pavimento (planta)', am);
}

// ---------- 6. Verificar rede e Navegador de sistemas ----------
async function medirRede() {
  const am = []; const cru = [];
  await comPerfil('Verificar rede', async () => {
    for (let i = 0; i < REPS; i++) {
      const r = await page.evaluate(async () => {
        const mp = window.__mp; const { useUi, engine, editor } = window.__hestia;
        await mp.esperar(120);
        const t0 = performance.now(); const d = engine.diagnosticarRede(editor.project); const direto = performance.now() - t0;
        const m = await mp.medir(() => useUi.setState({ dialog: 'redeDiagnostico', dialogArg: null }));
        const itens = document.querySelectorAll('[role="dialog"] li, [role="dialog"] tr').length;
        useUi.setState({ dialog: null }); await mp.esperar(80);
        return { sync: m.sync, total: m.total, direto, avisos: d.length, itens };
      });
      am.push(r); cru.push(r.direto);
    }
  });
  console.log('  avisos:', am[0]?.avisos, 'itens no diálogo:', am[0]?.itens);
  guardar('Verificar rede (abrir o painel)', am);
  guardar('Verificar rede (só diagnosticarRede)', cru.map((x) => ({ sync: x, total: x })));
}
async function medirSistemas() {
  const am = []; const cru = [];
  await comPerfil('Navegador de sistemas', async () => {
    for (let i = 0; i < REPS; i++) {
      const r = await page.evaluate(async () => {
        const mp = window.__mp; const { useUi, engine, editor } = window.__hestia;
        await mp.esperar(120);
        let direto = NaN;
        if (engine.arvoreSistemas) { const t0 = performance.now(); engine.arvoreSistemas(editor.project); direto = performance.now() - t0; }
        const m = await mp.medir(() => useUi.setState({ dialog: 'sistemas', dialogArg: null }));
        const linhas = document.querySelectorAll('.sis-rotulo').length;
        useUi.setState({ dialog: null }); await mp.esperar(80);
        return { sync: m.sync, total: m.total, direto, linhas };
      });
      am.push(r); cru.push(r.direto);
    }
  });
  console.log('  linhas da árvore:', am[0]?.linhas);
  guardar('Navegador de sistemas (abrir)', am);
  if (cru.every(Number.isFinite)) guardar('Navegador de sistemas (só árvore)', cru.map((x) => ({ sync: x, total: x })));
}

// ---------- 7. pan e zoom ----------
async function medirPanZoom() {
  for (const tipo of ['pan', 'zoom']) {
    const t = await page.evaluate(async (tipo) => {
      const { editor } = window.__hestia; const mp = window.__mp; const out = [];
      editor.setTool('select'); mp.enquadra(9, 6, 40);
      let ult = performance.now();
      for (let i = 0; i < 90; i++) {
        if (tipo === 'pan') editor.pan(i % 2 === 0 ? 14 : -14, 6); else editor.zoomWheel({ x: 700, y: 400 }, i % 2 === 0 ? -120 : 120);
        await mp.raf(); const a = performance.now(); out.push({ sync: a - ult, total: a - ult }); ult = a;
      }
      return out;
    }, tipo);
    guardar(`${tipo} (intervalo entre quadros)`, t);
  }
}

// ---------- roteiro ----------
const nivel0 = (await page.evaluate(() => window.__hestia.editor.project.levels[1]?.id ?? window.__hestia.editor.project.levels[0].id));
await page.evaluate((n) => { window.__hestia.editor.selectLevel(n); }, nivel0);
await page.waitForTimeout(800);
await page.evaluate(() => window.__mp.disciplina('hidrossanitario'));
await page.waitForTimeout(500);
if (quer('colocar')) {
  await medirColocar('colocar tubo de esgoto (2º clique, cadeia livre)', 'tubo', { dn: 100, z: 0.5, familia: 'fam_pvc_esgoto_tubo_corte' }, [2, 2.4], [5, 2.4]);
  await medirColocar('colocar tubo de água fria (2º clique)', 'tubo', { dn: 25, z: 1.2, familia: 'fam_pvc_soldavel_tubo_corte' }, [2, 9.4], [5, 9.4]);
  await page.evaluate(() => window.__mp.disciplina('eletrico'));
  await medirColocar('colocar eletroduto (2º clique)', 'eletroduto', { dn: 20, z: 1.5 }, [2, 5.2], [5, 5.2]);
  await page.evaluate(() => window.__mp.disciplina('hidrossanitario'));
  // derivação: tubo que começa no meio de um tronco existente (tê)
  await medirColocar('colocar tubo derivando de tronco (tê)', 'tubo', { dn: 50, z: 0.3, familia: 'fam_pvc_esgoto_tubo_corte' }, [7.5, 0.4], [7.5, 2.2]);
}
if (quer('mouse')) {
  await medirMouse('mover mouse com Tubo (sem início)', 'tubo', { dn: 100, z: 0.5 }, false, 'fam_pvc_esgoto_tubo_corte');
  await medirMouse('mover mouse com Tubo (com início, prévia)', 'tubo', { dn: 100, z: 0.5 }, true, 'fam_pvc_esgoto_tubo_corte');
  await page.evaluate(() => window.__mp.disciplina('eletrico'));
  await medirMouse('mover mouse com Eletroduto (sem início)', 'eletroduto', { dn: 20, z: 1.5 }, false);
  await medirMouse('mover mouse com Eletroduto (com início)', 'eletroduto', { dn: 20, z: 1.5 }, true);
  await page.evaluate(() => window.__mp.disciplina('hidrossanitario'));
}
if (quer('selecionar')) await medirSelecionar();
if (quer('pavimento')) await medirPavimento();
if (quer('vistas') || quer('3d') || quer('primeira')) { const ids = await prepararVistas(); await page.waitForTimeout(3000); await medirTrocas(ids); }
if (quer('rede')) await medirRede();
if (quer('sistemas')) await medirSistemas();
if (quer('panzoom')) await medirPanZoom();

const saida = { rotulo: ROTULO, data: new Date().toISOString().slice(0, 10), cenario: { tamanho: TAM, ...contagem }, reps: REPS, chrome: await browser.version(), resultados: R, ...(PERFIL ? { perfis } : {}), erros: erros.slice(0, 10) };
if (PERFIL) for (const [n, t] of Object.entries(perfis)) { console.log(`\n== perfil: ${n} (${t.totalMs} ms de CPU amostrada)`); for (const x of t.inclusivo.slice(0, 12)) console.log(`  ${String(x.ms).padStart(8)} ms incl  ${x.f}`); for (const x of t.proprio.slice(0, 8)) { console.log(`  ${String(x.ms).padStart(8)} ms próp  ${x.f}`); if (process.env.CHAMADORES) for (const c of x.chamadores) console.log(`              <- ${c}`); } }
if (erros.length) console.log('ERROS DA PÁGINA:', erros.slice(0, 5));
if (process.env.SAVE === '1') {
  const dest = path.resolve(`scripts/perf-baselines/mep-${PAV}pav-${ROTULO}.json`);
  writeFileSync(dest, JSON.stringify(saida, null, 2));
  console.log('gravado', dest);
} else { mkdirSync('test-results/mep-perf', { recursive: true }); writeFileSync(`test-results/mep-perf/${ROTULO}.json`, JSON.stringify(saida, null, 2)); }
await browser.close();
