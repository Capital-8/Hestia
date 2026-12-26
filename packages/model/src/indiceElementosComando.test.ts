import { describe, expect, it } from 'vitest';
import { createEmptyProject, ProjectStore, type Command, type Project } from './index.ts';

/* O índice de relações é montado do projeto anterior ao comando. Vários comandos no mesmo rascunho (lote) têm de enxergar o que os anteriores criaram. */

function base(): { p: Project; levelId: string; parede: Command; porta: Command } {
  const p = createEmptyProject();
  const levelId = p.levels[0]!.id;
  const wallTypeId = Object.keys(p.wallTypes)[0]!;
  const openingTypeId = Object.values(p.openingTypes).find((t) => t.kind === 'door')!.id;
  const parede = {
    type: 'addWall',
    wall: { id: 'w1', kind: 'wall', levelId, typeId: wallTypeId, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8, baseOffset: 0, joinStart: { allow: true }, joinEnd: { allow: true } },
  } as unknown as Command;
  const porta = {
    type: 'addOpening',
    opening: { id: 'd1', kind: 'door', hostId: 'w1', typeId: openingTypeId, offset: 2, flipFacing: false, flipHand: false, order: 0 },
  } as unknown as Command;
  return { p, levelId, parede, porta };
}

describe('índice de elementos dentro de um lote', () => {
  it('apagar no mesmo lote a parede recém-criada leva a porta junto', () => {
    const { p, parede, porta } = base();
    const store = new ProjectStore(p);
    store.exec({ type: 'batch', commands: [parede, porta, { type: 'deleteElements', ids: ['w1'] }] });
    expect(store.project.elements.w1).toBeUndefined();
    expect(store.project.elements.d1).toBeUndefined();
  });

  it('espelhar no mesmo lote vira a face da porta recém-criada', () => {
    const { p, parede, porta } = base();
    const store = new ProjectStore(p);
    store.exec({ type: 'batch', commands: [parede, porta, { type: 'transform', ids: ['w1'], transform: { kind: 'mirror', a: { x: 0, y: -1 }, b: { x: 1, y: -1 } } }] });
    expect((store.project.elements.d1 as { flipFacing: boolean }).flipFacing).toBe(true);
  });
});
