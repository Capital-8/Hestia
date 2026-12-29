import { describe, expect, it } from 'vitest';
import { BUILTIN_STAMPS, PRO_STAMPS, STAMP_STYLES, aplicarEstiloDoSelo, gridCells, seloComoQuadro, createEmptyProject, type StampGridEl, type StampStyleId, type StampTemplate } from '@hestia/model';
import { stampPreviewParts } from '@hestia/render';
import { sampleSheet } from '../ui/dialogs/stampEditorParts.tsx';

const ready = [...PRO_STAMPS, ...BUILTIN_STAMPS.filter((t) => !PRO_STAMPS.includes(t))];
const project = createEmptyProject();
const sheet = sampleSheet(project, (k) => k);
const cellsOf = (t: StampTemplate) => t.elements.filter((e): e is StampGridEl => e.kind === 'grid').flatMap((g) => gridCells(g));
const drawn = (t: StampTemplate): string => JSON.stringify(stampPreviewParts(project, t, sheet, 'pt'));

describe('estilos do selo em todo selo pronto', () => {
  it.each(ready.map((t) => [t.id, t] as const))('%s: os quatro estilos desenham diferente e mudam o esperado', (_id, stamp) => {
    const base = seloComoQuadro(stamp);
    const of = (id: StampStyleId): StampTemplate => aplicarEstiloDoSelo(base, id);
    const all = STAMP_STYLES.map((s) => drawn(of(s.id)));
    expect(new Set(all).size).toBe(STAMP_STYLES.length);
    expect(cellsOf(of('technical')).some((c) => c.bold)).toBe(true);
    expect(cellsOf(of('highlight')).some((c) => c.fill === '#d6e0ec' && c.color === '#0b2545')).toBe(true);
    expect(cellsOf(of('dark')).some((c) => c.fill === '#1f2933' && c.color === '#ffffff')).toBe(true);
    expect(cellsOf(of('light')).some((c) => c.fill)).toBe(false);
    expect(of('light').frameMm ?? 0).toBeLessThan(of('technical').frameMm ?? 0);
    for (const id of ['highlight', 'dark'] as const) expect(drawn(of(id))).toContain(id === 'highlight' ? '#d6e0ec' : '#1f2933');
  });
});
