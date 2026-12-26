import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makePlanta, type SheetViewport } from '@hestia/model';
import { semearViewportParts, temViewportPartsCached, sheetCacheStats } from '@hestia/render';
import { calcularViewportNoWorker } from './sheetPartsWorker.ts';

// "Ocultar o que está atrás": o que o worker da prancha já semeou no cache deixa de valer quando a caixa muda.

describe('ocultar o que está atrás: worker da prancha', () => {
  it('planta, corte e fachada: mudar a caixa invalida o desenho guardado e o worker recalcula diferente', () => {
    sheetCacheStats.clear();
    const s = new ProjectStore(createEmptyProject('Ocultar'));
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 3, y: 0 }, altura: 6, copa: 4 }) });
    for (const [id, kind] of [['corte', 'section'], ['fachada', 'elevation']] as const) {
      s.exec({ type: 'addView', view: { id, name: id, kind, a: { x: -2, y: -5 }, b: { x: 12, y: -5 }, depth: 20 } });
    }
    const vistas: SheetViewport[] = [
      { kind: 'plan', levelId: 'lv_0' } as const,
      { kind: 'section', sectionId: 'corte' } as const,
      { kind: 'section', sectionId: 'fachada' } as const,
    ].map((view, i) => ({ id: `v${i}`, view, at: { x: 15, y: 40 }, size: { w: 190, h: 200 }, scale: 100 }));
    const semear = (v: SheetViewport): string => {
      const r = calcularViewportNoWorker(s.project, v, 'pt')!;
      expect(semearViewportParts(s.project, v, 'pt', r.parts, undefined, false, r.kernelSig)).toBe(true);
      return JSON.stringify(r.parts);
    };
    const antes = vistas.map(semear);
    for (const v of vistas) expect(temViewportPartsCached(s.project, v, 'pt')).toBe(true);
    s.exec({ type: 'updatePlanta', id: 'p', patch: { ocultaAtras: false } });
    for (const v of vistas) expect(temViewportPartsCached(s.project, v, 'pt')).toBe(false);
    vistas.map(semear).forEach((depois, i) => expect(depois).not.toBe(antes[i]));
    s.exec({ type: 'updatePlanta', id: 'p', patch: { ocultaAtras: true } });
    expect(vistas.map(semear)).toEqual(antes);
  });
});
