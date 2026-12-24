import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeRoom, makeWall, ProjectStore, sheetInnerBox, stampBoxOf, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { buildSheetDrawList, sheetCacheStats } from '@hestia/render';
import { addSheetAction, changeSheetAction, moveViewportAction } from './sheetActions.ts';
import { addViewsAction, preventivoSheetSetAction } from './sheetInsert.ts';

type Caixa = { x0: number; y0: number; x1: number; y1: number; rotulo: string };
const cruza = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;
const caixaVista = (v: SheetViewport, titulo: boolean): Caixa => {
  const base = titulo ? 14 : 0;
  return { x0: v.at.x, x1: v.at.x + v.size.w, y0: v.at.y - base, y1: v.at.y + v.size.h, rotulo: v.view.kind + (titulo ? ' + título' : '') };
};

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Folhas MEP'));
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 0 }];
  pts.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: pts[(i + 1) % pts.length]! }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 2, y: 2.5 } }) });
  s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_inc_extintor_pqs')!) });
  return s;
}

function conferirFolha(sheet: Sheet, project: Project, stamp: Caixa): void {
  const inner = sheetInnerBox(sheet);
  const caixas = sheet.viewports.map((v) => caixaVista(v, true));
  for (const c of caixas) {
    expect(c.x0, c.rotulo).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
    expect(c.x1, c.rotulo).toBeLessThanOrEqual(inner.x1 + 1e-6);
    expect(c.y0, c.rotulo).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
    expect(c.y1, c.rotulo).toBeLessThanOrEqual(inner.y1 + 1e-6);
    expect(cruza(c, stamp), `${c.rotulo} sobre o selo`).toBe(false);
  }
  for (let i = 0; i < caixas.length; i++) for (let j = i + 1; j < caixas.length; j++) {
    expect(cruza(caixas[i]!, caixas[j]!), `${caixas[i]!.rotulo} x ${caixas[j]!.rotulo}`).toBe(false);
  }
  if (caixas.length > 0) {
    expect(Math.min(...caixas.map((c) => c.x0))).toBeCloseTo(inner.x0, 6);
    expect(Math.max(...caixas.map((c) => c.y1))).toBeCloseTo(inner.y1, 6);
  }
  expect(project).toBeDefined();
  expect(buildSheetDrawList(project, sheet.id, 'pt')).not.toBeNull();
}

describe('item 6: leiaute das folhas automáticas de instalações e preventivo', () => {
  it('vistas de instalações entram do alto à esquerda, com título reservado, sem cruzar outra nem o selo', () => {
    const s = projeto();
    const id = addSheetAction(s);
    expect(changeSheetAction(s, id, { size: 'A1', orientation: 'landscape' })).toBeNull();
    const reqs = [
      { view: { kind: 'mepLegend' as const }, scale: 100 },
      { view: { kind: 'mepTable' as const, table: 'hidraulico' as const }, scale: 100 },
      { view: { kind: 'tabelaDimensionamentoHidraulico' as const }, scale: 100 },
      { view: { kind: '3d' as const }, scale: 50 },
    ];
    expect(addViewsAction(s, id, reqs)).toHaveLength(4);
    const sheet = s.project.sheets!.find((x) => x.id === id)!;
    const stamp = stampBoxOf(s.project, sheet);
    conferirFolha(sheet, s.project, { x0: stamp.x, y0: stamp.y, x1: stamp.x + stamp.w, y1: stamp.y + stamp.h, rotulo: 'selo' });
  });

  it('conjunto automático do preventivo também parte do alto à esquerda sem caixas sobrepostas', () => {
    const s = projeto();
    const ids = preventivoSheetSetAction(s, { scale: 100 });
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const sheet = s.project.sheets!.find((x) => x.id === id)!;
      const stamp = stampBoxOf(s.project, sheet);
      conferirFolha(sheet, s.project, { x0: stamp.x, y0: stamp.y, x1: stamp.x + stamp.w, y1: stamp.y + stamp.h, rotulo: 'selo' });
    }
  });

  it('fluidez: montar, mover e alinhar folhas de instalações em projeto grande não recalcula desenhos', () => {
    const s = projeto();
    const id = addSheetAction(s);
    changeSheetAction(s, id, { size: 'A1', orientation: 'landscape' });
    addViewsAction(s, id, [
      { view: { kind: 'mepLegend' as const, levelId: 'lv_0' }, scale: 100 },
      { view: { kind: 'mepTable' as const, table: 'hidraulico' as const }, scale: 100 },
      { view: { kind: 'tabelaDimensionamentoHidraulico' as const }, scale: 100 },
    ]);
    sheetCacheStats.clear();
    const t0 = performance.now();
    buildSheetDrawList(s.project, id, 'pt');
    const quente0 = performance.now() - t0;
    const misses = sheetCacheStats.parts().misses;
    const hits = sheetCacheStats.parts().hits;
    const sheet0 = s.project.sheets!.find((x) => x.id === id)!;
    const vp0 = sheet0.viewports[0]!;
    expect(moveViewportAction(s, id, vp0.id, { x: vp0.at.x + 3, y: vp0.at.y + 2 })).toBeNull();
    for (let i = 0; i < 10; i++) buildSheetDrawList(s.project, id, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(misses);
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(hits + 30);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(quente0).toBeLessThan(3000);
  });
});
