import { describe, expect, it } from 'vitest';
import { buildBeamSchedule, buildColumnSchedule, buildFootingSchedule } from '@hestia/engine';
import { createEmptyProject, formatQuantity, makeBeam, makeColumn, makeFooting, unitsOf, type Project } from '@hestia/model';
import { scheduleTableContent, scheduleTablePartsOf, scheduleTableSizeMm } from './scheduleTables.ts';

function projeto(n: number): Project {
  const p = createEmptyProject();
  const elements: Record<string, unknown> = {};
  let order = 0;
  const por = (e: object & { id?: string }): void => {
    elements[e.id!] = { ...e, order: order++ };
  };
  for (let i = 0; i < n; i++) {
    const at = { x: (i % 40) * 4, y: Math.floor(i / 40) * 4 };
    por(makeColumn({ id: `c${i}`, typeId: i % 2 ? 'ct_conc_20x40' : 'ct_conc_30x30', levelId: 'lv_0', at, mark: `P${i + 1}` }));
    por(makeBeam({ id: `v${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: at, b: { x: at.x + 3, y: at.y }, mark: `V${i + 1}` }));
    por(makeFooting({ id: `s${i}`, typeId: 'ft_iso_100x100', levelId: 'lv_0', at, mark: `S${i + 1}` }));
  }
  return { ...p, elements: elements as Project['elements'] };
}

const view = (table: 'columns' | 'beams' | 'footings') => ({ kind: 'scheduleTable' as const, table });

describe('quadros de pilares, vigas e sapatas na prancha', () => {
  const p = projeto(5);
  const n = (q: 'length' | 'area' | 'volume', v: number, d = 2): string => formatQuantity(unitsOf(p), q, v, { decimals: d, withUnit: false });

  it('pilares: uma linha por peça e o total do mesmo cálculo do diálogo', () => {
    const s = buildColumnSchedule(p);
    const c = scheduleTableContent(p, view('columns'), 'pt');
    expect(c.title).toBe('Quadro de pilares');
    expect(c.rows).toHaveLength(6);
    expect(c.rows.at(-1)!.cells).toEqual(['Total', '5', '', '', n('volume', s.totals.volume, 3), n('area', s.totals.areaFormwork)]);
    expect(c.columns.map((x) => x.label).slice(3)).toEqual(['ALTURA (m)', 'VOLUME (m³)', 'FÔRMA (m²)']);
  });

  it('vigas: comprimento, volume e fôrma somados', () => {
    const s = buildBeamSchedule(p);
    const c = scheduleTableContent(p, view('beams'), 'pt');
    expect(c.rows.at(-1)!.cells).toEqual(['Total', '5', '', n('length', s.totals.length), n('volume', s.totals.volume, 3), n('area', s.totals.areaFormwork)]);
  });

  it('sapatas: área e volume, sem somar dimensões', () => {
    const s = buildFootingSchedule(p);
    const c = scheduleTableContent(p, view('footings'), 'pt');
    expect(c.title).toBe('Quadro de sapatas');
    expect(c.rows.at(-1)!.cells).toEqual(['Total', '5', '', n('area', s.totals.area), n('volume', s.totals.volume, 3)]);
  });

  it('projeto grande quebra em blocos como os demais e desenha todas as linhas', () => {
    const grande = projeto(600);
    const inteiro = scheduleTableSizeMm(grande, view('columns'));
    const blocos = [{ linhaInicio: 0, linhaFim: 300 }, { linhaInicio: 300, linhaFim: 601 }];
    const emBlocos = scheduleTableSizeMm(grande, { ...view('columns'), blocos });
    expect(emBlocos.w).toBeGreaterThan(inteiro.w * 2);
    expect(emBlocos.h).toBeLessThan(inteiro.h);
    const partes = scheduleTablePartsOf(grande, { id: 'v', at: { x: 0, y: 0 }, size: emBlocos, view: { ...view('columns'), blocos } } as never, { ...view('columns'), blocos });
    expect(partes.texts.some((t) => t.text === 'P600')).toBe(true);
  });
});
