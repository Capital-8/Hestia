import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, defaultUnits } from '@hestia/model';
import { applyLevelElevation } from '../../editor/levelActions.ts';
import { ehCotaDeNivel, ladoDaCotaDeNivel, resolveSectionLevelDimEdit, sectionLevelDims } from './sectionLevelDims.ts';

/** Projeto com três níveis (0; 3; 6,5 m) e um corte. */
function montar(): ProjectStore {
  const store = new ProjectStore(createEmptyProject());
  const base = store.project.levels[0]!;
  store.exec({ type: 'upsertLevel', level: { ...base, elevation: 0 } });
  const lv1 = store.project.levels.find((l) => l.id === 'lv_1');
  store.exec({ type: 'upsertLevel', level: { ...(lv1 ?? { ...base, id: 'lv_1', name: 'Pav. 2' }), elevation: 3 } });
  store.exec({ type: 'upsertLevel', level: { ...base, id: 'lv_2', name: 'Pav. 3', elevation: 6.5 } });
  store.exec({ type: 'addView', view: { id: 'sv', name: 'Corte', kind: 'section', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, depth: 5 } });
  return store;
}

describe('cotas temporárias do nível selecionado no corte', () => {
  it('traz a distância até o vizinho de baixo e o de cima, pela cota', () => {
    const p = montar().project;
    const dims = sectionLevelDims(p, 'sv', 'lv_1');
    expect(dims.map((d) => d.key)).toEqual(['sectionLevel:lv_1:below', 'sectionLevel:lv_1:above']);
    expect(dims[0]!.value).toBeCloseTo(3);
    expect(dims[1]!.value).toBeCloseTo(3.5);
    expect(dims[0]!.a.y).toBe(0);
    expect(dims[0]!.b.y).toBe(3);
    expect(dims[1]!.a.y).toBe(3);
    expect(dims[1]!.b.y).toBe(6.5);
    expect(dims.every(ehCotaDeNivel)).toBe(true);
    expect(ladoDaCotaDeNivel(dims[1]!)).toEqual({ levelId: 'lv_1', side: 'above' });
  });

  it('o nível das pontas só tem um vizinho; sem nível ou vista, nada', () => {
    const p = montar().project;
    expect(sectionLevelDims(p, 'sv', 'lv_0').map((d) => d.key)).toEqual(['sectionLevel:lv_0:above']);
    expect(sectionLevelDims(p, 'sv', 'lv_2').map((d) => d.key)).toEqual(['sectionLevel:lv_2:below']);
    expect(sectionLevelDims(p, 'sv', null)).toEqual([]);
    expect(sectionLevelDims(p, null, 'lv_1')).toEqual([]);
    expect(sectionLevelDims(p, 'zz', 'lv_1')).toEqual([]);
  });

  it('a cota fica junto da ponta esquerda da linha, acompanhando a extensão gravada', () => {
    const store = montar();
    expect(sectionLevelDims(store.project, 'sv', 'lv_1')[0]!.a.x).toBeCloseTo(-0.1);
    store.exec({ type: 'setSectionLevelExtent', sectionId: 'sv', levelId: 'lv_1', extent: { a: 2, b: 5 } });
    expect(sectionLevelDims(store.project, 'sv', 'lv_1')[0]!.a.x).toBeCloseTo(2.4);
  });

  it('distância digitada embaixo: o vizinho de baixo fica parado e o nível sobe/desce', () => {
    const p = montar().project;
    const [below] = sectionLevelDims(p, 'sv', 'lv_1');
    expect(resolveSectionLevelDimEdit(p, below!, '2,8', defaultUnits())).toEqual({ kind: 'done', levelId: 'lv_1', elevation: 2.8 });
  });

  it('distância digitada em cima: o vizinho de cima fica parado', () => {
    const p = montar().project;
    const [, above] = sectionLevelDims(p, 'sv', 'lv_1');
    expect(resolveSectionLevelDimEdit(p, above!, '3', defaultUnits())).toEqual({ kind: 'done', levelId: 'lv_1', elevation: 3.5 });
  });

  it('recusa texto inválido e distância zero ou negativa', () => {
    const p = montar().project;
    const [below] = sectionLevelDims(p, 'sv', 'lv_1');
    expect(resolveSectionLevelDimEdit(p, below!, 'abc', defaultUnits()).kind).toBe('error');
    expect(resolveSectionLevelDimEdit(p, below!, '0', defaultUnits())).toMatchObject({ kind: 'error', message: 'A distância até o nível vizinho deve ser maior que zero.' });
    expect(resolveSectionLevelDimEdit(p, below!, '-1', defaultUnits()).kind).toBe('error');
  });

  it('o valor digitado move o nível pelo caminho do painel, em um passo de desfazer', () => {
    const store = montar();
    const [below] = sectionLevelDims(store.project, 'sv', 'lv_1');
    const r = resolveSectionLevelDimEdit(store.project, below!, '2,8', defaultUnits());
    if (r.kind !== 'done') throw new Error('esperava done');
    expect(applyLevelElevation(store, r.levelId, r.elevation).ok).toBe(true);
    expect(store.project.levels.find((l) => l.id === 'lv_1')!.elevation).toBe(2.8);
    store.undo();
    expect(store.project.levels.find((l) => l.id === 'lv_1')!.elevation).toBe(3);
  });
});
