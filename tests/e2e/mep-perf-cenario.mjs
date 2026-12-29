// Cenário de desempenho do MEP (fase 5, P1): projeto de teste GERADO POR PROGRAMA, com vários pavimentos, centenas de tubos de esgoto
// (Krona, DN 100 e 50) e de água fria (Krona soldável, DN 25 e 20) com as conexões automáticas da ferramenta Tubo (joelho, tê, derivação),
// eletrodutos ligando quadro e caixas e circuitos elétricos. Todo o traçado passa PELA FERRAMENTA (cliques sintéticos no canvas), então
// as conexões e as ligações são as que o usuário teria. Determinístico: nenhum sorteio.
// Usado por tests/e2e/mep-perf.mjs. Parâmetros: { pavimentos, filasEsgoto, filasAgua, caixasPorPavimento }.

/** Instala `window.__mp` na página: cliques sintéticos por coordenada de mundo, Esc, ferramenta e opções. */
export async function instalarAjudantes(page) {
  await page.evaluate(() => {
    const H = window.__hestia;
    const { editor, useUi, tools } = H;
    const canvas = () => document.querySelector('.canvas-wrap canvas');
    const tela = (x, y) => { const v = editor.viewport(); const r = canvas().getBoundingClientRect(); return { x: r.left + v.width / 2 + (x - v.cx) * v.zoom, y: r.top + v.height / 2 - (y - v.cy) * v.zoom }; };
    const ev = (t, x, y, extra = {}) => canvas().dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0, buttons: t === 'pointerup' ? 0 : 1, isPrimary: true, ...extra }));
    const mp = {
      tela,
      mover: (x, y) => { const p = tela(x, y); ev('pointermove', p.x, p.y); },
      clique: (x, y) => { const p = tela(x, y); ev('pointermove', p.x, p.y); ev('pointerdown', p.x, p.y); ev('pointerup', p.x, p.y); },
      esc: () => editor.key?.({ key: 'Escape', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, preventDefault() {}, stopPropagation() {}, target: document.body }),
      ferramenta: (id, { dn, z, familia } = {}) => {
        if (id === 'tubo') { if (dn) tools.opcoesTubo.dn = dn; if (z !== undefined) tools.opcoesTubo.z = z; if (familia) useUi.setState((u) => ({ options: { ...u.options, componentFamilyId: familia, componentTypeId: null } })); }
        if (id === 'eletroduto') { if (dn) tools.opcoesEletroduto.dn = dn; if (z !== undefined) tools.opcoesEletroduto.z = z; }
        editor.setTool(id);
      },
      enquadra: (cx, cy, zoom) => editor.setViewport({ ...editor.viewport(), cx, cy, zoom }),
      contar: () => {
        const cs = Object.values(editor.project.elements).filter((e) => e.kind === 'component');
        const por = {};
        for (const c of cs) por[c.familyId] = (por[c.familyId] ?? 0) + 1;
        return { componentes: cs.length, elementos: Object.keys(editor.project.elements).length, porFamilia: por };
      },
    };
    window.__mp = mp;
  });
}

const ESG = 'fam_pvc_esgoto_tubo_corte';
const AGUA = 'fam_pvc_soldavel_tubo_corte';

/** Traça uma fila (tronco com N trechos de 3 m e ramais em L pelo meio de cada trecho) no nível ativo; devolve o que sobrou de aviso. */
async function tracarFila(page, { familia, dnTronco, dnRamal, y0, z, sinalRamal }) {
  return page.evaluate(({ familia, dnTronco, dnRamal, y0, z, sinalRamal }) => {
    const mp = window.__mp;
    const status = [];
    const nota = () => status.push(String(window.__hestia.useUi.getState().status ?? ''));
    mp.ferramenta('tubo', { dn: dnTronco, z, familia });
    for (let k = 0; k <= 6; k++) mp.clique(k * 3, y0);
    nota();
    mp.esc(); mp.esc();
    mp.ferramenta('tubo', { dn: dnRamal, z, familia });
    for (let k = 0; k < 6; k++) {
      const x = 1.5 + 3 * k;
      mp.ferramenta('tubo', { dn: dnRamal, z, familia });
      mp.clique(x, y0);
      mp.clique(x, y0 + sinalRamal * 1.2);
      mp.clique(x + 0.9, y0 + sinalRamal * 1.2);
      nota();
      mp.esc(); mp.esc();
    }
    return status.slice(-3);
  }, { familia, dnTronco, dnRamal, y0, z, sinalRamal });
}

