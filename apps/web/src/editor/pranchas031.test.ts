import { beforeEach, describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeLevel,
  type ArmaduraDef,
  type BeamType,
  type ColumnType,
  type Element,
  type Project,
} from '@hestia/model';
import { detalharPilar, desenhosDaVista } from '@hestia/render';
import { colocarDetalheNaPrancha } from './detalhamentoAcoes.ts';
import { estadoDetalhe, estatisticasDetalhamento, gerarDetalhe, zerarEstatisticasDetalhamento } from './detalhamentoEstrutural.ts';
import { criarPranchaDetalhamento } from './pranchaDetalhamento.ts';
import { useUi } from './state.ts';
import { projectSheets, sheetOf, type SheetViewport } from '@hestia/model';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (bitolaMm = 5): ArmaduraDef => ({ papel: 'estribo', bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function projetoComPilares(): ProjectStore {
  const base = createEmptyProject('Pranchas 031');
  const s = new ProjectStore({
    ...base,
    levels: [makeLevel({ id: 'lv_m1', name: 'Subsolo', elevation: -3 }), makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })],
  });
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [long(10, 2), estribo()] } });
  return s;
}

beforeEach(() => {
  useUi.setState({ view: 'plan', levelId: 'lv_0', detalheElementId: null, sheetId: null, selection: [], openViews: [{ kind: 'plan', levelId: 'lv_0' }] });
  zerarEstatisticasDetalhamento();
});

describe('pranchas 031: vista já colocada reconhecida por qualquer id do grupo', () => {
  it('peça igual com marca menor não duplica o desenho já colocado', () => {
    const s = projetoComPilares();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P3' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c4', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P4' }) });
    const primeiro = colocarDetalheNaPrancha(s, 'c3');
    const folhas = projectSheets(s.project).length;
    const vistas = sheetOf(s.project, primeiro.sheetId)!.viewports.length;
    expect(vistas).toBe(primeiro.viewportIds.length);

    // Nova peça igual com marca menor: passa a ser a primeira do grupo, mas o desenho já está na prancha.
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, height: 3, marca: 'P1' }) });
    const deNovo = colocarDetalheNaPrancha(s, 'c1');
    expect(deNovo.criouPrancha).toBe(false);
    expect(deNovo.sheetId).toBe(primeiro.sheetId);
    expect([...deNovo.viewportIds].sort()).toEqual([...primeiro.viewportIds].sort());
    expect(projectSheets(s.project)).toHaveLength(folhas);
    expect(sheetOf(s.project, primeiro.sheetId)!.viewports).toHaveLength(vistas);

    // Pedir por outra peça do grupo também reconhece a vista já colocada.
    const porOutra = colocarDetalheNaPrancha(s, 'c4');
    expect(porOutra.viewportIds).toEqual(deNovo.viewportIds);
    expect(sheetOf(s.project, primeiro.sheetId)!.viewports).toHaveLength(vistas);

    // A geração em lote (criarPranchaDetalhamento) também não repete o desenho do grupo já colocado.
    const loteS = projetoComPilares();
    loteS.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P3' }) });
    loteS.exec({ type: 'addColumn', column: makeColumn({ id: 'c4', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P4' }) });
    expect(criarPranchaDetalhamento(loteS, { ids: ['c3'] }).viewports).toBeGreaterThan(0);
    const folhasLote = projectSheets(loteS.project).length;
    loteS.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, height: 3, marca: 'P1' }) });
    const lote = criarPranchaDetalhamento(loteS, { ids: ['c1'] });
    expect(lote.viewports).toBe(0);
    expect(projectSheets(loteS.project)).toHaveLength(folhasLote);
  });
});

