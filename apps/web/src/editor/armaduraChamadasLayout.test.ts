import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  chamadasDoElemento,
  createEmptyProject,
  estatisticasTabelaFerros,
  isColumn,
  makeColumn,
  makeLevel,
  posicoesDoElemento,
  sectionAnnotationsOf,
  zerarEstatisticasTabelaFerros,
  type ArmaduraDef,
} from '@hestia/model';
import { elementTagOps } from '@hestia/render/src/plan/tags.ts';
import { defaultPaint } from '@hestia/render/src/plan/style.ts';
import { acaoEtiquetarArmaduras, contarChamadasArmaduraVisiveis, etiquetarArmaduras } from './armaduraChamadas.ts';
import { pedidoConfirmacao, responderConfirmacao } from './confirmacaoPrompt.ts';
import { editor } from './controller.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (): ArmaduraDef => ({ papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function projetoComPilares(posicoes: Array<{ id: string; x: number; y: number }>): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Chamadas layout'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  for (const p of posicoes) {
    s.exec({ type: 'addColumn', column: makeColumn({ id: p.id, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: p.x, y: p.y }, height: 3, marca: p.id.toUpperCase() }) });
  }
  return s;
}

function iniciarSecao(s: ProjectStore, a: { x: number; y: number }, b: { x: number; y: number }): void {
  s.exec({ type: 'addView', view: { id: 'v1', name: 'Elevação', kind: 'elevation', a, b, depth: 10 } });
  editor.load(s.project, 'teste.hestia.json');
  useUi.setState({ view: 'section', sectionId: 'v1', levelId: 'lv_0', selection: [], hover: null, options: DEFAULT_OPTIONS });
}

describe('Etiquetar armaduras: só o visível, confirmação e seleção', () => {
  beforeEach(() => { useUi.setState({ options: DEFAULT_OPTIONS, selection: [] }); });

  it('sem seleção etiqueta só o que está visível na vista atual e conta antes de confirmar', async () => {
    const s = projetoComPilares([
      { id: 'c0', x: 0, y: 0 },
      { id: 'c1', x: 2, y: 0 },
      { id: 'c2', x: 100, y: 0 },
    ]);
    iniciarSecao(s, { x: -1, y: -2 }, { x: 5, y: -2 });
    expect(contarChamadasArmaduraVisiveis()).toEqual({ tags: 4, elementos: 2 });
    const promessa = acaoEtiquetarArmaduras();
    const pergunta = pedidoConfirmacao();
    expect(pergunta).not.toBeNull();
    expect(pergunta).toContain('4');
    expect(pergunta).toContain('2');
    responderConfirmacao(false);
    await promessa;
    expect(editor.project.views.find((v) => v.id === 'v1')!.annotations?.tags ?? []).toHaveLength(0);
    const promessa2 = acaoEtiquetarArmaduras();
    expect(pedidoConfirmacao()).not.toBeNull();
    responderConfirmacao(true);
    await promessa2;
    const tags = sectionAnnotationsOf(editor.project.views.find((v) => v.id === 'v1')).tags;
    expect(tags).toHaveLength(4);
    expect(new Set(tags.map((t) => t.hostId))).toEqual(new Set(['c0', 'c1']));
    // Com seleção, só os selecionados (sem confirmação).
    useUi.setState({ selection: ['c1'] });
    editor.undo();
    expect(sectionAnnotationsOf(editor.project.views.find((v) => v.id === 'v1')).tags).toHaveLength(0);
    const r = etiquetarArmaduras();
    expect(r.elementos).toBe(1);
    const tagsSel = sectionAnnotationsOf(editor.project.views.find((v) => v.id === 'v1')).tags;
    expect(tagsSel.map((t) => t.hostId)).toEqual(['c1', 'c1']);
  });
});

