import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeColumn, type SheetViewport } from '@hestia/model';
import { paperTableHeightMm } from './paperTable.ts';
import { scheduleTablePartsOf, scheduleTableSizeMm } from './scheduleTables.ts';

const view = { kind: 'scheduleTable', table: 'ferros' } as const;

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Tabela de ferros'));
  s.exec({
    type: 'upsertColumnType',
    columnType: {
      ...s.project.columnTypes!['ct_conc_20x40']!,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' },
      ],
    },
  });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P1' }) });
  return s;
}

const vp = (size: { w: number; h: number }): SheetViewport => ({ id: 'v1', view, at: { x: 20, y: 20 }, size, scale: 100 });

describe('tabela de ferros na prancha (paperTable)', () => {
  it('usa o tamanho das linhas e desenha título, grupo, posições, totais e cabeçalhos', () => {
    const { project } = projeto();
    const tamanho = scheduleTableSizeMm(project, view, 'pt');
    expect(tamanho.w).toBe(190);
    // 2 posições + 1 cabeçalho de grupo + 2 linhas TOTAL por bitola = 5 linhas.
    expect(tamanho.h).toBeCloseTo(paperTableHeightMm(5), 9);
    const partes = scheduleTablePartsOf(project, vp(tamanho), view, 'pt');
    const textos = partes.texts.map((t) => t.text);
    expect(textos).toContain('Tabela de ferros');
    expect(textos).toContain('P1 x 2 peças');
    expect(textos).toContain('N1');
    expect(textos).toContain('N2');
    expect(textos).toContain('12,5');
    expect(textos).toContain('294');
    expect(textos).toContain('COMP. UNIT. (cm)');
    expect(textos).toContain('COMP. TOTAL (m)');
    // A tabela não tem coluna de forma por padrão.
    expect(textos).not.toContain('FORMA');
  });

  it('sai no idioma pedido (título e cabeçalhos)', () => {
    const { project } = projeto();
    const tamanho = scheduleTableSizeMm(project, view, 'en');
    const textos = scheduleTablePartsOf(project, vp(tamanho), view, 'en').texts.map((t) => t.text);
    expect(textos).toContain('Rebar schedule');
    expect(textos).toContain('UNIT LENGTH (cm)');
    expect(textos).toContain('TOTAL LENGTH (m)');
  });
});
