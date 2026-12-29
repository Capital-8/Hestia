import { describe, expect, it } from 'vitest';
import { computeSection } from '@hestia/engine';
import { ProjectStore, buildTemplate, defaultPenTable, espessuraDoPoligono, type Project } from '@hestia/model';
import { LIGHT } from '../plan/types.ts';
import { partsOf } from '../sheet/convert.ts';
import { buildSectionDrawList } from './build.ts';
import { PISO_AFINADA_MM } from './largurasDoCorte.ts';

/** Corte atravessando uma janela: o contorno fica na pena definida e só o que não cabe dentro do vão afina (sem bloco preto). */
function projeto(escala: number, fortes: boolean): { p: Project; corte: { a: { x: number; y: number }; b: { x: number; y: number }; depth: number }; pena: number } {
  const s = new ProjectStore(buildTemplate('house2'));
  const table = defaultPenTable('fixed');
  if (fortes) table.rows['window.cut'] = { mm: 0.7 };
  s.exec({ type: 'setProjectGraphics', patch: { penTable: table } as never });
  s.exec({ type: 'setSectionGraphics', patch: { scale: escala } });
  const els = Object.values(s.project.elements);
  const o = els.find((x) => x.kind === 'window') as { hostId: string; offset: number };
  const w = s.project.elements[o.hostId] as unknown as { a: { x: number; y: number }; b: { x: number; y: number } };
  const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const u = { x: (w.b.x - w.a.x) / len, y: (w.b.y - w.a.y) / len };
  const c = { x: w.a.x + u.x * o.offset, y: w.a.y + u.y * o.offset };
  return { p: s.project, corte: { a: { x: c.x + u.y, y: c.y - u.x }, b: { x: c.x - u.y, y: c.y + u.x }, depth: 0.05 }, pena: table.rows['window.cut'].mm };
}

describe.each([[50, false], [75, false], [100, false], [50, true], [75, true], [100, true]])('janela cortada em 1:%i (penas fortes: %s)', (escala, fortes) => {
  const { p, corte, pena } = projeto(escala, fortes);
  const l = buildSectionDrawList({ project: p, section: computeSection(p, corte), viewport: { cx: 1, cy: 1.5, zoom: 100, width: 900, height: 700 }, theme: LIGHT, dark: false, showGrid: false });
  const afinadas = l.strokes.filter((s) => s.afinadaDe);

  it('as linhas afinadas têm o piso, guardam a pena definida e cabem na peça', () => {
    expect(afinadas.length).toBeGreaterThan(0);
    for (const s of afinadas) {
      expect(s.papel!.mm).toBeGreaterThanOrEqual(PISO_AFINADA_MM - 1e-9);
      expect(s.papel!.mm).toBeLessThan(pena);
      expect(s.afinadaDe!.papel!.mm).toBeCloseTo(pena, 6);
      if (s.closed) expect((espessuraDoPoligono([s.pts]) * 1000) / escala).toBeGreaterThanOrEqual(2 * s.papel!.mm - 1e-9);
    }
  });

  it('o contorno do vão continua com a pena definida', () => {
    const largas = l.strokes.filter((s) => s.closed && s.papel && !s.afinadaDe && Math.abs(s.papel.mm - pena) < 1e-9 && s.pts.every((q) => q.y > 1 && q.y < 2.4));
    expect(largas.length).toBeGreaterThan(0);
  });

  it('o vidro que não cabe contornado sai pelo eixo', () => {
    if (escala > 50) expect(afinadas.some((s) => !s.closed && Math.abs(s.pts[0]!.x - s.pts[1]!.x) < 1e-9)).toBe(true);
  });

  it('a folha diz a pena definida dos traços afinados', () => {
    const folha = partsOf(l, (q) => ({ x: (q.x * 1000) / escala, y: (q.y * 1000) / escala }), LIGHT);
    const marcados = folha.paths.filter((s) => s.afinadaDeMm !== undefined);
    expect(marcados.length).toBe(afinadas.length);
    for (const s of marcados) expect(s.widthMm).toBeLessThan(s.afinadaDeMm!);
  });
});
