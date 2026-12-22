import { describe, expect, it } from 'vitest';
import { sheetInnerBox, sheetOf } from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { addSheetAction, addViewAction, fitSizeMm } from './sheetActions.ts';
import { buildBigProject } from './pranchasFixture.ts';

describe('moldura da planta na prancha com margem de encadernação', () => {
  it('fica dentro da área útil e os marcadores de corte saem inteiros', () => {
    const store = buildBigProject({ levels: 2, rooms: 2 });
    const view = { kind: 'plan', levelId: 'lv_0' } as const;
    const full = fitSizeMm(store.project, view, 100, 15)!;
    const bare = fitSizeMm(store.project, view, 100, 15, false)!;
    expect(full.w).toBeGreaterThan(bare.w);
    const id = addSheetAction(store);
    addViewAction(store, id, view, 100, true);
    const s = sheetOf(store.project, id)!;
    const v = s.viewports[0]!;
    const inner = sheetInnerBox(s);
    expect(v.at.x).toBeGreaterThanOrEqual(inner.x0);
    expect(v.at.x + v.size.w).toBeLessThanOrEqual(inner.x1);
    const texts = buildSheetDrawList(store.project, id)!.groups[0]!.texts.filter((t) => /Corte|Elevação/.test(t.text));
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) {
      const half = (t.text.length * t.sizeMm * 0.6) / 2;
      expect(t.at.x - half, t.text).toBeGreaterThanOrEqual(v.at.x);
      expect(t.at.x + half, t.text).toBeLessThanOrEqual(v.at.x + v.size.w);
      expect(t.at.y, t.text).toBeGreaterThanOrEqual(v.at.y);
      expect(t.at.y + t.sizeMm, t.text).toBeLessThanOrEqual(v.at.y + v.size.h);
    }
  });
});
