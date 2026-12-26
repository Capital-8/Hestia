import { beforeEach, describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, makeTerrain, makeWall, type Project, type SheetViewport } from '@hestia/model';
import { assinaturaCenaVista3d, limparCacheVista3d, vista3dParts } from './vista3d.ts';

/* O cache da vista 3D da prancha tem de ver tudo o que entra no desenho. */

const vp: SheetViewport = { id: 'vp3d', view: { kind: '3d' }, at: { x: 10, y: 10 }, size: { w: 200, h: 150 }, scale: 100 };

function cenario(): Project {
  const p = createEmptyProject('vista3d-cache');
  const levelId = p.levels[0]!.id;
  applyCommand(p, { type: 'addWall', wall: makeWall({ id: 'w1', levelId, typeId: Object.keys(p.wallTypes)[0]!, a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }) });
  p.elements.tn1 = { ...makeTerrain({ id: 'tn1', levelId, borda: [-1, -1, 7, -1, 7, 2, -1, 2] }), order: 9 };
  return p;
}

describe('cache da vista 3D da prancha', () => {
  beforeEach(() => limparCacheVista3d());

  it('editar o terreno muda a assinatura e o desenho', () => {
    const p = cenario();
    const t = p.elements.tn1 as ReturnType<typeof makeTerrain> & { order: number };
    const q: Project = { ...p, elements: { ...p.elements, tn1: { ...t, borda: [-1, -1, 7, -1, 3, 2, -1, 2] } } };
    expect(assinaturaCenaVista3d(q, false)).not.toBe(assinaturaCenaVista3d(p, false));
    const antes = vista3dParts(p, vp);
    const depois = vista3dParts(q, vp);
    expect(depois.paths).not.toEqual(antes.paths);
    limparCacheVista3d();
    expect(vista3dParts(q, vp).paths).toEqual(depois.paths);
  });

  it('ocultar na própria vista muda o desenho e voltar recupera o anterior', () => {
    const p = cenario();
    const oculta: SheetViewport = { ...vp, view: { kind: '3d', hidden: { elements: ['w1'] } } };
    const inteira = vista3dParts(p, vp);
    expect(vista3dParts(p, oculta).paths).not.toEqual(inteira.paths);
    expect(vista3dParts(p, vp).paths).toEqual(inteira.paths);
  });
});