/**
 * Monta o cenário e devolve um resumo. Cada pavimento: 12 paredes (planta de 18 x 14 m), `filasEsgoto` filas de esgoto, `filasAgua` filas de
 * água fria e, de eletricidade, um quadro, `caixas` caixas ligadas ao quadro por eletroduto e um circuito por pavimento.
 */
export async function montarCenario(page, { pavimentos = 4, filasEsgoto = 3, filasAgua = 2, caixas = 6 } = {}) {
  await instalarAjudantes(page);
  const t0 = Date.now();
  const avisos = [];
  await page.evaluate(({ pavimentos }) => {
    const { editor, model, engine } = window.__hestia;
    for (const id of ['fam_pvc_esgoto_tubo_corte', 'fam_pvc_soldavel_tubo_corte']) void id;
    for (let i = 1; i < pavimentos; i++) editor.store.exec({ type: 'upsertLevel', level: model.makeLevel({ id: `lv_${i}`, name: `Pav. ${i}`, elevation: 3 * i }) });
  }, { pavimentos });
  const niveis = await page.evaluate(() => window.__hestia.editor.project.levels.map((l) => l.id));
  for (const nivel of niveis.slice(0, pavimentos)) {
    await page.evaluate((id) => { window.__hestia.editor.selectLevel(id); window.__mp.enquadra(9, 6, 40); }, nivel);
    await page.waitForTimeout(150);
    // esgoto: DN100 / ramais DN50; água fria: DN25 / ramais DN20. As filas ficam entre as divisórias (y livres) e em cotas distintas.
    const ys = [0.4, 4.3, 8.0, 11.2];
    for (let f = 0; f < filasEsgoto; f++) avisos.push(await tracarFila(page, { familia: ESG, dnTronco: 100, dnRamal: 50, y0: ys[f % 4] ?? 0.4, z: 0.3 + 0.02 * f, sinalRamal: 1 }));
    for (let f = 0; f < filasAgua; f++) avisos.push(await tracarFila(page, { familia: AGUA, dnTronco: 25, dnRamal: 20, y0: ys[(f + 2) % 4] + 0.6, z: 0.9 + 0.05 * f, sinalRamal: 1 }));
    await page.evaluate(() => { window.__mp.esc(); window.__hestia.editor.setTool('select'); });
    avisos.push(await tracarEletrica(page, { nivel, caixas }));
    // arquitetura (depois do traçado: as paredes não entram no snap dos cliques): contorno 18 x 14 e divisórias
    await page.evaluate((nivel) => {
      const { editor, model } = window.__hestia;
      const w = (a, b) => editor.applyCommand({ type: 'addWall', wall: model.makeWall({ id: model.newId('wall'), typeId: 'wt_conc15', levelId: nivel, a, b }) });
      const P = [[-1, -1.5], [19, -1.5], [19, 13], [-1, 13]];
      for (let i = 0; i < 4; i++) w({ x: P[i][0], y: P[i][1] }, { x: P[(i + 1) % 4][0], y: P[(i + 1) % 4][1] });
      for (const x of [6, 12]) w({ x, y: -1.5 }, { x, y: 13 });
      for (const y of [3.2, 6.8, 10]) w({ x: -1, y }, { x: 19, y });
    }, nivel);
  }
  return { niveis: niveis.slice(0, pavimentos), segundos: (Date.now() - t0) / 1000, avisos, contagem: await page.evaluate(() => window.__mp.contar()) };
}

