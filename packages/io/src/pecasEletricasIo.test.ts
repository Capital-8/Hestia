import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  createEmptyProject,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { DXF_LAYER_COMPONENTE, dxfComponentEntities } from './dxfComponentes.ts';
import { exportIfc } from './ifc/ifcExport.ts';
import type { IfcGeometry } from './ifc/ifcTypes.ts';

/* Peças elétricas novas (0.3.0): saem no DXF pelo desenho do conjunto padrão e no IFC pela classe/malha da família. */

const TS = '2026-01-01T00:00:00';
const EMPTY: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const NOVAS = [
  'fam_interruptor_tomada',
  'fam_tomada_piso',
  'fam_caixa_passagem_piso',
  'fam_botao_campainha_parede',
  'fam_botao_campainha_piso',
  'fam_campainha',
  'fam_cigarra',
  'fam_quadro_geral',
  'fam_caixa_telefone',
  'fam_medidor',
  'fam_ponto_luz_emergencia',
  'fam_refletor',
  'fam_lampada_sinalizacao',
  'fam_minuteria',
  'fam_saida_som_teto',
  'fam_saida_som_parede',
  'fam_relogio_teto',
  'fam_relogio_parede',
] as const;

function cena(id: string): { p: Project; f: Familia } {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família MEP ausente: ${id}`);
  const p = createEmptyProject(id);
  p.componentFamilies = { [f.id]: structuredClone(f) };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: f.id, typeId: f.tipoPadrao ?? null, levelId: 'lv_0', order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'C1',
  };
  p.elements.c1 = c;
  return { p, f };
}

function refsPendentes(text: string): number[] {
  const definidos = new Set([...text.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  const semTextos = text.replace(/'(?:[^']|'')*'/g, "''");
  return [...semTextos.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((id) => !definidos.has(id));
}

describe('peças elétricas novas no DXF e no IFC (0.3.0)', () => {
  for (const id of NOVAS) {
    it(`${id}: DXF sai na camada COMPONENTES e o IFC sai com a classe, malha e sem referência pendente`, () => {
      const { p, f } = cena(id);
      const dxf = dxfComponentEntities(p, 'lv_0');
      expect(dxf.length).toBeGreaterThan(0);
      for (const e of dxf) expect(e.layer).toBe(DXF_LAYER_COMPONENTE);

      const text = exportIfc(p, EMPTY, { timestamp: TS });
      expect(text).toContain(`=${f.ifc?.classe ?? 'IFCOUTLET'}(`);
      expect(text).toContain('IFCTRIANGULATEDFACESET(');
      expect(text).toContain(`IFCLABEL('${id}')`);
      expect(refsPendentes(text)).toEqual([]);
    });
  }

  it('variantes de tipo dos interruptores também saem no DXF pelo desenho do tipo', () => {
    const f = BIBLIOTECA_MEP.find((x) => x.id === 'fam_interruptor_simples')!;
    const p = createEmptyProject('interruptores-dxf');
    p.componentFamilies = { [f.id]: structuredClone(f) };
    for (const [id, tipo] of [['s', 'simples'], ['d', 'duplo'], ['t', 'triplo']] as const) {
      p.elements[id] = {
        id, kind: 'component', familyId: f.id, typeId: tipo, levelId: 'lv_0', order: id.charCodeAt(0),
        x: id === 's' ? 0 : id === 'd' ? 1 : 2, y: 0, z: 0, rotation: 0, mirrored: false, mark: id,
      };
    }
    const dxf = dxfComponentEntities(p, 'lv_0');
    expect(dxf.length).toBeGreaterThan(0);
    for (const e of dxf) expect(e.layer).toBe(DXF_LAYER_COMPONENTE);
  });
});
