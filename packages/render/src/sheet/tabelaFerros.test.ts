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

describe('quadros de resumo com grade: título em célula única', () => {
  function versaoResumo(s: ProjectStore, table: 'ferros' | 'resumoAco' | 'tabelaPesos'): void {
    s.exec({ type: 'addBeam', beam: { id: 'b1', kind: 'beam', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, squint: 0, order: 1, mark: 'V1', matricula: undefined } as never });
    s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [{ papel: 'longitudinal', bitolaMm: 10, quantidade: 2, recobrimentoMm: 25, material: 'CA-50' }] } });
    void table;
  }

  it.each(['ferros', 'resumoAco', 'tabelaPesos'] as const)('nenhuma linha de coluna cruza a faixa do título em %s', (table) => {
    const s = projeto();
    versaoResumo(s, table);
    const view = { kind: 'scheduleTable' as const, table };
    const size = scheduleTableSizeMm(s.project, view, 'pt');
    const vp: SheetViewport = { id: 'v1', view, at: { x: 20, y: 20 }, size, scale: 100 };
    const partes = scheduleTablePartsOf(s.project, vp, view, 'pt');
    const titulo = partes.texts.find((t) => t.text.includes(table === 'ferros' ? 'Tabela de ferros' : table === 'resumoAco' ? 'Resumo de aço' : 'Tabela dos pesos'))!;
    expect(titulo).toBeDefined();
    const x0 = titulo.at.x;
    const x1 = x0 + titulo.text.length * titulo.sizeMm * 0.56;
    const y0 = titulo.at.y;
    const y1 = y0 + titulo.sizeMm;
    for (const p of partes.paths) {
      if (p.pts.length !== 2) continue;
      const [a, b] = p.pts;
      if (!a || !b || Math.abs(a.x - b.x) > 1e-6) continue; // só linhas verticais da grade
      if (a.x <= x0 + 0.05 || a.x >= x1 - 0.05) continue;
      const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y);
      expect(hi < y0 || lo > y1, `linha vertical em x=${a.x} cruza o título`).toBe(true);
    }
  });
});

