import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeColumn,
  makeLevel,
  makePile,
  makePlanta,
  makeWall,
  sheetOf,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import {
  buildSheetDrawList,
  buildSheetLayers,
  defaultViewportModelPoint,
  sheetCacheStats,
  toPaper,
  viewMappingOf,
  viewportModelPoint,
} from '@hestia/render';
import {
  addSheetAction,
  addViewAction,
  duplicateSheetCommand,
  fitViewportAction,
  moveViewportAction,
  resizeViewportAction,
  setViewportScaleAction,
} from './sheetActions.ts';
import { addViewsAction } from './sheetInsert.ts';

function casa(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Casa'));
  const pts = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, height: 3 }) });
  });
  s.exec({ type: 'addText', levelId: 'lv_0', text: { id: 'tp', at: { x: 2, y: 1.5 }, text: 'MARCA_PLANTA', height: 2.5, rotation: 0 } });
  s.exec({ type: 'addView', view: { id: 'sec_a', name: 'Corte AA', kind: 'section', a: { x: -1, y: 1.5 }, b: { x: 5, y: 1.5 }, depth: 8 } });
  s.exec({ type: 'addView', view: { id: 'el_s', name: 'Elevação Sul', kind: 'elevation', a: { x: -1, y: -1 }, b: { x: 5, y: -1 }, depth: 8 } });
  const anotacoes = (texto: string) => ({
    dimensions: [],
    texts: [{ id: `t_${texto}`, at: { x: 2, y: 1.2 }, text: texto, height: 2.5, rotation: 0 }],
    detailLines: [],
    detailRegions: [],
    tags: [],
  });
  s.exec({ type: 'setSectionAnnotations', sectionId: 'sec_a', annotations: anotacoes('MARCA_CORTE') as never });
  s.exec({ type: 'setSectionAnnotations', sectionId: 'el_s', annotations: anotacoes('MARCA_FACHADA') as never });
  return s;
}

function textoNaPrancha(p: Project, sheetId: string, texto: string): { x: number; y: number } {
  const lista = buildSheetDrawList(p, sheetId, 'pt')!;
  for (const g of lista.groups) {
    const achado = g.texts.find((t) => t.text === texto);
    if (achado) return { ...achado.at };
  }
  throw new Error(`texto não encontrado na prancha: ${texto}`);
}

function adicionarMudancasDoModelo(s: ProjectStore): void {
  // Estaca de 8 m para baixo, árvore distante no plano e um pavimento novo acima.
  s.exec({ type: 'addPile', pile: makePile({ id: 'e_8', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 3, y: 2 }, length: 8, marca: 'E8' }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'arv', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 80, y: 60 }, altura: 8, copa: 6 }) });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w_pav', typeId: 'wt_alv14', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 3 }) });
}

