import { describe, expect, it, vi } from 'vitest';

vi.mock('@hestia/render', async (orig) => {
  const real = await orig<typeof import('@hestia/render')>();
  return { ...real, buildSectionDrawList: vi.fn(real.buildSectionDrawList) };
});

import * as render from '@hestia/render';
import { levelChipTransform, sectionLevelDragPreview } from './sectionLevelPreview.ts';
import { levelDragElevation } from './sectionLevel.ts';

const result = { length: 6, levels: [{ levelId: 'a', name: 'A', z: 0 }, { levelId: 'b', name: 'B', z: 3 }] };
const base = { result, extents: undefined, heads: undefined, levelId: 'b', scale: 100, zoom: 100, color: '#00f', text: 'B +3.40' };

describe('prévia do arrasto do nível', () => {
  it('só desloca o realce e o rótulo para a cota nova: não monta a lista do corte', () => {
    const antes = vi.mocked(render.buildSectionDrawList).mock.calls.length;
    const p = sectionLevelDragPreview({ ...base, z: 3.4 });
    expect(vi.mocked(render.buildSectionDrawList).mock.calls.length).toBe(antes);
    // A linha cheia está na cota da prévia e o rótulo fica na ponta da linha, nessa cota.
    expect(p.strokes[0]!.pts.every((q) => q.y === 3.4)).toBe(true);
    expect(p.chip).toEqual({ at: { x: 6.5, y: 3.4 }, text: 'B +3.40' });
  });

  it('com a cabeça deslocada da vista, o rótulo acompanha a cabeça na cota nova', () => {
    const p = sectionLevelDragPreview({ ...base, z: 3.4, heads: { b: { dx: 0.4, dy: 0.5 } } });
    expect(p.chip.at).toEqual({ x: 6.9, y: 3.9 });
    expect(p.strokes[0]!.pts.at(-1)).toEqual({ x: 6.9, y: 3.9 });
  });

  it('o resultado do arrasto é a cota inicial somada ao deslocamento do mouse, ao centímetro', () => {
    expect(levelDragElevation(3, 1, 1.4)).toBe(3.4);
    expect(levelDragElevation(3, 1, 0.6)).toBe(2.6);
    expect(levelDragElevation(3, 1, 1.004)).toBe(3);
  });

  it('o rótulo fica acima e à direita da ponta, na tela', () => {
    const v = { cx: 0, cy: 0, zoom: 100, width: 800, height: 600 };
    const s = render.worldToScreen(v, { x: 1, y: 1 });
    expect(levelChipTransform(v, { x: 1, y: 1 })).toBe(`translate3d(${s.x + 14}px, ${s.y - 10}px, 0) translate(0, -100%)`);
  });
});
