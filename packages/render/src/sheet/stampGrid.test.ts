import { describe, expect, it } from 'vitest';
import { createEmptyProject, mergeGridCells, newGrid, setGridCell, type Project, type Sheet, type StampGridEl, type StampTemplate } from '@hestia/model';
import { stampParts, stampPreviewParts } from './stamp.ts';
import { layoutCell, textUnits } from './stampGrid.ts';
import type { ViewportParts } from './types.ts';

const sheet = (): Sheet => ({ id: 's1', number: '01', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10, titleBlock: { project: 'Obra', client: 'C', author: 'A', date: '01/01/2026', revision: 'R00' }, viewports: [], stamp: { templateId: 'stp_1' } });
const tpl = (g: StampGridEl): StampTemplate => ({ id: 'stp_1', name: 'Meu', w: 120, h: 40, frameMm: 0, fill: false, elements: [g] });
const draw = (p: Project, t: StampTemplate): ViewportParts => {
  const out: ViewportParts = { fills: [], paths: [], texts: [] };
  stampParts(out, p, sheet(), '1:50', 'pt', t);
  return out;
};

describe('desenho do quadro', () => {
  it('não risca a divisória dentro da célula juntada', () => {
    const g = newGrid('g', { x: 0, y: 0, w: 60, h: 20 }, 2, 2);
    expect(draw(createEmptyProject(), tpl(g)).paths).toHaveLength(6);
    const merged = mergeGridCells(g, { r0: 0, c0: 0, r1: 0, c1: 1 });
    const v = draw(createEmptyProject(), tpl(merged)).paths.filter((s) => s.pts[0]!.x === s.pts[1]!.x);
    // As duas bordas e a metade de baixo da divisória.
    expect(v.map((s) => Math.abs(s.pts[1]!.y - s.pts[0]!.y)).sort((a, b) => a - b)).toEqual([10, 20, 20]);
  });

  it('imprime o campo criado com o nome como rótulo e o valor do projeto', () => {
    const p: Project = { ...createEmptyProject(), stampFields: [{ id: 'f1', name: 'Alvará', value: '123/2026' }] };
    const g = setGridCell(newGrid('g', { x: 0, y: 0, w: 60, h: 20 }, 1, 1), { r: 0, c: 0, field: 'custom:f1' });
    expect(draw(p, tpl(g)).texts.map((t) => t.text)).toEqual(['Alvará', '123/2026']);
    // Campo excluído não deixa nada escrito; sem valor fica só o rótulo na folha e o nome de exemplo na prévia.
    expect(draw(createEmptyProject(), tpl(g)).texts).toEqual([]);
    const empty: Project = { ...p, stampFields: [{ id: 'f1', name: 'Alvará' }] };
    expect(draw(empty, tpl(g)).texts.map((t) => t.text)).toEqual(['Alvará']);
    expect(stampPreviewParts(empty, tpl(g), sheet()).texts.map((t) => t.text)).toEqual(['Alvará', '‹Alvará›']);
  });

  it('texto longo, palavra sem espaço e célula minúscula ficam dentro da célula', () => {
    for (const box of [{ x: 10, y: 10, w: 40, h: 8 }, { x: 0, y: 0, w: 8, h: 3 }, { x: 0, y: 0, w: 100, h: 5 }]) {
      for (const value of ['Residência unifamiliar de dois pavimentos com área de lazer e muro de divisa '.repeat(3), 'WWWWMMMMWWWWMMMMWWWWMMMMWWWWMMMM', 'curto']) {
        for (const align of ['left', 'center', 'right'] as const) {
          for (const t of layoutCell(box, { label: 'Rótulo comprido do campo', value }, 3, align)) {
            const width = textUnits(t.text) * t.sizeMm;
            const x0 = t.center ? t.x - width / 2 : t.x;
            expect(x0).toBeGreaterThanOrEqual(box.x - 1e-6);
            expect(x0 + width).toBeLessThanOrEqual(box.x + box.w + 1e-6);
            expect(t.y - t.sizeMm * 0.21).toBeGreaterThanOrEqual(box.y - 1e-6);
            expect(t.y + t.sizeMm * 0.75).toBeLessThanOrEqual(box.y + box.h + 1e-6);
          }
        }
      }
    }
  });

  it('selo de 200 células desenha rápido', () => {
    let g = newGrid('g', { x: 0, y: 0, w: 120, h: 40 }, 20, 10);
    for (let r = 0; r < 20; r++) for (let c = 0; c < 10; c++) g = setGridCell(g, { r, c, field: 'project' });
    const t0 = performance.now();
    const out = draw(createEmptyProject(), tpl(g));
    expect(out.texts.length).toBeGreaterThanOrEqual(200);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
