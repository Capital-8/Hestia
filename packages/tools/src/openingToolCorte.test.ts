import { describe, expect, it } from 'vitest';
import type { MultiPolygon } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import { ProjectStore, createEmptyProject, isOpening, makeWall, type Opening } from '@hestia/model';
import { makeEnv, tool } from './testEnv.ts';
import type { SectionToolContext, ToolEnv } from './types.ts';

const rect = (t0: number, z0: number, t1: number, z1: number): MultiPolygon => [[[{ x: t0, y: z0 }, { x: t1, y: z0 }, { x: t1, y: z1 }, { x: t0, y: z1 }]]];

function ambienteEmCorte(parede: 'frente' | 'cortada') {
  const store = new ProjectStore(createEmptyProject());
  if (parede === 'frente') {
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, height: 2.8 }) });
  } else {
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 3, y: -2 }, b: { x: 3, y: 2 }, height: 2.8 }) });
  }
  const resultado = {
    length: 10,
    zMin: 0,
    zMax: 2.8,
    cut: parede === 'cortada'
      ? [{ materialId: 'mat_alv', polygons: rect(2.9, 0, 3.1, 2.8), sources: [{ wallId: 'w1' }], parts: [{ origin: { wallId: 'w1' }, polygons: rect(2.9, 0, 3.1, 2.8) }] }]
      : [],
    silhouette: [],
    beyond: parede === 'frente'
      ? [{ wallId: 'w1', materialId: 'mat_alv', layerIndex: 0, depth: 0.2, polygons: rect(0, 0, 10, 2.8) }]
      : [],
    openings: [],
    membranes: [],
    levels: [],
  } as unknown as SectionResult;
  const ctx = makeEnv(store);
  const linha = parede === 'frente' ? { a: { x: 0, y: -5 }, b: { x: 10, y: -5 }, depth: 6 } : { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, depth: 6 };
  const sec: SectionToolContext = {
    id: 'v1',
    line: linha,
    elevation: true,
    annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], filledRegions: [], tags: [] }),
    setAnnotations: () => {},
    inferContext: () => ({}) as never,
    result: () => resultado,
  };
  const env: ToolEnv = { ...ctx.env, isSectionView: () => true, section: () => sec };
  store.exec({ type: 'addView', view: { id: 'v1', name: 'Elevação', kind: 'elevation', a: linha.a, b: linha.b, depth: 6 } });
  return { ...ctx, env };
}

const aberturas = (store: ProjectStore): Opening[] => Object.values(store.project.elements).filter(isOpening);

describe('Porta/Janela na elevação e no corte', () => {
  it('parede vista de frente: clicar no vão insere a janela na posição ao longo da parede; a prévia é o resultado', () => {
    const { store, env } = ambienteEmCorte('frente');
    const t = tool('window', env);
    t.move({ raw: { x: 4, y: 1.6 }, shift: false, ctrl: false, alt: false });
    const previa = t.preview().find((i) => i.kind === 'polygon');
    expect(previa?.kind).toBe('polygon');
    const anel = previa && previa.kind === 'polygon' ? previa.ring : [];
    expect(anel).toHaveLength(4);
    const t0 = Math.min(...anel.map((q) => q.x));
    const t1 = Math.max(...anel.map((q) => q.x));
    const z0 = Math.min(...anel.map((q) => q.y));
    const z1 = Math.max(...anel.map((q) => q.y));
    expect(t1 - t0).toBeCloseTo(1.2, 9);
    expect(z0).toBeCloseTo(1.1, 9);
    expect(z1).toBeCloseTo(2.3, 9);

    t.click({ raw: { x: 4, y: 1.6 }, shift: false, ctrl: false, alt: false });
    const [janela] = aberturas(store);
    expect(janela).toBeDefined();
    expect(janela!.kind).toBe('window');
    expect(janela!.hostId).toBe('w1');
    expect(janela!.offset).toBeCloseTo((t0 + t1) / 2, 9);
    expect(janela!.sillOverride).toBeNull();

    store.undo();
    expect(aberturas(store)).toHaveLength(0);
  });

  it('parede cortada: o vão fica onde o plano do corte atravessa a parede', () => {
    const { store, env } = ambienteEmCorte('cortada');
    const t = tool('door', env);
    t.click({ raw: { x: 3, y: 1.2 }, shift: false, ctrl: false, alt: false });
    const [porta] = aberturas(store);
    expect(porta).toBeDefined();
    expect(porta!.kind).toBe('door');
    expect(porta!.hostId).toBe('w1');
    expect(porta!.offset).toBeCloseTo(2, 9);
  });

  it('no vazio não grava, e o aviso é da ferramenta de esquadria', () => {
    const { store, env } = ambienteEmCorte('frente');
    const mensagens: string[] = [];
    env.say = (m) => mensagens.push(m);
    const t = tool('door', env);
    t.click({ raw: { x: 4, y: 5 }, shift: false, ctrl: false, alt: false });
    expect(aberturas(store)).toHaveLength(0);
    expect(mensagens.some((m) => /parede|wall/i.test(m))).toBe(true);
  });
});
