import { describe, expect, it } from 'vitest';
import { ProjectStore, buildTemplate, type Project } from '@hestia/model';
import { comPena, tracejar } from './penas.ts';
import { planStyleOf } from './style.ts';
import { sectionStyleOf } from '../section/style.ts';
import type { StrokeOp } from './types.ts';

function projeto(rows: Record<string, unknown>, escala = 100): Project {
  const s = new ProjectStore(buildTemplate('house2'));
  s.exec({ type: 'setProjectGraphics', patch: { penTable: { mode: 'fixed', rows } } as never });
  s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { scale: escala } });
  return s.project;
}

const comprimento = (p: Array<{ x: number; y: number }>): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - p[i]!.x, q.y - p[i]!.y), 0);

describe('traço da tabela de penas', () => {
  it('divide a linha em pedaços cheios e vazios do padrão, sem perder nem inventar comprimento', () => {
    const l = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    const partes = tracejar(l, false, [2, 1]);
    expect(partes).toHaveLength(4);
    expect(comprimento(partes[0]!)).toBeCloseTo(2, 9);
    expect(partes[1]![0]!.x).toBeCloseTo(3, 9);
    expect(partes.at(-1)!.at(-1)!.x).toBeCloseTo(10, 9);
    const dobra = tracejar([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }], false, [2, 1]);
    expect(dobra.reduce((s, q) => s + comprimento(q), 0)).toBeCloseTo(4, 9);
    // anel fechado: o traço também percorre o lado de volta
    const anel = tracejar([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 3 }], true, [2, 1]);
    expect(anel.reduce((s, q) => s + comprimento(q), 0)).toBeCloseTo(8, 9);
  });

  it('traço e ponto tem três tamanhos de pedaço; contínuo tira o tracejado; projeto antigo não muda', () => {
    const p = projeto({ axis: { mm: 0.13, dash: 'dash-dot' }, hidden: { mm: 0.13, dash: 'solid' } });
    const pt = planStyleOf(p, 'lv_0', 100).paint.wall;
    const s: StrokeOp = { pts: [{ x: 0, y: 0 }, { x: 5, y: 0 }], closed: false, widthPx: 1, color: '#000000', alpha: 1, dash: [6, 3] };
    const eixo = comPena(s, 'axis', pt);
    expect(eixo.length).toBeGreaterThan(2);
    expect(eixo.every((e) => e.dash === undefined && e.papel?.mm === 0.13)).toBe(true);
    // padrão do traço e ponto em 1:100: 8 mm de papel = 0,8 m, depois 1,5 mm = 0,15 m, ponto de 0,5 mm = 0,05 m
    expect(comprimento(eixo[0]!.pts)).toBeCloseTo(0.8, 9);
    expect(comprimento(eixo[1]!.pts)).toBeCloseTo(0.05, 9);
    const cheio = comPena(s, 'hidden', pt);
    expect(cheio).toHaveLength(1);
    expect(cheio[0]!.dash).toBeUndefined();
    const solida: StrokeOp = { ...s };
    delete solida.dash;
    expect(comPena(solida, 'axis', pt)).toHaveLength(1);
    expect(comPena(s, 'axis', undefined)).toEqual([s]);
  });

  it('a cor da linha da tabela vira a cor da categoria, na planta e no corte, e a exceção da vista vence', () => {
    const p = projeto({ 'slab.cut': { mm: 0.5, color: '#336699' } });
    expect(planStyleOf(p, 'lv_0', 100).paint.slab.color).toBe('#336699');
    expect(sectionStyleOf(p, 100).paint.slab.color).toBe('#336699');
    expect(planStyleOf(p, 'lv_0', 100).paint.roof.color).toBeNull();
    const s = new ProjectStore(p);
    s.exec({ type: 'setLevelGraphics', levelId: 'lv_0', patch: { overrides: { slab: { color: '#ff0000' } } } as never });
    expect(planStyleOf(s.project, 'lv_0', 100).paint.slab.color).toBe('#ff0000');
  });
});
