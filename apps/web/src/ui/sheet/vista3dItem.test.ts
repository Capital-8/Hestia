import { describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, makeWall, type Project, type SheetViewport } from '@hestia/model';
import { construirVetoresVista3d, limparCacheVista3d, prepararCenaVetorial, vista3dParts } from '@hestia/render';
import { calcularItemVista3d, partesDoItemVista3d, type CenaPara } from './vista3dItem.ts';

/* A vista 3D calculada para a tela tem de ser a mesma que sai no PDF (caminho síncrono). */

const cenaPara: CenaPara = (q, iso) => {
  const v = construirVetoresVista3d(q, iso);
  return v ? prepararCenaVetorial(v) : null;
};

function cenario(): Project {
  const p = createEmptyProject('vista3d-item');
  const levelId = p.levels[0]!.id;
  const typeId = Object.keys(p.wallTypes)[0]!;
  applyCommand(p, { type: 'addWall', wall: makeWall({ id: 'w1', levelId, typeId, a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }) });
  applyCommand(p, { type: 'addWall', wall: makeWall({ id: 'w2', levelId, typeId, a: { x: 6, y: 0 }, b: { x: 6, y: 4 } }) });
  return p;
}

describe('vista 3D da prancha na tela', () => {
  it.each([undefined, { elements: ['w2'] }])('igual ao PDF (ocultos na vista: %o)', (hidden) => {
    limparCacheVista3d();
    const p = cenario();
    const vp: SheetViewport = { id: 'vp', view: { kind: '3d', ...(hidden ? { hidden } : {}) }, at: { x: 10, y: 10 }, size: { w: 200, h: 150 }, scale: 100 };
    const tela = partesDoItemVista3d(calcularItemVista3d(p, vp, cenaPara), vp);
    expect(tela.paths.length).toBeGreaterThan(0);
    expect(tela.paths).toEqual(vista3dParts(p, vp).paths);
  });
});
