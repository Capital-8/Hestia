import { describe, expect, it } from 'vitest';
import { resolveLevel, type ResolvedLevel } from '@hestia/engine';
import { ProjectStore, createEmptyProject, makeLevel, makeSlab, makeWall, type Command, type Opening, type Project } from '@hestia/model';
import { ModelScene, type Scene3DOptions } from './scene3d.ts';

const OPT: Scene3DOptions = { edges: false, shadows: false, dark: false };
const PTS = [
  { x: 0, y: 0 },
  { x: 5, y: 0 },
  { x: 5, y: 4 },
  { x: 0, y: 4 },
];
const LADOS: Array<[string, number, number]> = [
  ['a', 0, 1],
  ['b', 1, 2],
  ['c', 2, 3],
  ['d', 3, 0],
];

const abertura = (id: string, kind: 'door' | 'window', typeId: string, hostId: string, offset: number): Opening => ({
  id,
  kind,
  typeId,
  hostId,
  offset,
  flipHand: false,
  flipFacing: false,
  sillOverride: null,
  mark: '',
});

/** Três pavimentos com lajes; esquadrias no pavimento do meio (vizinhos por cota dos dois lados). */
function predio(): Project {
  const s = new ProjectStore(createEmptyProject('Aberturas'));
  const cmds: Command[] = [];
  const niveis = ['lv_0', 'lv_1', 'lv_2'];
  cmds.push({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'P2', elevation: 3 }) });
  cmds.push({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'P3', elevation: 6 }) });
  niveis.forEach((levelId, n) => {
    for (const [id, i, j] of LADOS) cmds.push({ type: 'addWall', wall: makeWall({ id: `${id}${n}`, typeId: 'wt_alv14', levelId, a: PTS[i]!, b: PTS[j]! }) });
    cmds.push({ type: 'addSlab', slab: makeSlab({ id: `l${n}`, typeId: 'ls_mac12', levelId, boundary: PTS }) });
  });
  s.exec({ type: 'batch', commands: cmds });
  s.exec({ type: 'addOpening', opening: abertura('d1', 'door', 'ot_p80', 'a1', 1) });
  s.exec({ type: 'addOpening', opening: abertura('j1', 'window', 'ot_j120', 'c1', 2) });
  s.exec({ type: 'addOpening', opening: abertura('j2', 'window', 'ot_j120', 'c1', 4) });
  s.exec({ type: 'addOpening', opening: abertura('j3', 'window', 'ot_j120', 'b0', 2) });
  return s.project;
}

const niveisDe = (p: Project): ResolvedLevel[] => p.levels.map((l) => resolveLevel(p, l.id));

const realcados = (ms: ModelScene): number => (ms['realces'] as unknown as { sobreposicoesNoAr(s: 'sel'): unknown[] }).sobreposicoesNoAr('sel').length;

describe('realce da seleção com a malha refeita', () => {
  it('continua aceso depois de remontar o nível, sem novo `highlight`', () => {
    const p0 = predio();
    const s = new ProjectStore(p0);
    s.exec({ type: 'updateElements', ids: ['b1'], patch: { height: 2.4 } });
    const cena = new ModelScene();
    cena.update(p0, niveisDe(p0), OPT);
    cena.highlight(['b1'], null);
    const antes = realcados(cena);
    expect(antes).toBeGreaterThan(0);
    cena.update(s.project, niveisDe(s.project), OPT);
    expect(realcados(cena)).toBe(antes);
    cena.highlight([], null);
    cena.update(p0, niveisDe(p0), OPT);
    expect(realcados(cena)).toBe(0);
    cena.dispose();
  });

  it('continua aceso no caminho rápido das esquadrias', () => {
    const p0 = predio();
    const s = new ProjectStore(p0);
    s.exec({ type: 'deleteElements', ids: ['j1'] });
    const cena = new ModelScene();
    cena.update(p0, niveisDe(p0), OPT);
    cena.highlight(['c1'], null);
    expect(cena.atualizarAberturas(s.project, p0, 'lv_1', ['c1'], resolveLevel(s.project, 'lv_1'), OPT)).toBe(true);
    expect(realcados(cena)).toBeGreaterThan(0);
    cena.dispose();
  });
});