describe('fluidez das chamadas com layout, fundo opaco e forma (projeto de 400 elementos)', () => {
  function cenarioGrande(): ProjectStore {
    const s = new ProjectStore(createEmptyProject('Grande chamadas'));
    s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
    for (let pav = 1; pav <= 9; pav++) s.exec({ type: 'upsertLevel', level: makeLevel({ id: `lv_${pav}`, name: `Pavimento ${pav + 1}`, elevation: pav * 3 }) });
    for (let lv = 0; lv <= 9; lv++) {
      for (let i = 0; i < 40; i++) {
        s.exec({
          type: 'addColumn',
          column: makeColumn({ id: `c_${lv}_${i}`, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x: (i % 8) * 2, y: Math.floor(i / 8) * 2 }, height: 3, marca: `P${lv}_${i}` }),
        });
      }
    }
    return s;
  }

  it('desenhar, selecionar, mover e inserir não recalcula os demais (com teto de tempo)', () => {
    const s = cenarioGrande();
    expect(Object.keys(s.project.elements)).toHaveLength(400);
    editor.load(s.project, 'grande.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', sectionId: null, selection: [], hover: null, options: DEFAULT_OPTIONS });
    zerarEstatisticasTabelaFerros();
    etiquetarArmaduras();
    const p = editor.project;
    const tags = p.levels[0]!.tags ?? [];
    expect(tags).toHaveLength(80);
    // 40 pilares × 2 posições iguais por texto => 2 rótulos agrupados, 40 pontas por grupo.
    const out = elementTagOps(p, 'lv_0', defaultPaint('annotation', 50), 50, { selection: [] });
    const textos = out.labels.filter((l) => l.text.includes('ø'));
    expect(textos).toHaveLength(2);
    expect(out.labels.filter((l) => l.maskBoundary && l.text === '').length).toBe(2);

    // Redesenhar 20 vezes trocando seleção/hover não gera armadura nem recalcula ninguém.
    const antesDesenho = estatisticasTabelaFerros();
    const t0 = performance.now();
    for (let k = 0; k < 20; k++) {
      elementTagOps(p, 'lv_0', defaultPaint('annotation', 50), 50, { selection: [tags[k % tags.length]!.id], hover: null });
    }
    const dt = performance.now() - t0;
    const depoisDesenho = estatisticasTabelaFerros();
    expect(depoisDesenho.geracoes).toBe(antesDesenho.geracoes);
    expect(depoisDesenho.reusos).toBeGreaterThan(antesDesenho.reusos);
    expect(dt).toBeLessThan(2000);

    // Mover um pilar: só ele recalcula; os outros 399 seguem em cache.
    const antesMover = estatisticasTabelaFerros();
    editor.store.exec({ type: 'transform', ids: ['c_0_0'], transform: { kind: 'translate', d: { x: 0.3, y: 0.2 } } });
    elementTagOps(editor.project, 'lv_0', defaultPaint('annotation', 50), 50, { selection: [] });
    expect(estatisticasTabelaFerros().geracoes - antesMover.geracoes).toBe(1);
    expect(posicoesDoElemento(editor.project, 'c_0_1').map((x) => x.posicao)).toEqual(['N1', 'N2']);

    // Inserir um pilar novo não recalcula os existentes; etiquetar depois gera só o novo.
    const antesInserir = estatisticasTabelaFerros();
    editor.store.exec({ type: 'addColumn', column: makeColumn({ id: 'c_novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 60, y: 60 }, height: 3, marca: 'PNOVO' }) });
    expect(chamadasDoElemento(editor.project, 'c_novo')).toHaveLength(2);
    expect(estatisticasTabelaFerros().geracoes - antesInserir.geracoes).toBe(1);
    expect(isColumn(editor.project.elements.c_novo)).toBe(true);
    console.log(`[fluidez] chamadas layout 400 elementos: 20 redesenhos com seleção ${dt.toFixed(1)} ms`);
    expect(dt).toBeLessThan(2000);
  }, 60_000);
});
