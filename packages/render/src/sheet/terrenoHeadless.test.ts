import { describe, expect, it } from 'vitest';
import { projetoTerreno } from '@hestia/engine';
import { ProjectStore, type Sheet } from '@hestia/model';
import { buildSheetDrawList } from './build.ts';

/** Prancha gerada em Node (sem boot do app) com um corte que atravessa o terreno T2: o terreno cortado tem de sair. */
describe('prancha em Node desenha o terreno cortado no corte (D-11)', () => {
  it('carrega o kernel do mesmo caminho e desenha o solo cortado no grupo do corte', () => {
    const s = new ProjectStore(projetoTerreno('T2'));
    s.exec({ type: 'addView', view: { id: 'corte', name: 'Corte T2', kind: 'section', a: { x: -1, y: 10 }, b: { x: 21, y: 10 }, depth: 12 } });
    const sheet: Sheet = {
      id: 'sh1',
      number: 'A-101',
      name: 'Corte',
      size: 'A3',
      orientation: 'landscape',
      margin: 10,
      titleBlock: { project: 'Terreno', client: '', author: '', date: '15/12/2026', revision: '0' },
      viewports: [{ id: 'v1', view: { kind: 'section', sectionId: 'corte' }, at: { x: 20, y: 20 }, size: { w: 300, h: 200 }, scale: 100 }],
    };
    s.exec({ type: 'addSheet', sheet });
    const list = buildSheetDrawList(s.project, 'sh1')!;
    const grupoCorte = list.groups[0]!;
    // O solo cortado do T2 vira faixa com hachura de terra e a linha do terreno aberta (sem a base); sem o kernel não haveria fill.
    expect(grupoCorte.fills.length).toBeGreaterThan(0);
    expect(grupoCorte.fills.some((f) => f.polygons.some((poly) => poly[0]!.length >= 4))).toBe(true);
    expect(grupoCorte.paths.some((p) => !p.closed && p.pts.length >= 2)).toBe(true);
  });
});
