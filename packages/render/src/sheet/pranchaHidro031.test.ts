import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import {
  applyCommand,
  BIBLIOTECA_MEP,
  createEmptyProject,
  familiaDaBiblioteca,
  makeWall,
  type Component,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { vista3dParts } from './vista3d.ts';

/*
 * Itens restantes da ficha hidro-031 (R1, R2, R3): prancha hidrossanitária com etiquetas curtas, isométrico das
 * instalações na vista 3D (as tubulações aparecem, não só a caixa das paredes) e título da vista dentro da moldura.
 */

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const TE = 'fam_pvc_esgoto_te';

function familia(id: string) {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

function inserir(p: Project, id: string): void {
  const f = familia(id);
  if (!p.componentFamilies?.[id]) applyCommand(p, { type: 'upsertFamily', family: structuredClone(f) });
}

function cenarioComTubulacao(): Project {
  const p = createEmptyProject('prancha-hidro-031');
  const lv = p.levels[0]!.id;
  const w = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: lv, a: { x: -0.5, y: 1.5 }, b: { x: 3.5, y: 1.5 } });
  p.elements[w.id] = { ...w, order: 1 } as never;
  p.nextOrder = 2;
  inserir(p, ESGOTO);
  inserir(p, TE);
  const tubo = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], { id: ESGOTO }, 100, { id: 'tubo1', levelId: lv })!;
  p.elements[tubo.id] = { ...tubo, order: 2 } as Component;
  const te: Component = {
    id: 'te1', kind: 'component', familyId: TE, typeId: 'dn100x50', levelId: lv, order: 3,
    x: 2, y: 0, z: 0.5, rotation: 0, mirrored: false, mark: 'T1', values: { DN: 100, DN2: 50, L: 160, A: 160, P: 160 },
  };
  p.elements[te.id] = te;
  p.nextOrder = 4;
  return p;
}

const vp3d = (over: Partial<SheetViewport> = {}): SheetViewport => ({
  id: 'v3',
  view: { kind: '3d' },
  at: { x: 20, y: 20 },
  size: { w: 180, h: 120 },
  scale: 100,
  ...over,
});

/** Mesmo cenário, com a vista 3D posta numa prancha da disciplina dada. */
function pathsNaPrancha(discipline: string, comTubo: boolean): number {
  const base = cenarioComTubulacao();
  const p: Project = comTubo ? base : { ...base, elements: { w1: base.elements.w1! } };
  const sheet = { id: 's1', number: 'H-01', name: 'x', size: 'A1', orientation: 'landscape', margin: 10, titleBlock: { project: '', client: '', author: '', date: '', revision: '' }, viewports: [vp3d()], discipline } as Sheet;
  return vista3dParts({ ...p, sheets: [sheet] }, vp3d()).paths.length;
}

describe('R2: isométrico das instalações na prancha hidrossanitária', () => {
  it('a tubulação aparece e o edifício sai da frente', () => {
    const soTubo = pathsNaPrancha('Hidrossanitário', true);
    expect(soTubo).toBeGreaterThan(0);
    // Sem tubos não há isométrico: a vista continua mostrando as paredes.
    const soParedes = pathsNaPrancha('Hidrossanitário', false);
    expect(soParedes).toBeGreaterThan(0);
    expect(soTubo).not.toBe(soParedes);
  });

  it('em prancha de outra disciplina a vista 3D continua com o edifício e os tubos', () => {
    const semTubo = pathsNaPrancha('Arquitetura', false);
    expect(pathsNaPrancha('Arquitetura', true)).toBeGreaterThan(semTubo);
  });
});
