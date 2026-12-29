import { describe, expect, it } from 'vitest';
import { createEmptyProject, defaultStairTypeId, makeLevel, makeStair, projectSheets, sheetOf, type StairRun } from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { criarPranchaDetalhamento } from './pranchaDetalhamento.ts';
import { ProjectStore } from '@hestia/model';

const PT = { lang: 'pt' as const };

function storeComEscada(): ProjectStore {
  const p = createEmptyProject('Prancha com escada');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 2.8 })];
  const s = new ProjectStore(p);
  const run: StairRun = {
    id: 'r1', kind: 'run',
    boundaryLeft: [{ a: { x: 0, y: 0 }, b: { x: 0, y: 4.48 }, sag: 0 }],
    boundaryRight: [{ a: { x: 1.2, y: 0 }, b: { x: 1.2, y: 4.48 }, sag: 0 }],
    risers: Array.from({ length: 16 }, (_, i) => ({ a: { x: 0, y: i * 0.28 }, b: { x: 1.2, y: i * 0.28 }, sag: 0 })),
    path: [],
  };
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [run], mark: 'ESC-01' }) });
  return s;
}

describe('reprovados do 2º julgamento: escada nas folhas', () => {
  it('a prancha de detalhamento automática inclui a escada com o corte e a tabela de ferros', () => {
    const s = storeComEscada();
    const r = criarPranchaDetalhamento(s, { today: new Date(2026, 11, 23) });
    expect(r.elementos).toBe(1);
    expect(r.viewports).toBeGreaterThan(0);
    const sheet = sheetOf(s.project, r.sheetId)!;
    const doElemento = sheet.viewports.filter((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === 'st1');
    expect(doElemento.length).toBeGreaterThan(0);
    expect(doElemento.some((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'corte-A')).toBe(true);
    const textos = buildSheetDrawList(s.project, sheet.id, 'pt')!.groups.flatMap((g) => g.texts.map((x) => x.text));
    expect(textos.some((x) => x.includes('ESC-01'))).toBe(true);
    expect(projectSheets(s.project)).toHaveLength(1);
    // Pedir de novo não duplica a escada.
    const de_novo = criarPranchaDetalhamento(s, { today: new Date(2026, 11, 23) });
    expect(de_novo.viewports).toBe(0);
    void PT;
  }, 60_000);
});
