// MANUAL — roteiro de navegador para a ficha de estresse elétrico (não roda no portão; execução pesada).
// Cena combinada de 3 pavimentos com corte e elevação abertos, vistas 2D/3D alternadas e sequência de pan/zoom:
// mede o tempo de planejar cada quadro (2D, corte, elevação e alternância 3D) e confere se o cache evita refazer.
// Uso (manual): node tests/e2e/elet-estresse-vistas.mjs
import { abrirAppMep029 } from './mep029-vite.mjs';
import { instalarAjudantes } from './mep-perf-cenario.mjs';
import { makeReporter } from './helpers.mjs';

const rep = makeReporter();
const { page, fechar, erros } = await abrirAppMep029({ query: '?debug=1', width: 1440, height: 860 });

const ORCAMENTO_VISTA = 40;

try {
  await rep.step('1. monta a cena combinada, o corte e a elevação', async () => {
    await instalarAjudantes(page);
    await page.evaluate(() => {
      const { editor, model } = window.__hestia;
      const s = editor.store;
      for (const [id, elevation] of [['lv_0', 0], ['lv_1', 3.2], ['lv_2', 6.4]]) s.exec({ type: 'upsertLevel', level: model.makeLevel({ id, name: `Pavimento ${id.slice(-1) + 1}`, elevation }) });
      const pontos = ['fam_tomada_2p_t', 'fam_tomada_piso', 'fam_interruptor_simples', 'fam_interruptor_paralelo', 'fam_interruptor_tomada', 'fam_tomada_tv', 'fam_tomada_dados', 'fam_tomada_telefone', 'fam_botao_campainha_parede', 'fam_campainha', 'fam_minuteria', 'fam_saida_som_teto'];
      const luminarias = ['fam_luminaria_plafon_redondo', 'fam_luminaria_painel_led_quadrado', 'fam_luminaria_spot_embutido', 'fam_luminaria_spot_trilho', 'fam_luminaria_pendente', 'fam_luminaria_arandela'];
      const caixas = ['fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem', 'fam_caixa_passagem_piso'];
      const preventivo = ['fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_placa_saida', 'fam_inc_placa_extintor', 'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura', 'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho'];
      const todas = [...new Set([...pontos, ...luminarias, ...caixas, ...preventivo, 'fam_eletroduto_rigido', 'fam_eletrocalha_reta', 'fam_eletroduto_curva90', 'fam_eletrocalha_curva', 'fam_quadro_distribuicao_eletrico'])];
      for (const id of todas) {
        if (editor.project.componentFamilies?.[id]) continue;
        const f = model.familiaDaBiblioteca(id);
        if (f) s.exec({ type: 'upsertFamily', family: structuredClone(f) });
      }
      const modulos = Array.from({ length: 54 }, (_, i) => ({ id: `m${i + 1}`, tipo: i === 0 ? 'GERAL' : '1P', polos: i === 0 ? 3 : 1, corrente: i === 0 ? 63 : 16 }));
      let order = 100;
      const add = (id, familyId, i, extra = {}) => {
        const f = editor.project.componentFamilies[familyId];
        const k = Math.floor(i / 3);
        s.exec({
          type: 'addComponent',
          component: {
            id, kind: 'component', familyId, typeId: f?.tipoPadrao ?? f?.tipos?.[0]?.id ?? null, levelId: `lv_${i % 3}`,
            order: order++, x: 1 + (k % 32) * 2, y: 1 + (Math.floor(k / 32) % 24) * 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
          },
        });
      };
      for (let i = 0; i < 500; i++) add(`p${i}`, pontos[i % pontos.length], i);
      if (editor.project.componentFamilies.fam_quadro_distribuicao_eletrico) {
        for (let i = 0; i < 100; i++) add(`q${i}`, 'fam_quadro_distribuicao_eletrico', i, { typeId: 'dn20', modulos, values: { modulosDIN: 54, montagem: 'embutir', mostrarInterior: i === 0, anguloPorta: i === 0 ? 90 : 0 } });
      }
      for (let i = 0; i < 300; i++) add(`l${i}`, luminarias[i % luminarias.length], i);
      for (let i = 0; i < 200; i++) add(`x${i}`, caixas[i % caixas.length], i);
      for (let i = 0; i < 375; i++) {
        const familyId = i % 2 === 0 ? 'fam_eletroduto_rigido' : 'fam_eletrocalha_reta';
        add(`e${i}`, familyId, i, { inclinacao: [Math.PI / 2, 0], values: { L: i < 250 ? 3000 : 2000, DN: familyId === 'fam_eletroduto_rigido' ? 20 : 100 } });
      }
      for (let i = 0; i < 75; i++) add(`ec${i}`, i % 2 === 0 ? 'fam_eletroduto_curva90' : 'fam_eletrocalha_curva', 375 + i, { inclinacao: [Math.PI / 2, 0] });
      for (let i = 0; i < 300; i++) add(`v${i}`, preventivo[i % preventivo.length], i);
      for (const nivel of ['lv_0', 'lv_1', 'lv_2']) {
        const a = [{ x: -2, y: -2 }, { x: 72, y: -2 }, { x: 72, y: 56 }, { x: -2, y: 56 }];
        for (let i = 0; i < 4; i++) s.exec({ type: 'addWall', wall: model.makeWall({ id: `w_${nivel}_${i}`, typeId: 'wt_alv14', levelId: nivel, a: a[i], b: a[(i + 1) % 4] }) });
      }
      s.exec({ type: 'addView', view: { id: 'corte_est', name: 'Corte elétrico', kind: 'section', a: { x: 32, y: -4 }, b: { x: 32, y: 60 }, depth: 120 } });
      s.exec({ type: 'addView', view: { id: 'elev_est', name: 'Elevação elétrica', kind: 'elevation', a: { x: -6, y: -6 }, b: { x: 78, y: -6 }, depth: 140 } });
      editor.selectLevel('lv_0');
      editor.setViewport({ ...editor.viewport(), cx: 32, cy: 25, zoom: 50 });
    });
    await page.waitForTimeout(500);
  });

  await rep.step('2. pan/zoom na planta, no corte e na elevação: quadros quentes < 40 ms', async () => {
    await page.evaluate(() => window.__hestia.editor.setTool('select'));
    const res = await page.evaluate(async ({ orcamento }) => {
      const { editor } = window.__hestia;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
      const medir = async (fn) => {
        await raf();
        const t0 = performance.now();
        await fn();
        const sync = performance.now() - t0;
        await raf(); await raf();
        return { sync, total: performance.now() - t0 };
      };
      const mediana = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };
      const passo = (i) => {
        const v = editor.viewport();
        return { ...v, cx: 32 + ((i % 5) - 2) * 0.8, cy: 25 + ((i % 4) - 1.5) * 0.6, zoom: 50 + (i % 3) * 0.2 };
      };
      // Aquece um quadro de cada vista.
      await medir(() => editor.setViewport(passo(0)));
      const planta = [];
      for (let i = 0; i < 10; i++) planta.push(await medir(() => editor.setViewport(passo(i))));
      const esperar = async (id) => { for (let g = 0; g < 600; g++) { await raf(); if (editor.sectionFresh(id)) return; await new Promise((r) => setTimeout(r, 10)); } };
      editor.openSection('corte_est');
      await esperar('corte_est');
      await medir(() => editor.setViewport(passo(0)));
      const corte = [];
      for (let i = 0; i < 10; i++) corte.push(await medir(() => editor.setViewport(passo(i))));
      editor.openSection('elev_est');
      await esperar('elev_est');
      await medir(() => editor.setViewport(passo(0)));
      const elev = [];
      for (let i = 0; i < 10; i++) elev.push(await medir(() => editor.setViewport(passo(i))));
      editor.closeSection();
      return {
        planta: { sync: mediana(planta.map((x) => x.sync)), total: mediana(planta.map((x) => x.total)) },
        corte: { sync: mediana(corte.map((x) => x.sync)), total: mediana(corte.map((x) => x.total)) },
        elev: { sync: mediana(elev.map((x) => x.sync)), total: mediana(elev.map((x) => x.total)) },
        orcamento,
      };
    }, { orcamento: ORCAMENTO_VISTA });
    for (const [nome, r] of [['planta', res.planta], ['corte', res.corte], ['elevação', res.elev]]) {
      console.log(`  ${nome.padEnd(10)} sync=${r.sync.toFixed(2)} ms total=${r.total.toFixed(2)} ms (orçamento ${res.orcamento} ms)`);
      rep.check(`${nome}: quadro quente < ${res.orcamento} ms`, r.sync < res.orcamento, `${r.sync.toFixed(2)} ms`);
    }
  });

  await rep.step('3. alternância 2D/3D e troca de nível', async () => {
    const res = await page.evaluate(async () => {
      const { editor, useUi } = window.__hestia;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
      const medir = async (fn) => {
        await raf();
        const t0 = performance.now();
        fn();
        const sync = performance.now() - t0;
        await raf(); await raf();
        return { sync, total: performance.now() - t0 };
      };
      const mediana = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };
      const alternancia = [];
      await medir(() => { editor.setView('3d'); useUi.setState({ openViews: useUi.getState().openViews }); });
      for (let i = 0; i < 6; i++) {
        alternancia.push(await medir(() => editor.setView('3d')));
        alternancia.push(await medir(() => { editor.setView('plan'); editor.setViewport({ ...editor.viewport(), cx: 32 + i * 0.4, cy: 25, zoom: 50 }); }));
      }
      const niveis = [];
      await medir(() => editor.selectLevel('lv_0'));
      for (let i = 0; i < 6; i++) niveis.push(await medir(() => editor.selectLevel(`lv_${i % 3}`)));
      return {
        alterna: { sync: mediana(alternancia.map((x) => x.sync)), total: mediana(alternancia.map((x) => x.total)) },
        niveis: { sync: mediana(niveis.map((x) => x.sync)), total: mediana(niveis.map((x) => x.total)) },
      };
    });
    console.log(`  2D/3D      sync=${res.alterna.sync.toFixed(2)} ms total=${res.alterna.total.toFixed(2)} ms`);
    console.log(`  níveis     sync=${res.niveis.sync.toFixed(2)} ms total=${res.niveis.total.toFixed(2)} ms`);
    rep.check('alternância 2D/3D respondeu', Number.isFinite(res.alterna.total), `${res.alterna.total.toFixed(2)} ms`);
    rep.check('troca de nível respondeu', Number.isFinite(res.niveis.total), `${res.niveis.total.toFixed(2)} ms`);
  });

  await rep.step('4. sem erros de página', async () => {
    rep.check('0 erros no navegador', erros.length === 0, erros.join(' | ').slice(0, 300));
  });
} finally {
  await fechar();
}

rep.summary();
if (rep.steps.some((s) => s.status !== 'PASS')) process.exit(1);
