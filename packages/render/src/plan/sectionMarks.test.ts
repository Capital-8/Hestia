import { describe, expect, it } from 'vitest';
import type { SectionView } from '@hestia/model';
import { LIGHT } from './types.ts';
import { sectionMarkOps, sectionMarksOf } from './sectionMarks.ts';
import type { PlanPaint } from './style.ts';

describe('marcas de corte na planta', () => {
  it('a seta de cada ponta aponta para a esquerda de a→b (lado de visão do corte)', () => {
    // a→b ao longo de +x: a esquerda é +y. As pontas da seta devem ficar em y > 0.
    const m = sectionMarkOps({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }, LIGHT);
    const pts = m.fills.flatMap((f) => f.polygons[0]![0]!);
    expect(m.fills.length).toBeGreaterThanOrEqual(2);
    for (const p of pts) expect(p.y).toBeGreaterThanOrEqual(0);
    expect(Math.max(...pts.map((p) => p.y))).toBeGreaterThan(0);
  });

  it('traço-ponto vira segmentos curtos, sem cobrir a linha inteira', () => {
    const m = sectionMarkOps({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }, LIGHT);
    const dashes = m.strokes.filter((s) => s.pts.length === 2 && s.pts[0]!.y === 0 && s.pts[1]!.y === 0);
    expect(dashes.length).toBeGreaterThan(4);
    const covered = dashes.reduce((acc, s) => acc + Math.abs(s.pts[1]!.x - s.pts[0]!.x), 0);
    expect(covered).toBeLessThan(4);
  });

  it('o nome e a prancha aparecem nas duas pontas quando a marca é de projeto, e não na pré-visualização', () => {
    const placed = sectionMarkOps({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, label: 'Corte A', sheetLabel: 'A101' }, LIGHT);
    expect(placed.labels.map((l) => l.text)).toEqual(['A101', 'Corte A', 'A101', 'Corte A']);
    const semPrancha = sectionMarkOps({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, label: 'Corte A' }, LIGHT);
    expect(semPrancha.labels.map((l) => l.text)).toEqual(['-', 'Corte A', '-', 'Corte A']);
    const preview = sectionMarkOps({ a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, label: 'Corte A', dashed: true }, LIGHT);
    expect(preview.labels).toHaveLength(0);
  });

  it('linha de comprimento zero não gera nada', () => {
    const m = sectionMarkOps({ a: { x: 1, y: 1 }, b: { x: 1, y: 1 } }, LIGHT);
    expect(m.strokes).toHaveLength(0);
    expect(m.fills).toHaveLength(0);
  });

  it('a planta respeita visibilidade, cor, espessura e seleção da categoria anotação', () => {
    const paint = { visible: true, color: '#123456', cutPx: 2, projPx: 1 } as PlanPaint;
    const view: SectionView = { id: 'v1', name: 'Corte A', kind: 'section', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, depth: 5 };
    const p = { views: [view], elements: {} };
    const normal = sectionMarksOf(p, LIGHT, paint, 100);
    expect(normal.strokes[0]!.color).toBe('#123456');
    expect(normal.strokes[0]!.widthPx).toBe(2);
    expect(normal.labels[0]!.papel!.fontMm).toBeGreaterThan(0);
    const selected = sectionMarksOf(p, LIGHT, paint, 100, ['v1']);
    expect(selected.strokes[0]!.color).toBe(LIGHT.select);
    const hidden = sectionMarksOf(p, LIGHT, { ...paint, visible: false }, 100);
    expect(hidden.strokes).toHaveLength(0);
    expect(sectionMarksOf({ views: [{ ...view, mark: { visible: false } }], elements: {} }, LIGHT, paint, 100).strokes).toHaveLength(0);
  });
});

describe('pino da elevação na planta (compartilhado com prancha e PDF)', () => {
  it('desenha um único pino preenchido (polígono ponta+tangentes+arco) e um círculo, com nome e prancha dentro', () => {
    const m = sectionMarkOps({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, label: 'Norte', sheetLabel: 'A101', elevation: true }, LIGHT, { scale: 100 });
    expect(m.fills).toHaveLength(1);
    const ring = m.fills[0]!.polygons[0]![0]!;
    // O vértice fica a 1,6 raio do centro, do lado de visão (+y); o círculo tem no mínimo 9 mm de diâmetro de papel.
    const tip = ring[0]!;
    const circulos = m.strokes.filter((s) => s.closed);
    expect(circulos).toHaveLength(1);
    const pts = circulos[0]!.pts;
    const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length;
    const cy = pts.reduce((a, q) => a + q.y, 0) / pts.length;
    const r = Math.hypot(pts[0]!.x - cx, pts[0]!.y - cy);
    expect(r).toBeGreaterThanOrEqual(0.45 - 1e-9);
    expect(tip.x).toBeCloseTo(cx);
    expect(tip.y - cy).toBeCloseTo(r * 1.6);
    expect(m.labels.map((l) => l.text).sort()).toEqual(['A101', 'Norte']);
  });
});
