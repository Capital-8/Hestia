import { describe, expect, it } from 'vitest';
import { cotasAutomaticas } from '@hestia/engine';
import { createEmptyProject, DEFAULT_AREA_GRAPHICS, dimensionValue, levelDimensions, makeWall, ProjectStore, type Project, type Wall } from '@hestia/model';
import { registerBuiltinDimProviders, selectionDims } from './registry.ts';
import type { DimContext, TempDim } from './types.ts';

/**
 * Cotas automáticas vinculadas (Revit): ao selecionar uma parede que cruza a cadeia de cotas, as cotas automáticas presas
 * a ela ficam editáveis e editar o valor move SÓ aquela parede (translação perpendicular ao eixo).
 * Sala 6 × 4 (alvenaria de 14) com uma divisória em x = 3 e outra, mais grossa, em x = 4,5.
 */
const RECT: Array<[string, number, number, number, number]> = [
  ['s', 0, 0, 6, 0],
  ['l', 6, 0, 6, 4],
  ['n', 6, 4, 0, 4],
  ['o', 0, 4, 0, 0],
];
const PAREDES = ['s', 'l', 'n', 'o', 'div', 'div2'];

function cena(wallRef?: 'finish' | 'coreFace' | 'axis' | 'coreCenter'): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  for (const [id, x0, y0, x1, y1] of RECT) {
    s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, flipped: true, joinStart: { kind: 'butt', flip: false }, joinEnd: { kind: 'butt', flip: false } }) });
  }
  s.exec({ type: 'addWall', wall: makeWall({ id: 'div', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 3, y: 0 }, b: { x: 3, y: 4 }, flipped: true }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'div2', typeId: 'wt_alv9', levelId: 'lv_0', a: { x: 4.5, y: 0 }, b: { x: 4.5, y: 4 }, flipped: false }) });
  if (wallRef) s.exec({ type: 'setSettings', patch: { dimensions: { wallRef } } });
  s.transaction('auto', () => {
    for (const dimension of cotasAutomaticas(s.project, 'lv_0')) s.exec({ type: 'addDimension', levelId: 'lv_0', dimension });
  });
  return s;
}

const ctx = (p: Project): DimContext => ({ project: p, levelId: 'lv_0', settings: { showOnSelection: true } as never, overrides: {} });
const anexadas = (p: Project, id: string): TempDim[] => selectionDims(ctx(p), [id]).filter((d) => d.key.includes(':attached:'));
const dimIdOf = (d: TempDim): string => d.key.split(':')[1]!;
const wall = (p: Project, id: string): Wall => p.elements[id] as Wall;

