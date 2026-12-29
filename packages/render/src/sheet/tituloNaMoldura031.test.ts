import { createEmptyProject, sheetInnerBox, type Project, type Sheet } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { furnitureParts } from './frame.ts';

/* R3 da ficha hidro-restante: o título da vista encostada na borda não sai da moldura. */

function prancha(y: number): Sheet {
  return {
    id: 's1', number: 'H-01', name: 'Hidro', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: { project: 'p', client: '', author: '', date: '', revision: '0' },
    viewports: [{ id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 40, y }, size: { w: 100, h: 80 }, scale: 100, title: 'Titulo da vista' }],
  } as Sheet;
}

describe('R3: título da vista dentro da moldura', () => {
  it.each([10, 11, 60])('vista com a base em y = %s mm', (y) => {
    const s = prancha(y);
    const p: Project = { ...createEmptyProject('t'), sheets: [s] };
    const titulo = furnitureParts(p, s).texts.find((t) => t.text === 'Titulo da vista');
    expect(titulo).toBeDefined();
    const box = sheetInnerBox(s);
    expect(titulo!.at.y).toBeGreaterThanOrEqual(box.y0);
    expect(titulo!.at.y).toBeLessThanOrEqual(box.y1);
  });
});
