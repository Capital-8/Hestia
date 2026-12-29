import { geometriaConexaoPlanta, resolverComponente } from '@hestia/engine';
import { BIBLIOTECA_MEP, createEmptyProject, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { DXF_LAYER_COMPONENTE, dxfComponentEntities } from './dxfComponentes.ts';

const HP: [number, number] = [Math.PI / 2, Math.PI / 2];

function cena(familyId: string, inclinacao: [number, number] = HP) {
  const base = BIBLIOTECA_MEP.find((f) => f.id === familyId);
  if (!base) throw new Error(`família ausente: ${familyId}`);
  const p = createEmptyProject('dxf-conexoes-031');
  const familia = structuredClone(base);
  p.componentFamilies = { [familyId]: familia };
  const conn: Component = {
    id: 'c', kind: 'component', familyId, typeId: familia.tipoPadrao ?? null, levelId: p.levels[0]!.id,
    order: 1, x: 0, y: 0, z: 0.5, rotation: 0, mirrored: false, mark: 'c', inclinacao,
  };
  p.elements.c = conn;
  return { p, conn, geo: geometriaConexaoPlanta(p, conn, resolverComponente(p, conn))! };
}

describe('DXF das conexões de tubo (031): mesmo contorno único da planta', () => {
  for (const id of ['fam_pvc_esgoto_joelho45', 'fam_pvc_esgoto_reducao_excentrica', 'fam_pvc_esgoto_te', 'fam_pvc_esgoto_juncao45']) {
    it(`${id}: uma polilinha fechada com os mesmos pontos do gerador`, () => {
      const { p, geo } = cena(id);
      expect(geo.contorno).not.toBeNull();
      const entities = dxfComponentEntities(p, p.levels[0]!.id);
      expect(entities).toHaveLength(1);
      const e = entities[0]!;
      expect(e.kind).toBe('polyline');
      expect(e.layer).toBe(DXF_LAYER_COMPONENTE);
      expect(e.closed).toBe(true);
      expect(e.points.map((q) => [q.x, q.y])).toEqual(geo.contorno!.map((q) => [q.x, q.y]));
    });
  }
});