describe('anchorModel: o desenho não se desloca sozinho quando o modelo muda', () => {
  it('estaca de 8 m, árvore distante e pavimento novo não movem corte, fachada nem planta', () => {
    const s = casa();
    const sheetId = addSheetAction(s);
    s.exec({ type: 'updateSheet', id: sheetId, patch: { size: 'A1', orientation: 'landscape' } });
    const ids = [
      addViewAction(s, sheetId, { kind: 'plan', levelId: 'lv_0' }, 100),
      addViewAction(s, sheetId, { kind: 'section', sectionId: 'sec_a' }, 100),
      addViewAction(s, sheetId, { kind: 'section', sectionId: 'el_s' }, 100),
    ];
    expect(ids).toHaveLength(3);
    const sheet = sheetOf(s.project, sheetId)!;
    for (const vp of sheet.viewports) expect(vp.anchorModel).toBeDefined();

    const antes = {
      plan: textoNaPrancha(s.project, sheetId, 'MARCA_PLANTA'),
      corte: textoNaPrancha(s.project, sheetId, 'MARCA_CORTE'),
      fachada: textoNaPrancha(s.project, sheetId, 'MARCA_FACHADA'),
    };
    adicionarMudancasDoModelo(s);
    const depois = {
      plan: textoNaPrancha(s.project, sheetId, 'MARCA_PLANTA'),
      corte: textoNaPrancha(s.project, sheetId, 'MARCA_CORTE'),
      fachada: textoNaPrancha(s.project, sheetId, 'MARCA_FACHADA'),
    };
    expect(depois.plan.x).toBeCloseTo(antes.plan.x, 6);
    expect(depois.plan.y).toBeCloseTo(antes.plan.y, 6);
    expect(depois.corte.x).toBeCloseTo(antes.corte.x, 6);
    expect(depois.corte.y).toBeCloseTo(antes.corte.y, 6);
    expect(depois.fachada.x).toBeCloseTo(antes.fachada.x, 6);
    expect(depois.fachada.y).toBeCloseTo(antes.fachada.y, 6);
  });

  it('arquivo antigo sem anchorModel abre igual ao mesmo projeto com o ponto gravado no centro atual', () => {
    const s = casa();
    const sheetId = addSheetAction(s);
    s.exec({ type: 'updateSheet', id: sheetId, patch: { size: 'A1', orientation: 'landscape' } });
    addViewAction(s, sheetId, { kind: 'plan', levelId: 'lv_0' }, 100);
    addViewAction(s, sheetId, { kind: 'section', sectionId: 'sec_a' }, 100);
    addViewAction(s, sheetId, { kind: 'section', sectionId: 'el_s' }, 100);
    const antigo = s.project;
    const sheet = sheetOf(antigo, sheetId)!;
    const semCampo: Sheet = {
      ...sheet,
      viewports: sheet.viewports.map(({ anchorModel: _a, ...v }) => v),
    };
    const comCampo: Sheet = {
      ...sheet,
      viewports: sheet.viewports.map((v) => ({ ...v, anchorModel: defaultViewportModelPoint(antigo, v) })),
    };
    const pAntigo: Project = { ...antigo, sheets: [semCampo] };
    const pNovo: Project = { ...antigo, sheets: [comCampo] };
    expect(JSON.stringify(buildSheetDrawList(pAntigo, sheetId, 'pt'))).toBe(JSON.stringify(buildSheetDrawList(pNovo, sheetId, 'pt')));
  });

  it('a primeira edição de uma vista antiga grava anchorModel sem salto visível', () => {
    const s = casa();
    const sheetId = addSheetAction(s);
    s.exec({
      type: 'addViewport',
      sheetId,
      viewport: { id: 'vp_antigo', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 40, y: 60 }, size: { w: 180, h: 130 }, scale: 100 },
    });
    const antes = textoNaPrancha(s.project, sheetId, 'MARCA_PLANTA');
    expect(resizeViewportAction(s, sheetId, 'vp_antigo', { x: 40, y: 60, w: 220, h: 160 })).toBeNull();
    const vp = sheetOf(s.project, sheetId)!.viewports[0]!;
    expect(vp.anchorModel).toBeDefined();
    const depois = textoNaPrancha(s.project, sheetId, 'MARCA_PLANTA');
    expect(depois.x).toBeCloseTo(antes.x, 6);
    expect(depois.y).toBeCloseTo(antes.y, 6);
    // Já com o ponto gravado, mudar o modelo não desloca o desenho.
    adicionarMudancasDoModelo(s);
    const depoisModelo = textoNaPrancha(s.project, sheetId, 'MARCA_PLANTA');
    expect(depoisModelo.x).toBeCloseTo(antes.x, 6);
    expect(depoisModelo.y).toBeCloseTo(antes.y, 6);
  });

  it('trocar a escala, atualizar a vista, mover e duplicar mantêm o mesmo ponto do modelo', () => {
    const s = casa();
    const sheetId = addSheetAction(s);
    const vpId = addViewAction(s, sheetId, { kind: 'plan', levelId: 'lv_0' }, 100, true);
    const ponto = (): { vp: SheetViewport; papel: { x: number; y: number } } => {
      const vp = sheetOf(s.project, sheetId)!.viewports.find((v) => v.id === vpId)!;
      const m = viewMappingOf(vp, viewportModelPoint(s.project, vp));
      return { vp, papel: toPaper(vp, m)(vp.anchorModel!) };
    };
    const inicial = ponto();
    expect(setViewportScaleAction(s, sheetId, vpId, 50, true)).toBeNull();
    const aposEscala = ponto();
    expect(aposEscala.vp.anchorModel).toEqual(inicial.vp.anchorModel);
    expect(aposEscala.papel.x).toBeCloseTo(inicial.papel.x, 6);
    expect(aposEscala.papel.y).toBeCloseTo(inicial.papel.y, 6);

    expect(fitViewportAction(s, sheetId, vpId)).toBeNull();
    const aposFit = ponto();
    expect(aposFit.vp.anchorModel).toEqual(inicial.vp.anchorModel);
    expect(aposFit.papel.x).toBeCloseTo(inicial.papel.x, 6);
    expect(aposFit.papel.y).toBeCloseTo(inicial.papel.y, 6);

    const antesMover = ponto();
    expect(moveViewportAction(s, sheetId, vpId, { x: antesMover.vp.at.x + 12, y: antesMover.vp.at.y + 7 })).toBeNull();
    const aposMover = ponto();
    expect(aposMover.vp.anchorModel).toEqual(inicial.vp.anchorModel);
    expect(aposMover.papel.x).toBeCloseTo(antesMover.papel.x + 12, 6);
    expect(aposMover.papel.y).toBeCloseTo(antesMover.papel.y + 7, 6);

    const cmd = duplicateSheetCommand(s.project, sheetId)!;
    s.exec(cmd);
    const copia = s.project.sheets!.at(-1)!;
    expect(copia.viewports[0]!.anchorModel).toEqual(inicial.vp.anchorModel);
    adicionarMudancasDoModelo(s);
    const listaAntes = JSON.stringify(buildSheetDrawList(s.project, sheetId, 'pt')!.groups[0]);
    const listaCopia = JSON.stringify(buildSheetDrawList(s.project, copia.id, 'pt')!.groups[0]);
    expect(listaCopia).toBe(listaAntes);
  });
});

