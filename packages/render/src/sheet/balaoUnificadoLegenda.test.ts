import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project, type SheetViewport } from '@hestia/model';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';

function cena(): Project {
  const p = createEmptyProject('legenda-balao');
  const familias: Record<string, Familia> = {};
  for (const id of ['fam_inc_extintor_pqs', 'fam_inc_placa_saida']) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  const comp = (id: string, familyId: string, order: number): Component => ({
    id, kind: 'component', familyId, typeId: familyId === 'fam_inc_placa_saida' ? 'p300' : 'pqs6', levelId: 'lv_0', order,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id,
    ...(familyId === 'fam_inc_placa_saida' ? { values: { conteudo: 'saida_direita' } } : {}),
  });
  p.elements.ext = comp('ext', 'fam_inc_extintor_pqs', 1);
  p.elements.placa = comp('placa', 'fam_inc_placa_saida', 2);
  return p;
}

describe('legenda numerada da prancha: balão unificado', () => {
  it('os números de equipamento e de placa têm corpo 2,2 mm e círculo de raio 2,5 mm', () => {
    const p = cena();
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp: SheetViewport = { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
    const out = mepSheetPartsOf(p, vp, view);
    const numeros = out.texts.filter((t) => t.text === '1' || t.text === '2');
    expect(numeros.map((t) => t.text).sort()).toEqual(['1', '2']);
    for (const n of numeros) {
      expect(n.sizeMm).toBe(2.2);
      // Círculo fechado de 20 lados junto do número, com raio de papel 2,5 mm.
      const candidatos = out.paths.filter((path) => path.closed && path.pts.length === 20).map((path) => {
        const xs = path.pts.map((q) => q.x);
        const ys = path.pts.map((q) => q.y);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const raio = Math.max(...path.pts.map((q) => Math.hypot(q.x - cx, q.y - cy)));
        return { cx, cy, raio };
      }).filter((c) => Math.abs(c.cx - n.at.x) < 1 && Math.abs(c.cy - n.at.y) < 1.5);
      expect(candidatos.length).toBeGreaterThan(0);
      expect(candidatos[0]!.raio).toBeCloseTo(2.5, 6);
    }
  });
});
