import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeColumn } from '@hestia/model';
import { buildSheetDrawList, scheduleTableSizeMm } from '@hestia/render';
import { gruposDeVistas } from './sheetInsertSources.ts';
import { colocarTabelaFerrosNaPrancha } from './tabelaFerrosSheet.ts';

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Tabela de ferros'));
  s.exec({
    type: 'upsertColumnType',
    columnType: {
      ...s.project.columnTypes!['ct_conc_20x40']!,
      armadura: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' }],
    },
  });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  return s;
}

describe('tabela de ferros: inserção na prancha e lista de vistas', () => {
  it('aparece na lista de vistas quando há elemento marcado com armadura e coloca na prancha (cria uma se não houver)', () => {
    const s = projeto();
    const tabelas = gruposDeVistas(s.project, 'pt').find((g) => g.tipo === 'schedule')?.fontes ?? [];
    expect(tabelas.some((f) => f.key === 'sched:ferros')).toBe(true);

    const r = colocarTabelaFerrosNaPrancha(s);
    expect(r.criouPrancha).toBe(true);
    const sheet = s.project.sheets?.[0];
    expect(sheet?.viewports[0]?.view).toEqual({ kind: 'scheduleTable', table: 'ferros' });
    const lista = buildSheetDrawList(s.project, sheet!.id)!;
    const textos = lista.groups.flatMap((g) => g.texts.map((t) => t.text));
    expect(textos).toContain('Tabela de ferros');
    expect(textos).toContain('N1');

    // Com a margem de encadernação as duas tabelas de 190 mm não cabem lado a lado na A3; aqui interessa a mesma prancha.
    s.exec({ type: 'updateSheet', id: sheet!.id, patch: { margins: undefined } });
    const r2 = colocarTabelaFerrosNaPrancha(s, sheet!.id);
    expect(r2.criouPrancha).toBe(false);
    expect(r2.sheetId).toBe(sheet!.id);
    expect(s.project.sheets![0]!.viewports).toHaveLength(2);
    const tamanho = scheduleTableSizeMm(s.project, { kind: 'scheduleTable', table: 'ferros' }, 'pt');
    expect(tamanho.w).toBe(190);
  });
});
