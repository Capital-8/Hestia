import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeColumn, type SheetViewport } from '@hestia/model';
import { paginarTabelaLinhas, TABELA_BLOCO_ESPACO_MM } from './tabelaPaginacao.ts';
import { scheduleTableContent, scheduleTablePartsOf, scheduleTableSizeMm } from './scheduleTables.ts';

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
  return s;
}

describe('paginação da tabela de ferros (largura/altura da folha)', () => {
  it('quebra em blocos lado a lado quando a altura não basta e continua em outra folha quando os blocos não cabem', () => {
    // Folha útil 400×277 mm, tabela 190 mm de largura:
    // altura de até 55 linhas por bloco (24 + 55×4,6 = 277) e 2 blocos por folha ((400+4)/(190+4) = 2).
    const duas = paginarTabelaLinhas(72, 190, { larguraUtilMm: 400, alturaUtilMm: 277 });
    expect(duas.linhasPorBloco).toBe(36);
    expect(duas.blocosPorPagina).toBe(2);
    expect(duas.paginas).toHaveLength(1);
    expect(duas.paginas[0]!.blocos.map((b) => [b.linhaInicio, b.linhaFim])).toEqual([[0, 36], [36, 72]]);
    expect(duas.paginas[0]!.larguraMm).toBeCloseTo(2 * 190 + TABELA_BLOCO_ESPACO_MM, 9);
    expect(duas.paginas[0]!.larguraMm).toBeLessThanOrEqual(400);
    expect(duas.paginas[0]!.alturaMm).toBeCloseTo(24 + 36 * 4.6, 9);
    expect(duas.paginas[0]!.alturaMm).toBeLessThanOrEqual(277);

    const varias = paginarTabelaLinhas(150, 190, { larguraUtilMm: 400, alturaUtilMm: 277 });
    expect(varias.blocosPorPagina).toBe(2);
    expect(varias.paginas).toHaveLength(2);
    expect(varias.paginas[0]!.blocos.map((b) => [b.linhaInicio, b.linhaFim])).toEqual([[0, 50], [50, 100]]);
    expect(varias.paginas[1]!.blocos.map((b) => [b.linhaInicio, b.linhaFim])).toEqual([[100, 150]]);
    expect(varias.paginas[1]!.larguraMm).toBe(190);
    // O total fica no último bloco, sem repetir linhas.
    expect(varias.paginas.at(-1)!.blocos.at(-1)!.linhaFim).toBe(150);
  });

  it('recusa a quebra quando nem uma coluna cabe na largura ou na altura útil', () => {
    expect(paginarTabelaLinhas(10, 190, { larguraUtilMm: 150, alturaUtilMm: 277 }).paginas).toEqual([]);
    expect(paginarTabelaLinhas(10, 190, { larguraUtilMm: 400, alturaUtilMm: 20 }).paginas).toEqual([]);
    expect(paginarTabelaLinhas(10, 190, { larguraUtilMm: 400, alturaUtilMm: 277, espacoBlocoMm: 20 }).blocosPorPagina).toBe(2);
  });

  it('repete título e cabeçalho em cada bloco e desenha o total só no bloco do fim', () => {
    const { project } = projeto();
    const base = { kind: 'scheduleTable', table: 'ferros' } as const;
    const total = scheduleTableContent(project, base, 'pt');
    expect(total.rows).toHaveLength(5);
    const view = { ...base, blocos: [{ linhaInicio: 0, linhaFim: 2 }, { linhaInicio: 2, linhaFim: 5 }] };
    const tamanho = scheduleTableSizeMm(project, view, 'pt');
    expect(tamanho.w).toBeCloseTo(2 * 190 + TABELA_BLOCO_ESPACO_MM, 9);
    // O 2º bloco começa no meio do grupo: ganha a linha da marca com "(continuação)" (3 + 1 linhas).
    expect(tamanho.h).toBeCloseTo(24 + 4 * 4.6, 9);
    const vp: SheetViewport = { id: 'v1', view, at: { x: 20, y: 20 }, size: tamanho, scale: 100 };
    const partes = scheduleTablePartsOf(project, vp, view, 'pt');
    const textos = partes.texts.map((t) => t.text);
    expect(textos.filter((t) => t === 'P1 (continuação)')).toHaveLength(1);
    expect(textos.filter((t) => t === 'Tabela de ferros')).toHaveLength(2);
    expect(textos.filter((t) => t === 'COMP. UNIT. (cm)')).toHaveLength(2);
    expect(textos.filter((t) => t === 'COMP. TOTAL (m)')).toHaveLength(2);
    expect(textos.filter((t) => t === 'N1')).toHaveLength(1);
    expect(textos.filter((t) => t === 'N2')).toHaveLength(1);
    expect(textos.filter((t) => t === 'TOTAL')).toHaveLength(2);
  });

  it('tabela dos pesos sai como quadro próprio, por bitola, com total e acréscimo opcional', () => {
    const { project } = projeto();
    const view = { kind: 'scheduleTable', table: 'tabelaPesos', perdaPct: 10 } as const;
    const tamanho = scheduleTableSizeMm(project, view, 'pt');
    const vp: SheetViewport = { id: 'v2', view, at: { x: 10, y: 10 }, size: tamanho, scale: 100 };
    const textos = scheduleTablePartsOf(project, vp, view, 'pt').texts.map((t) => t.text);
    expect(textos).toContain('Tabela dos pesos');
    expect(textos).toContain('PESO (kg) +10,00%');
    expect(textos).toContain('Total');
    // 2 bitolas + 1 total = 3 linhas: 24 + 3×4,6 = 37,8 mm.
    expect(tamanho.h).toBeCloseTo(24 + 3 * 4.6, 9);
  });
});