describe('pranchas 031: lance novo do pilar na vista já colocada', () => {
  it('a vista antiga mostra a seção do lance novo e colocar de novo não duplica', () => {
    const s = projetoComPilares();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
    const r = colocarDetalheNaPrancha(s, 'c1');
    const sheetId = r.sheetId;
    const vp = sheetOf(s.project, sheetId)!.viewports.find(
      (v): v is SheetViewport & { view: Extract<SheetViewport['view'], { kind: 'armaduraDetail' }> } =>
        v.view.kind === 'armaduraDetail' && v.view.elementId === 'c1' && (v.view.desenho ?? '').split('+')[0] === 'lances',
    );
    expect(vp).toBeDefined();
    const vistas = sheetOf(s.project, sheetId)!.viewports.length;

    // Novo pavimento abaixo: o pilar existente passa a ser o lance 2 e sua seção vira secao-lance-2.
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c0', typeId: 'ct_conc_20x40', levelId: 'lv_m1', at: { x: 0, y: 0 }, height: 3, marca: 'P0' }) });
    const det = detalharPilar(s.project, 'c1', { lang: 'pt', perfil: 'cor' });
    expect(det.desenhos.map((d) => d.id)).toContain('secao-lance-2');
    const ds = desenhosDaVista(s.project, vp!.view, 'pt');
    expect(ds.map((d) => d.id)).toEqual(expect.arrayContaining(['lances', 'secao-lance-2']));

    const deNovo = colocarDetalheNaPrancha(s, 'c1');
    expect(deNovo.criouPrancha).toBe(false);
    expect(deNovo.sheetId).toBe(sheetId);
    expect(sheetOf(s.project, sheetId)!.viewports).toHaveLength(vistas);
  });

  it('aceita a vista gravada no formato antigo (lista fixa de seções) e resolve as seções de hoje', () => {
    const s = projetoComPilares();
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
    const r = colocarDetalheNaPrancha(s, 'c1');
    const sheet = sheetOf(s.project, r.sheetId)!;
    const vp = sheet.viewports.find(
      (v): v is SheetViewport & { view: Extract<SheetViewport['view'], { kind: 'armaduraDetail' }> } =>
        v.view.kind === 'armaduraDetail' && v.view.elementId === 'c1' && (v.view.desenho ?? '').startsWith('lances'),
    )!;
    const antiga = vp.view.desenho;
    s.exec({ type: 'updateViewport', sheetId: r.sheetId, id: vp.id, patch: { view: { ...vp.view, desenho: 'lances+secao-lance-1' } } });
    expect(antiga).toBeTruthy();

    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c0', typeId: 'ct_conc_20x40', levelId: 'lv_m1', at: { x: 0, y: 0 }, height: 3, marca: 'P0' }) });
    const atual = sheetOf(s.project, r.sheetId)!.viewports.find((v) => v.id === vp.id)!;
    if (atual.view.kind !== 'armaduraDetail') throw new Error('vista mudou de tipo');
    const ds = desenhosDaVista(s.project, atual.view, 'pt');
    expect(ds.map((d) => d.id)).toEqual(expect.arrayContaining(['lances', 'secao-lance-2']));

    const antes = sheetOf(s.project, r.sheetId)!.viewports.length;
    const deNovo = colocarDetalheNaPrancha(s, 'c1');
    expect(deNovo.viewportIds).toHaveLength(antes);
    expect(sheetOf(s.project, r.sheetId)!.viewports).toHaveLength(antes);
  });
});