describe('fluidez: vista nova/movida/inserida não recalcula as outras', () => {
  it('cenário grande: desenho calculado uma vez, mover e inserir outra vista só calcula o que mudou', () => {
    const s = new ProjectStore(createEmptyProject('Grande'));
    s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }) });
    for (const lv of [0, 1]) {
      for (let i = 0; i < 60; i++) {
        s.exec({ type: 'addColumn', column: makeColumn({ id: `c_${lv}_${i}`, typeId: 'ct_conc_20x40', levelId: `lv_${lv}`, at: { x: (i % 10) * 2, y: Math.floor(i / 10) * 2 }, height: 3, marca: `P${i}` }) });
      }
      for (let i = 0; i < 20; i++) {
        s.exec({ type: 'addWall', wall: makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: `lv_${lv}`, a: { x: (i % 10) * 2, y: Math.floor(i / 10) * 4 }, b: { x: (i % 10) * 2 + 2, y: Math.floor(i / 10) * 4 }, height: 3 }) });
      }
    }
    s.exec({ type: 'addView', view: { id: 'sec_g', name: 'Corte GG', kind: 'section', a: { x: -1, y: 5 }, b: { x: 21, y: 5 }, depth: 12 } });
    s.exec({ type: 'addView', view: { id: 'el_g', name: 'Elevação GG', kind: 'elevation', a: { x: -1, y: -1 }, b: { x: 21, y: -1 }, depth: 12 } });
    const sheetId = addSheetAction(s);
    s.exec({ type: 'updateSheet', id: sheetId, patch: { size: 'A0', orientation: 'landscape' } });
    addViewsAction(s, sheetId, [
      { view: { kind: 'plan', levelId: 'lv_0' }, scale: 100 },
      { view: { kind: 'plan', levelId: 'lv_1' }, scale: 100 },
      { view: { kind: 'section', sectionId: 'sec_g' }, scale: 100 },
      { view: { kind: 'section', sectionId: 'el_g' }, scale: 100 },
    ]);
    sheetCacheStats.clear();
    const t0 = performance.now();
    const l1 = buildSheetLayers(s.project, sheetId, 'pt')!;
    const frio = performance.now() - t0;
    expect(l1.layers).toHaveLength(4);
    const frioStats = sheetCacheStats.parts();

    const t1 = performance.now();
    const l2 = buildSheetLayers(s.project, sheetId, 'pt')!;
    const quente = performance.now() - t1;
    expect(l2.layers[0]!.parts).toBe(l1.layers[0]!.parts);
    expect(sheetCacheStats.parts().misses).toBe(frioStats.misses);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(frioStats.hits + 4);

    const vp = sheetOf(s.project, sheetId)!.viewports[0]!;
    expect(moveViewportAction(s, sheetId, vp.id, { x: vp.at.x + 9, y: vp.at.y - 6 })).toBeNull();
    const antesMover = sheetCacheStats.parts();
    const t2 = performance.now();
    buildSheetLayers(s.project, sheetId, 'pt');
    const moverMs = performance.now() - t2;
    expect(sheetCacheStats.parts().misses).toBe(antesMover.misses);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(antesMover.hits + 4);

    const antesInserir = sheetCacheStats.parts();
    addViewsAction(s, sheetId, [{ view: { kind: 'areaTable' }, scale: 100 }]);
    buildSheetLayers(s.project, sheetId, 'pt');
    expect(sheetCacheStats.parts().misses - antesInserir.misses).toBe(1);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(antesInserir.hits + 4);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] prancha anchorModel 4 vistas (280 elementos): frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(1)} ms, mover ${moverMs.toFixed(1)} ms`);
    expect(frio).toBeLessThan(15000);
    expect(quente).toBeLessThan(300);
    expect(moverMs).toBeLessThan(300);
  }, 120_000);
});
