import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, labelOf, makeBeam, makeSlab, type Slab } from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe('comando dividir laje pelas vigas', () => {
  it('rótulo e recusa id inexistente ou contorno curto sem alterar o projeto', () => {
    expect(labelOf({ type: 'splitSlabByBeams', id: 'x' })).toBe('Dividir laje pelas vigas');
    const s = new ProjectStore(createEmptyProject());
    const antes = JSON.stringify(s.project);
    expect(() => s.exec({ type: 'splitSlabByBeams', id: 'nope' })).toThrow();
    expect(() => s.exec({ type: 'splitSlabByBeams', slab: makeSlab({ id: 's', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }] }) })).toThrow();
    expect(JSON.stringify(s.project)).toBe(antes);
  });

  it('mantém tipo, armadura, furos e aceita ids explícitos', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: 2, y: 0 }, b: { x: 2, y: 4 } }) });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'orig',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(0, 0, 4, 4),
        holes: [rect(0.2, 0.2, 0.5, 0.5)],
        armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }],
      }),
    });
    s.exec({ type: 'splitSlabByBeams', id: 'orig', ids: ['p1', 'p2'], grupoLancamento: 'g1' });
    expect(s.project.elements.orig).toBeUndefined();
    const p1 = s.project.elements.p1 as Slab;
    const p2 = s.project.elements.p2 as Slab;
    expect([p1, p2].map((x) => x.kind)).toEqual(['slab', 'slab']);
    expect(p1.grupoLancamento).toBe('g1');
    expect(p2.grupoLancamento).toBe('g1');
    expect(p1.typeId).toBe('ls_mac12');
    expect(p2.armadura).toHaveLength(1);
    expect([p1, p2].flatMap((x) => x.holes ?? [])).toHaveLength(1);
  });

  it('opção dividir:false numa laje existente não altera nada', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: 2, y: 0 }, b: { x: 2, y: 4 } }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'orig', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 4), mark: 'LJ1' }) });
    const antes = JSON.stringify(s.project);
    s.exec({ type: 'splitSlabByBeams', id: 'orig', dividir: false });
    expect(JSON.stringify(s.project)).toBe(antes);
  });
});
