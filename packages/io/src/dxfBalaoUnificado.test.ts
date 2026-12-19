import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { dxfPreventivoEntities } from './dxfPreventivo.ts';
import { dxfPlacaEntities } from './dxfPlacas.ts';
import type { DxfDocEntity } from './dxfDoc.ts';

function cena(): Project {
  const p = createEmptyProject('dxf-balao');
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

const raioDosCirculos = (entidades: readonly DxfDocEntity[], camada: string): number[] => {
  const raios: number[] = [];
  for (const e of entidades) {
    if (e.kind !== 'polyline' || e.layer !== camada || !e.closed || e.points.length < 20) continue;
    const xs = e.points.map((q) => q.x);
    const ys = e.points.map((q) => q.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    raios.push(Math.max(...e.points.map((q) => Math.hypot(q.x - cx, q.y - cy))));
  }
  return raios;
};

describe('DXF do balão numerado: mesmo raio e mesmo número do preventivo e das placas', () => {
  it('em 1:50 e 1:100 o círculo sai com 2,5 mm de papel e o número com 2,2 mm de papel', () => {
    const p = cena();
    for (const escala of [50, 100] as const) {
      const raioPapel = (2.5 * escala) / 1000;
      const fontePapel = (2.2 * escala) / 1000;

      const prev = dxfPreventivoEntities(p, 'lv_0', { escala });
      const raiosPrev = raioDosCirculos(prev, 'INCENDIO_CHAMADA');
      expect(raiosPrev.length).toBeGreaterThan(0);
      for (const r of raiosPrev) expect(r).toBeCloseTo(raioPapel, 9);
      const textosPrev = prev.filter((e) => e.kind === 'text' && e.layer === 'INCENDIO_CHAMADA' && /^\d+$/.test(e.text));
      expect(textosPrev.length).toBeGreaterThan(0);
      for (const t of textosPrev) if (t.kind === 'text') expect(t.height).toBeCloseTo(fontePapel, 9);

      const placas = dxfPlacaEntities(p, 'lv_0', { escala });
      const raiosPlaca = raioDosCirculos(placas, 'PLACAS_CHAMADA');
      expect(raiosPlaca.length).toBeGreaterThan(0);
      for (const r of raiosPlaca) expect(r).toBeCloseTo(raioPapel, 9);
      const textosPlaca = placas.filter((e) => e.kind === 'text' && e.layer === 'PLACAS_CHAMADA' && /^\d+$/.test(e.text));
      expect(textosPlaca.length).toBeGreaterThan(0);
      for (const t of textosPlaca) if (t.kind === 'text') expect(t.height).toBeCloseTo(fontePapel, 9);

      expect(raioPapel).toBeGreaterThan(0);
    }
  });
});