describe('cotas automáticas vinculadas às paredes', () => {
  registerBuiltinDimProviders();

  for (const wallRef of ['finish', 'coreFace', 'axis', 'coreCenter'] as const) {
    it(`toda parede que cruza uma cadeia tem cotas automáticas editáveis (${wallRef})`, () => {
      const s = cena(wallRef);
      for (const id of PAREDES) {
        const dims = anexadas(s.project, id);
        expect(dims.length, `parede ${id}`).toBeGreaterThan(0);
        for (const d of dims) {
          expect(d.edit).toBeDefined();
          expect(dimIdOf(d).startsWith('auto-')).toBe(true);
        }
      }
    });
  }

  it('uma divisória tem cotas presas dos dois lados (esquerdo e direito) e em mais de uma camada', () => {
    const s = cena('finish');
    const dims = anexadas(s.project, 'div');
    const lados = new Set(dims.map((d) => (Math.min(d.a.x, d.b.x) < 3 ? 'esq' : 'dir')));
    expect(lados).toEqual(new Set(['esq', 'dir']));
    expect(dims.length).toBeGreaterThanOrEqual(4);
  });

  it('editar o valor translada só a parede selecionada, mantém a outra ponta e atualiza a medida', () => {
    const s = cena('finish');
    const antes = Object.fromEntries(PAREDES.map((id) => [id, structuredClone(wall(s.project, id))]));
    const dim = anexadas(s.project, 'div').find((d) => Math.min(d.a.x, d.b.x) < 3)!;
    const v = dim.value;
    const r = dim.edit!(v + 0.25);
    expect('commands' in r).toBe(true);
    if (!('commands' in r)) return;
    expect(r.commands).toHaveLength(1);
    s.transaction('editar', () => r.commands.forEach((c) => s.exec(c)));

    const div = wall(s.project, 'div');
    const dx = div.a.x - antes.div!.a.x;
    expect(Math.abs(dx)).toBeCloseTo(0.25, 6);
    expect(div.b.x - antes.div!.b.x).toBeCloseTo(dx, 6);
    expect(div.a.y).toBeCloseTo(antes.div!.a.y, 9);
    expect(div.b.y).toBeCloseTo(antes.div!.b.y, 9);
    for (const id of PAREDES.filter((x) => x !== 'div')) {
      expect(wall(s.project, id).a).toEqual(antes[id]!.a);
      expect(wall(s.project, id).b).toEqual(antes[id]!.b);
    }
    // A cota editada vale o novo valor; as de fora da divisória não mudaram de total.
    const editada = levelDimensions(s.project, 'lv_0').find((d) => d.id === dimIdOf(dim))!;
    expect(dimensionValue(s.project, editada)).toBeCloseTo(v + 0.25, 3);

    s.undo();
    expect(wall(s.project, 'div')).toEqual(antes.div);
    expect(dimensionValue(s.project, levelDimensions(s.project, 'lv_0').find((d) => d.id === dimIdOf(dim))!)).toBeCloseTo(v, 3);
  });

  it('editar uma cota presa pelo lado direito move a parede no sentido oposto', () => {
    const s = cena('finish');
    const dim = anexadas(s.project, 'div').find((d) => Math.min(d.a.x, d.b.x) >= 3)!;
    const r = dim.edit!(dim.value + 0.1);
    if (!('commands' in r)) throw new Error('error' in r ? r.error : 'sem comandos');
    r.commands.forEach((c) => s.exec(c));
    // A cota à direita da divisória cresce quando a parede vai para a esquerda.
    expect(wall(s.project, 'div').a.x).toBeCloseTo(2.9, 6);
  });

  it('parede de canto selecionada (lado leste): a cota leva a face e a translada', () => {
    const s = cena('finish');
    const dims = anexadas(s.project, 'l');
    expect(dims.length).toBeGreaterThan(0);
    const dim = dims[0]!;
    const r = dim.edit!(dim.value + 0.3);
    expect('commands' in r).toBe(true);
  });

  it('regressão: ponta de parede ainda é associativa (cotas só com paredes paralelas)', () => {
    const s = new ProjectStore(createEmptyProject());
    // Duas paredes alinhadas com um vão livre entre elas (3 a 4 m): as pontas livres é que prendem a cota.
    for (const [id, x0, x1, y] of [['s', 0, 3, 0], ['s2', 4, 6, 0], ['n', 0, 6, 4]] as const) {
      s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: x0, y }, b: { x: x1, y }, flipped: true }) });
    }
    s.transaction('auto', () => {
      for (const dimension of cotasAutomaticas(s.project, 'lv_0', { lados: 'sul', aberturas: false })) s.exec({ type: 'addDimension', levelId: 'lv_0', dimension });
    });
    const dims = anexadas(s.project, 's');
    expect(dims.length).toBeGreaterThan(0);
    const dim = dims.find((d) => Math.abs(d.value - 1) < 1e-6)!;
    const r = dim.edit!(1.5);
    if (!('commands' in r)) throw new Error('error' in r ? r.error : 'sem comandos');
    r.commands.forEach((c) => s.exec(c));
    // A ponta b de "s" estica; "s2" não se mexe.
    expect(wall(s.project, 's').b.x).toBeCloseTo(2.5, 6);
    expect(wall(s.project, 's2').a.x).toBe(4);
  });

  it('cota gravada numa planta de área prende a parede só nessa planta (não no nível nem em outra planta)', () => {
    const s = new ProjectStore(createEmptyProject());
    for (const [id, x0, y0, x1, y1] of RECT) {
      s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, flipped: true }) });
    }
    s.exec({ type: 'addWall', wall: makeWall({ id: 'div', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 3, y: 0 }, b: { x: 3, y: 4 }, flipped: true }) });
    for (const id of ['ap1', 'ap2']) {
      s.exec({ type: 'addAreaPlan', plan: { id, name: id, levelId: 'lv_0', scale: 50, graphics: DEFAULT_AREA_GRAPHICS, tags: [], annotations: { dimensions: [], texts: [], detailLines: [], detailRegions: [], tags: [] } } } as never);
    }
    for (const dimension of cotasAutomaticas(s.project, 'lv_0')) s.exec({ type: 'addDimension', levelId: 'lv_0', planId: 'ap1', dimension });
    const com = (planId?: string): TempDim[] =>
      selectionDims({ ...ctx(s.project), ...(planId ? { planId } : {}) }, ['div']).filter((d) => d.key.includes(':attached:'));
    const naPlanta = com('ap1');
    expect(naPlanta.length).toBeGreaterThanOrEqual(4);
    expect(com('ap2')).toHaveLength(0);
    expect(com()).toHaveLength(0);
    // Editar pela cota da planta translada a parede.
    const dim = naPlanta[0]!;
    const r = dim.edit!(dim.value + 0.2);
    if (!('commands' in r)) throw new Error('error' in r ? r.error : 'sem comandos');
    r.commands.forEach((c) => s.exec(c));
    expect(Math.abs(wall(s.project, 'div').a.x - 3)).toBeCloseTo(0.2, 6);
  });
});
