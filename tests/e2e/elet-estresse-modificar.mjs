// MANUAL — roteiro de navegador para a ficha de estresse elétrico (não roda no portão; execução pesada).
// Cena combinada de 3 pavimentos (500 pontos mistos, 100 quadros de 54 módulos, 300 luminárias, 200 caixas,
// 1.000 m de eletroduto/eletrocalha com curvas e 300 itens do preventivo) e medida, em milissegundos de CPU do
// gesto, das ferramentas do Modificar, da seleção de 500 e do desfazer/refazer.
// Uso (manual): node tests/e2e/elet-estresse-modificar.mjs
// Opcional: APP='http://127.0.0.1:5311/?debug=1' (sem APP, sobe o servidor local como os outros roteiros).
import { abrirAppMep029 } from './mep029-vite.mjs';
import { instalarAjudantes } from './mep-perf-cenario.mjs';
import { makeReporter } from './helpers.mjs';

const rep = makeReporter();
const { page, fechar, erros } = await abrirAppMep029({ query: '?debug=1', width: 1440, height: 860 });

const orcamentoFerramenta = 250;
const orcamentoSelecao = 100;

try {
  await rep.step('1. monta a cena combinada nos 3 pavimentos', async () => {
    await instalarAjudantes(page);
    const contagem = await page.evaluate(() => {
      const { editor, model } = window.__hestia;
      const s = editor.store;
      for (const [id, elevation] of [['lv_0', 0], ['lv_1', 3.2], ['lv_2', 6.4]]) s.exec({ type: 'upsertLevel', level: model.makeLevel({ id, name: `Pavimento ${id.slice(-1) + 1}`, elevation }) });
      const pontos = ['fam_tomada_2p_t', 'fam_tomada_piso', 'fam_interruptor_simples', 'fam_interruptor_paralelo', 'fam_interruptor_tomada', 'fam_tomada_tv', 'fam_tomada_dados', 'fam_tomada_telefone', 'fam_botao_campainha_parede', 'fam_campainha', 'fam_minuteria', 'fam_saida_som_teto'];
      const luminarias = ['fam_luminaria_plafon_redondo', 'fam_luminaria_painel_led_quadrado', 'fam_luminaria_spot_embutido', 'fam_luminaria_spot_trilho', 'fam_luminaria_pendente', 'fam_luminaria_arandela'];
      const caixas = ['fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem', 'fam_caixa_passagem_piso'];
      const preventivo = ['fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_placa_saida', 'fam_inc_placa_extintor', 'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura', 'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho'];
      const familias = [...new Set([...pontos, ...luminarias, ...caixas, ...preventivo, 'fam_eletroduto_rigido', 'fam_eletrocalha_reta', 'fam_eletroduto_curva90', 'fam_eletrocalha_curva', model.ID_QUADRO_ELETRICO ?? 'fam_quadro_distribuicao_eletrico'])];
      for (const id of familias) {
        if (editor.project.componentFamilies?.[id]) continue;
        const f = model.familiaDaBiblioteca(id);
        if (f) s.exec({ type: 'upsertFamily', family: structuredClone(f) });
      }
      const modulos = Array.from({ length: 54 }, (_, i) => ({ id: `m${i + 1}`, tipo: i === 0 ? 'GERAL' : '1P', polos: i === 0 ? 3 : 1, corrente: i === 0 ? 63 : 16 }));
      const lv = (i) => `lv_${i % 3}`;
      const pos = (i) => { const k = Math.floor(i / 3); return { x: 1 + (k % 32) * 2, y: 1 + (Math.floor(k / 32) % 24) * 2 }; };
      let order = 100;
      const add = (id, familyId, i, extra = {}) => {
        const f = editor.project.componentFamilies[familyId];
        const c = { id, kind: 'component', familyId, typeId: f?.tipoPadrao ?? f?.tipos?.[0]?.id ?? null, levelId: lv(i), order: order++, ...pos(i), z: 0, rotation: 0, mirrored: false, mark: id, ...extra };
        s.exec({ type: 'addComponent', component: c });
      };
      for (let i = 0; i < 500; i++) add(`p${i}`, pontos[i % pontos.length], i);
      const fq = editor.project.componentFamilies.fam_quadro_distribuicao_eletrico;
      if (fq) for (let i = 0; i < 100; i++) add(`q${i}`, 'fam_quadro_distribuicao_eletrico', i, { typeId: 'dn20', modulos, values: { modulosDIN: 54, montagem: 'embutir', mostrarInterior: i === 0, anguloPorta: i === 0 ? 90 : 0 } });
      for (let i = 0; i < 300; i++) add(`l${i}`, luminarias[i % luminarias.length], i);
      for (let i = 0; i < 200; i++) add(`x${i}`, caixas[i % caixas.length], i);
      for (let i = 0; i < 375; i++) {
        const familyId = i % 2 === 0 ? 'fam_eletroduto_rigido' : 'fam_eletrocalha_reta';
        add(`e${i}`, familyId, i, { inclinacao: [Math.PI / 2, 0], values: { L: i < 250 ? 3000 : 2000, DN: familyId === 'fam_eletroduto_rigido' ? 20 : 100 } });
      }
      for (let i = 0; i < 75; i++) add(`ec${i}`, i % 2 === 0 ? 'fam_eletroduto_curva90' : 'fam_eletrocalha_curva', 375 + i, { inclinacao: [Math.PI / 2, 0] });
      for (let i = 0; i < 300; i++) add(`v${i}`, preventivo[i % preventivo.length], i);
      const ring = (nivel) => {
        const a = [{ x: -2, y: -2 }, { x: 72, y: -2 }, { x: 72, y: 56 }, { x: -2, y: 56 }];
        for (let i = 0; i < 4; i++) s.exec({ type: 'addWall', wall: model.makeWall({ id: `w_${nivel}_${i}`, typeId: 'wt_alv14', levelId: nivel, a: a[i], b: a[(i + 1) % 4] }) });
      };
      for (const nivel of ['lv_0', 'lv_1', 'lv_2']) ring(nivel);
      s.exec({ type: 'addWall', wall: model.makeWall({ id: 'w_alt', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 600, y: 3 } }) });
      const porPrefixo = (re) => Object.values(editor.project.elements).filter((e) => e.kind === 'component' && re.test(e.id)).length;
      return {
        ...window.__mp.contar(), niveis: editor.project.levels.length,
        pontos: porPrefixo(/^p\d+$/), quadros: porPrefixo(/^q\d+$/), luminarias: porPrefixo(/^l\d+$/),
        caixas: porPrefixo(/^x\d+$/), conduites: porPrefixo(/^e(?:c)?\d+$/), preventivo: porPrefixo(/^v\d+$/),
      };
    });
    console.log('  cenário:', JSON.stringify(contagem));
    rep.check('3 níveis e todas as categorias na cena', contagem.niveis === 3 && contagem.pontos === 500 && contagem.quadros === 100 && contagem.luminarias === 300 && contagem.caixas === 200 && contagem.conduites === 450 && contagem.preventivo === 300, JSON.stringify(contagem));
  });

  await rep.step('2. ferramentas do Modificar sobre os 500 pontos, com orçamento de 250 ms e sem recalcular os outros', async () => {
    const linhas = await page.evaluate(async ({ orcamentoFerramenta, orcamentoSelecao }) => {
      const { editor, useUi } = window.__hestia;
      const mp = window.__mp;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
      const medir = async (fn) => {
        await raf();
        const t0 = performance.now();
        await fn();
        return performance.now() - t0;
      };
      const sel = (ids) => useUi.setState({ selection: ids });
      const ids = Object.values(editor.store.project.elements).filter((e) => e.kind === 'component' && /^p\d+$/.test(e.id)).map((e) => e.id).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
      const vazio = () => Object.values(editor.store.project.elements).filter((e) => e.kind === 'component' && /^p\d+$/.test(e.id)).length === 500;
      const undoAte = async (v0) => { while (editor.store.version > v0) editor.undo(); await raf(); };
      const repetir = async (fn) => {
        const tempos = [];
        for (let r = 0; r < 3; r++) {
          const v0 = editor.store.version;
          sel(ids);
          const ms = await medir(fn);
          tempos.push(ms);
          await undoAte(v0);
          if (!vazio()) throw new Error('desfazer não restaurou os 500 pontos');
        }
        tempos.sort((a, b) => a - b);
        return tempos[1];
      };
      const antes = Object.values(editor.store.project.elements).filter((e) => e.kind === 'component' && !/^p\d+$/.test(e.id));
      const raiz = Object.fromEntries(antes.map((c) => [c.id, c]));
      const acoes = [
        ['mover', () => { editor.setTool('move'); mp.clique(1, 1); mp.clique(1.5, 1.5); }],
        ['copiar', () => { editor.setTool('copy'); mp.clique(1, 1); mp.clique(3, 1); mp.esc(); }],
        ['girar', () => { editor.setTool('rotate'); mp.clique(0, 0); mp.clique(1, 0); }],
        ['espelhar', () => { editor.setTool('mirror'); mp.clique(0, 0); mp.clique(0, 1); }],
        ['matriz', () => {
          useUi.setState((u) => ({ options: { ...u.options, arrayKind: 'linear', arrayCount: 2 } }));
          editor.setTool('array'); mp.clique(1, 1); mp.clique(3, 1);
        }],
        ['alinhar', () => {
          useUi.setState((u) => ({ options: { ...u.options, alignPrefer: 'eixos' } }));
          editor.setTool('align'); mp.clique(20, 3); mp.clique(1, 1);
        }],
        ['apagar', () => { editor.deleteSelection(); }],
        ['colar', () => { sel(ids); editor.copySelection(); editor.setTool('paste'); mp.clique(4, 4); }],
        ['colar em níveis', () => { sel(ids); editor.copySelection(); editor.previewPasteLevels(['lv_1'], false); editor.confirmPasteLevels(); }],
      ];
      const out = [];
      for (const [nome, fn] of acoes) {
        const ms = await repetir(async () => { await fn(); await raf(); });
        if (!vazio()) throw new Error(`ferramenta ${nome} alterou a contagem base`);
        for (const c of antes) {
          const agora = editor.store.project.elements[c.id];
          if (!agora || agora !== raiz[c.id]) {
            // O store é imutável com compartilhamento estrutural: elemento não tocado mantém a identidade.
            throw new Error(`${nome} recalculou/mexeu em ${c.id}`);
          }
        }
        out.push({ cena: 'pontos (500 mistos)', ferramenta: nome, n: 500, ms: Math.round(ms * 100) / 100, orcamentoMs: orcamentoFerramenta, aprovado: ms < orcamentoFerramenta });
      }
      // Seleção por filtro (idsByFilter via controlador) e por janela no nível 0.
      const selMs = await medir(() => { editor.selectByFilter({ kinds: ['component'], levels: ['lv_0', 'lv_1', 'lv_2'] }); });
      out.push({ cena: 'pontos (500, 3 níveis)', ferramenta: 'selecionar (filtro)', n: 500, ms: Math.round(selMs * 100) / 100, orcamentoMs: orcamentoSelecao, aprovado: selMs < orcamentoSelecao });
      const lv0 = ids.filter((id) => editor.store.project.elements[id].levelId === 'lv_0');
      sel([]);
      editor.setTool('select');
      const r = document.querySelector('.canvas-wrap canvas').getBoundingClientRect();
      const tela = (x, y) => { const v = editor.viewport(); return { x: r.left + v.width / 2 + (x - v.cx) * v.zoom, y: r.top + v.height / 2 - (y - v.cy) * v.zoom }; };
      const ev = (t, x, y) => document.querySelector('.canvas-wrap canvas').dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0, buttons: t === 'pointerup' ? 0 : 1, isPrimary: true }));
      const a = tela(-5, -5); const b = tela(45, 45);
      const janelaMs = await medir(() => { ev('pointermove', a.x, a.y); ev('pointerdown', a.x, a.y); ev('pointermove', b.x, b.y); ev('pointerup', b.x, b.y); });
      const pegos = useUi.getState().selection.filter((id) => lv0.includes(id)).length;
      out.push({ cena: 'pontos (500, 1 nível)', ferramenta: 'selecionar (janela)', n: lv0.length, ms: Math.round(janelaMs * 100) / 100, orcamentoMs: orcamentoSelecao, aprovado: janelaMs < orcamentoSelecao && pegos === lv0.length });
      return out;
    }, { orcamentoFerramenta, orcamentoSelecao });
    for (const l of linhas) {
      console.log(`  ${l.ferramenta.padEnd(18)} ${String(l.ms).padStart(7)} ms / ${l.orcamentoMs} ms ${l.aprovado ? 'ok' : 'ESTOUROU'}`);
      rep.check(`${l.cena} · ${l.ferramenta} < ${l.orcamentoMs} ms`, l.aprovado, `${l.ms} ms`);
    }
  });

  await rep.step('3. sem erros de página', async () => {
    rep.check('0 erros no navegador', erros.length === 0, erros.join(' | ').slice(0, 300));
  });
} finally {
  await fechar();
}

rep.summary();
if (rep.steps.some((s) => s.status !== 'PASS')) process.exit(1);
