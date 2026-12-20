import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project, type Valor } from '@hestia/model';
import { malhaDosCorpos, resolverComponente } from '@hestia/engine';
import { buildComponentSolids } from './model3d/componentSolids.ts';

/*
 * Ficha elet-fix-placa-aparencia no render 3D: a malha do projeto é a mesma dos corpos resolvidos da biblioteca, com as
 * medidas literais das placas (4×2 retrato 76 × 114 mm; 4×4 114 × 114 mm) e materiais do catálogo.
 */

const CASOS: ReadonlyArray<readonly [string, string | null, Record<string, Valor>, number, number, number]> = [
  ['fam_tomada_2p_t', 'dn20', { tensao: 127 }, 76, 114, 300],
  ['fam_interruptor_simples', 'triplo', { tensao: 127 }, 76, 114, 1100],
  ['fam_interruptor_duplo', null, { tensao: 127 }, 76, 114, 1100],
  ['fam_interruptor_triplo', null, { tensao: 127 }, 76, 114, 1100],
  ['fam_tomada_dupla', 'dn20', { tensao: 127 }, 114, 114, 300],
  ['fam_interruptor_tomada', 'dn20', { tensao: 127 }, 114, 114, 1100],
  ['fam_placa_modular', 'm4', { modulos: 'tomada10,tecla,cego,tomada10', nModulos: 4, tensao: 127 }, 114, 114, 300],
];

function projetoCom(f: Familia, tipoId: string | null, valores: Record<string, Valor>): { p: Project; c: Component } {
  const p = createEmptyProject('placa-aparencia-render');
  p.componentFamilies = { [f.id]: structuredClone(f) };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: f.id, typeId: tipoId, levelId: p.levels[0]!.id,
    order: 1, x: 2, y: 3, z: 0, rotation: 0, mirrored: false, mark: 'c1', values: valores,
  };
  p.elements[c.id] = c;
  return { p, c };
}

describe('placas modulares no 3D do render: mesma geometria da biblioteca', () => {
  for (const [id, tipoId, valores, largura, altura, hInst] of CASOS) {
    it(`${id}/${tipoId ?? 'padrao'}: ${largura} × ${altura} mm, ${hInst} mm de base e triângulos iguais aos da biblioteca`, () => {
      const f = familiaDaBiblioteca(id)!;
      const { p, c } = projetoCom(f, tipoId, valores);
      const res = resolverComponente(p, c);
      expect(res.erros).toEqual([]);
      const esperado = malhaDosCorpos(res.corpos ?? [], { semCortes: true }).solidas.indices.length / 3;
      const lotes = buildComponentSolids(p, p.levels[0]!.id);
      let tris = 0;
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      const materiais = new Set<string>();
      for (const lote of lotes) {
        materiais.add(lote.materialId);
        for (const faixa of lote.ids) {
          if (faixa.id !== c.id) continue;
          tris += faixa.count / 3;
          for (let i = faixa.start; i < faixa.start + faixa.count; i++) {
            const vi = lote.indices[i]!;
            for (let d = 0; d < 3; d++) {
              const v = lote.positions[vi * 3 + d]!;
              if (v < min[d]!) min[d] = v;
              if (v > max[d]!) max[d] = v;
            }
          }
        }
      }
      expect(tris).toBe(esperado);
      expect((max[0]! - min[0]!) * 1000).toBeCloseTo(largura, 3);
      expect((max[2]! - min[2]!) * 1000).toBeCloseTo(altura, 3);
      expect(min[2]! * 1000).toBeCloseTo(hInst, 3);
      expect(max[2]! * 1000).toBeCloseTo(hInst + altura, 3);
      expect(max[1]! * 1000).toBeLessThanOrEqual(3 * 1000 + 50 + 1e-3);
      expect(materiais.has('comp_placa_branca_fosca')).toBe(true);
      expect([...(res.corpos ?? [])].some((corpo) => corpo.id === 'espelho' && corpo.material === 'comp_placa_branca_fosca')).toBe(true);
    });
  }
});
