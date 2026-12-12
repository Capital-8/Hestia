import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import {
  ProjectStore,
  createEmptyProject,
  defaultUnits,
  familiaDaBiblioteca,
  makeCeiling,
  makeSlab,
  makeWall,
  type Familia,
} from '@hestia/model';
import { faceDaSuperficie, inferirTraco3d, lerCoordenadaRelativa, projetarNoPlano } from './traco3d.ts';

const FAMILIA = 'fam_krona_soldavel_tubo_corte';

function projetoComTubos(tubos: Array<[number, number, number, number, number, number]>) {
  const store = new ProjectStore(createEmptyProject('t'));
  const fam = structuredClone(familiaDaBiblioteca(FAMILIA) as Familia);
  store.exec({ type: 'upsertFamily', family: fam });
  tubos.forEach(([ax, ay, az, bx, by, bz], i) => {
    const c = trechoDeTubo([ax, ay, az], [bx, by, bz], fam, 50, { id: `t${i + 1}`, levelId: 'lv_0' });
    if (c) store.exec({ type: 'addComponent', component: c });
  });
  return store;
}

const inferir = (store: ProjectStore, inicio: [number, number, number], cursor: [number, number, number], extra = {}) =>
  inferirTraco3d({ projeto: store.project, inicio, cursor, toleranciaM: 0.1, ...extra });

describe('inferência do traçado 3D — eixos do mundo', () => {
  const store = new ProjectStore(createEmptyProject('t'));

  it('gruda no X, no Y e no Z quando o cursor está perto do eixo', () => {
    expect(inferir(store, [0, 0, 0], [2, 0.04, 0])).toMatchObject({ ponto: [2, 0, 0], rotulo: 'No eixo X', eixo: 'x' });
    expect(inferir(store, [0, 0, 0], [0.04, 2, 0])).toMatchObject({ ponto: [0, 2, 0], rotulo: 'No eixo Y', eixo: 'y' });
    expect(inferir(store, [0, 0, 0], [0.03, 0.02, 2])).toMatchObject({ ponto: [0, 0, 2], rotulo: 'No eixo Z', eixo: 'z' });
  });

  it('eixo forçado (setas/Shift) projeta o cursor mesmo longe dele', () => {
    const r = inferir(store, [1, 1, 1], [4, 3, 2], { forcar: 'z' });
    expect(r.ponto).toEqual([1, 1, 2]);
    expect(r.rotulo).toBe('No eixo Z');
  });
});

describe('inferência do traçado 3D — referências', () => {
  const store = projetoComTubos([
    [0.5, 0, 0, 2, 0, 0],
    [1, -1, 0, 1, 2, 0],
  ]);

  it('reconhece extremidade, meio e interseção de tubos', () => {
    const ponta = inferir(store, [0, 0, 0], [2.02, 0.01, 0]);
    expect(ponta.rotulo).toBe('Extremidade');
    expect(ponta.ponto[0]).toBeCloseTo(2, 6);
    expect(ponta.ponto[1]).toBeCloseTo(0, 6);
    const meio = inferir(store, [0, 0, 0], [1.25, 0.01, 0]);
    expect(meio.rotulo).toBe('Meio');
    expect(meio.ponto[0]).toBeCloseTo(1.25, 6);
    expect(meio.ponto[1]).toBeCloseTo(0, 6);
    const cruzamento = inferir(store, [0, 0, 0], [1.01, 0.01, 0]);
    expect(cruzamento.rotulo).toBe('Interseção');
    expect(cruzamento.ponto[0]).toBeCloseTo(1, 6);
    expect(cruzamento.ponto[1]).toBeCloseTo(0, 6);
  });

  it('diz "Alinhado com tubo" quando o eixo do traçado passa por um ponto do tubo', () => {
    const alinhado = projetoComTubos([[1, 1, 0, 2, 1, 0]]);
    const r = inferir(alinhado, [0, 1, 0], [1.2, 1.03, 0]);
    expect(r.rotulo).toContain('Alinhado com tubo');
    expect(r.ponto).toEqual([1.2, 1, 0]);
  });

  it('infere paralelo e perpendicular ao eixo de outro tubo', () => {
    const diagonal = projetoComTubos([[1, 1, 0, 2, 2, 0]]);
    const paralelo = inferir(diagonal, [0, 0.5, 0], [1.6, 2.1, 0]);
    expect(paralelo.rotulo).toBe('Paralelo a tubo');
    expect(paralelo.ponto[0] - 0).toBeCloseTo(paralelo.ponto[1] - 0.5, 6);
    const perpendicular = inferir(diagonal, [0, 0.5, 0], [1.02, -0.5, 0]);
    expect(perpendicular.rotulo).toBe('Perpendicular a tubo');
    expect(perpendicular.ponto[0]).toBeCloseTo(0.5 - perpendicular.ponto[1], 6);
  });
});

describe('inferência do traçado 3D — face', () => {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'sl1',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }],
      heightOffset: 2.4,
    }),
  });
  store.exec({
    type: 'addWall',
    wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }),
  });
  store.exec({
    type: 'addCeiling',
    ceiling: makeCeiling({
      id: 'c1',
      typeId: 'ct_gesso',
      levelId: 'lv_0',
      boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }],
    }),
  });

  it('classifica laje, parede e forro com o plano e a normal', () => {
    const laje = faceDaSuperficie(store.project, { elementId: 'sl1', ponto: [2, 2, 2.4], distancia: 1 });
    expect(laje).toMatchObject({ tipo: 'laje' });
    expect(laje!.normal).toEqual([0, 0, 1]);
    const parede = faceDaSuperficie(store.project, { elementId: 'w1', ponto: [2, 0, 1.4], distancia: 1 });
    expect(parede).toMatchObject({ tipo: 'parede' });
    expect(parede!.normal[2]).toBe(0);
    expect(faceDaSuperficie(store.project, { elementId: 'c1', ponto: [1, 1, 2.6], distancia: 1 })).toMatchObject({ tipo: 'forro' });
  });

  it('projeta no plano e mostra "Na face" quando o cursor sai do plano', () => {
    const face = faceDaSuperficie(store.project, { elementId: 'sl1', ponto: [0, 0, 2.4], distancia: 1 })!;
    expect(projetarNoPlano(face, [1, 1, 3.2])).toEqual([1, 1, 2.4]);
    const r = inferir(store, [0, 0, 2.4], [1, 1, 3.2], { face });
    expect(r.ponto).toEqual([1, 1, 2.4]);
    expect(r.rotulo).toBe('Na face (laje)');
  });
});

describe('coordenada relativa x;y;z', () => {
  const u = defaultUnits('pt');
  it('aceita vírgula, unidade e duas coordenadas', () => {
    expect(lerCoordenadaRelativa('1,5;2;3', u)).toEqual([1.5, 2, 3]);
    expect(lerCoordenadaRelativa('1500 mm;0;0', u)).toEqual([1.5, 0, 0]);
    expect(lerCoordenadaRelativa('1;2', u)).toEqual([1, 2, 0]);
  });

  it('recusa texto sem separador, vazio ou inválido', () => {
    expect(lerCoordenadaRelativa('1,5', u)).toBeNull();
    expect(lerCoordenadaRelativa('1;;3', u)).toBeNull();
    expect(lerCoordenadaRelativa('a;b;c', u)).toBeNull();
  });
});