function projetoGrande(): { store: ProjectStore; ids: string[] } {
  const base = createEmptyProject('Fluidez pranchas 031');
  const p: Project = { ...base, levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })], elements: {} };
  p.columnTypes!['ct_f'] = { ...p.columnTypes!['ct_conc_20x40']!, id: 'ct_f', armadura: [long(), estribo()] } as ColumnType;
  p.beamTypes!['bt_f'] = { ...p.beamTypes!['bt_conc_15x40']!, id: 'bt_f', armadura: [long(10, 2), estribo()] } as BeamType;
  const el: Record<string, Element> = {};
  const ids: string[] = [];
  let ordem = 1;
  for (let i = 0; i < 100; i++) {
    const x = (i % 10) * 6;
    const y = Math.floor(i / 10) * 6;
    const cid = `c${i}`;
    el[cid] = { ...makeColumn({ id: cid, typeId: 'ct_f', levelId: 'lv_0', at: { x, y }, height: 3 + i * 0.01, marca: `P${i}` }), order: ordem++ } as Element;
    const bid = `v${i}`;
    el[bid] = { ...makeBeam({ id: bid, typeId: 'bt_f', levelId: 'lv_0', a: { x, y }, b: { x: x + 3 + i * 0.01, y }, zOffset: 3, marca: `V${i}`, estrutural: true }), order: ordem++ } as Element;
    ids.push(cid, bid);
  }
  p.elements = el;
  return { store: new ProjectStore(p), ids };
}

describe('pranchas 031: fluidez em projeto grande', () => {
  it('gerar, selecionar, colocar, mover e inserir não recalcula os outros (200 elementos)', () => {
    const { store, ids } = projetoGrande();
    expect(ids).toHaveLength(200);
    const t0 = performance.now();
    for (const id of ids) expect(gerarDetalhe(store, id, { lang: 'pt' })).not.toBeNull();
    const dtInicial = performance.now() - t0;
    expect(estatisticasDetalhamento().geracoes).toBe(200);

    // Segunda passada (redesenho/pan/zoom) reaproveita tudo.
    const t1 = performance.now();
    for (const id of ids) gerarDetalhe(store, id, { lang: 'pt' });
    const dtCached = performance.now() - t1;
    expect(estatisticasDetalhamento().geracoes).toBe(200);
    expect(dtCached).toBeLessThan(1000);

    // Selecionar não recalcula.
    useUi.setState({ selection: ['v0', 'c0'] });
    expect(estatisticasDetalhamento().geracoes).toBe(200);

    // Colocar o detalhamento de uma peça na prancha não recalcula as outras.
    const t2 = performance.now();
    const r = colocarDetalheNaPrancha(store, 'v0');
    const dtColocar = performance.now() - t2;
    expect(r.criouPrancha).toBe(true);
    expect(estatisticasDetalhamento().geracoes).toBe(200);
    expect(dtColocar).toBeLessThan(5000);

    // Mover uma peça: só ela é refeita.
    const v1 = store.project.elements['v1']!;
    if (v1.kind !== 'beam') throw new Error('v1 não é viga');
    store.exec({ type: 'updateElements', ids: ['v1'], patch: { a: { x: v1.a.x, y: v1.a.y + 0.5 }, b: { x: v1.b.x, y: v1.b.y + 0.5 } } as never });
    const t3 = performance.now();
    for (const id of ids) gerarDetalhe(store, id, { lang: 'pt' });
    const dtMover = performance.now() - t3;
    expect(estatisticasDetalhamento().geracoes).toBe(201);
    expect(dtMover).toBeLessThan(1000);
    expect(estadoDetalhe(store.project, 'v1')).toBe('atualizado');

    // Inserir uma peça nova não recalcula as antigas.
    store.exec({ type: 'addColumn', column: makeColumn({ id: 'c_novo', typeId: 'ct_f', levelId: 'lv_0', at: { x: 80, y: 0 }, height: 3.5, marca: 'PN' }) });
    const t4 = performance.now();
    for (const id of ids) gerarDetalhe(store, id, { lang: 'pt' });
    const dtInserir = performance.now() - t4;
    expect(estatisticasDetalhamento().geracoes).toBe(201);
    expect(dtInserir).toBeLessThan(1000);

    console.log(
      `[fluidez pranchas 200] 1a geração ${dtInicial.toFixed(0)} ms; cache ${dtCached.toFixed(1)} ms; colocar ${dtColocar.toFixed(1)} ms; mover ${dtMover.toFixed(1)} ms; inserir ${dtInserir.toFixed(1)} ms; gerações ${estatisticasDetalhamento().geracoes}`,
    );
  }, 120_000);
});