/** Elétrica do pavimento ativo: quadro, `caixas` caixas em linha ligadas por eletroduto (do quadro à primeira e de caixa em caixa), tomadas e 2 circuitos. */
export async function tracarEletrica(page, { nivel, caixas = 6 }) {
  const prep = await page.evaluate(({ nivel, caixas }) => {
    const H = window.__hestia; const { editor, model, engine } = H; const mp = window.__mp;
    for (const id of ['fam_quadro_distribuicao_eletrico', 'fam_krona_eletrica_caixa_4x4', 'fam_krona_eletrica_tubo_corte', 'fam_krona_eletrica_curva90', 'fam_krona_eletrica_luva', 'fam_tomada_2p_t']) {
      if (!editor.project.componentFamilies?.[id]) editor.store.exec({ type: 'upsertFamily', family: model.familiaDaBiblioteca(id) });
    }
    const comp = (id, familyId, x, y, z) => ({ id, kind: 'component', familyId, typeId: null, levelId: nivel, order: 0, x, y, z, rotation: 0, mirrored: false, mark: '' });
    const qd = `qd_${nivel}`;
    const Y = 11.6;
    editor.store.transaction('eletrica', () => {
      editor.store.exec({ type: 'addComponent', component: comp(qd, 'fam_quadro_distribuicao_eletrico', 0.6, Y - 0.06, 1.5) });
      for (let i = 0; i < caixas; i++) {
        editor.store.exec({ type: 'addComponent', component: comp(`cx_${nivel}_${i}`, 'fam_krona_eletrica_caixa_4x4', 2.6 + 2.7 * i, Y - 0.0235, 1.9445) });
        editor.store.exec({ type: 'addComponent', component: comp(`to_${nivel}_${i}`, 'fam_tomada_2p_t', 2.6 + 2.7 * i, Y + 0.6, 0.3) });
      }
    });
    const p = editor.project;
    const porta = (id, lid) => { const rc = engine.resolverComponente(p, p.elements[id]); const l = (rc.ligacoes ?? []).find((q) => q.id === lid); return engine.ligacaoNoMundo(l, p.elements[id]).posicaoMundo; };
    const pares = [[porta(qd, 'a'), porta(`cx_${nivel}_0`, 'c')]];
    for (let i = 0; i + 1 < caixas; i++) pares.push([porta(`cx_${nivel}_${i}`, 'd'), porta(`cx_${nivel}_${i + 1}`, 'c')]);
    return { pares, qd };
  }, { nivel, caixas });
  const falhas = [];
  for (const [a, b] of prep.pares) {
    const r = await page.evaluate(([a, b]) => {
      const mp = window.__mp; const H = window.__hestia;
      const antes = mp.contar().componentes;
      mp.enquadra(9, 11, 40);
      mp.ferramenta('eletroduto', { dn: 20, z: a[2] });
      mp.clique(a[0], a[1]); mp.clique(b[0], b[1]);
      const st = String(H.useUi.getState().status ?? '');
      mp.esc(); mp.esc();
      return { novos: mp.contar().componentes - antes, st };
    }, [a, b]);
    if (r.novos < 1) falhas.push(r.st);
  }
  await page.evaluate(({ nivel, caixas, qd }) => {
    const { editor } = window.__hestia;
    for (const c of [1, 2]) editor.exec({ type: 'addCircuitoEletrico', circuito: { id: `c${c}_${nivel}`, nome: `C${c} ${nivel}`, tipo: 'tomadas_uso_geral', quadroId: qd, tensao: 127, pontos: [], cor: c === 1 ? '#1c7ed6' : '#e8590c' } });
    for (let i = 0; i < caixas; i++) editor.exec({ type: 'assignPontoCircuito', circuitoId: `c${(i % 2) + 1}_${nivel}`, ponto: { componenteId: `to_${nivel}_${i}`, potenciaVA: 600 } });
  }, { nivel, caixas, qd: prep.qd });
  return falhas;
}
