import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeBeam, makeColumn, makeFooting } from '@hestia/model';
import {
  beamScheduleToCsv,
  buildBeamSchedule,
  buildColumnSchedule,
  buildFootingSchedule,
  columnScheduleToCsv,
  footingScheduleToCsv,
} from './index.ts';

describe('item 2: coluna Marca das tabelas usa a marca estrutural', () => {
  it('pilares, vigas e sapatas mostram P/V/S/B numerados mesmo com o campo antigo vazio', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, mark: '', marca: 'P1' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, mark: 'ANTIGO', marca: 'P2' }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, mark: '', marca: 'V1' }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_150x150', levelId: 'lv_0', at: { x: 0, y: 0 }, mark: '', marca: 'S1' }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'fb1', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 2, y: 0 }, mark: '', marca: 'B1' }) });
    const p = s.project;
    const cols = buildColumnSchedule(p);
    expect(cols.rows.map((r) => r.mark).sort()).toEqual(['P1', 'P2']);
    expect(columnScheduleToCsv(cols)).toContain('P1;');
    expect(columnScheduleToCsv(cols)).not.toContain('ANTIGO;');
    const beams = buildBeamSchedule(p);
    expect(beams.rows.map((r) => r.mark)).toEqual(['V1']);
    expect(beamScheduleToCsv(beams)).toContain('V1;');
    const foots = buildFootingSchedule(p);
    expect(foots.rows.map((r) => r.mark).sort()).toEqual(['B1', 'S1']);
    expect(footingScheduleToCsv(foots)).toContain('S1;');
    expect(footingScheduleToCsv(foots)).toContain('B1;');
  });

  it('sem marca estrutural mantém o campo antigo (compatibilidade)', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, mark: 'P9' }) });
    expect(buildColumnSchedule(s.project).rows[0]?.mark).toBe('P9');
  });
});
