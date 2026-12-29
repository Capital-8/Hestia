import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';

/*
 * Texto dos símbolos na planta: acompanha a rotação da instância, mas fica sempre legível em (-90, 90] — nunca invertido
 * (180/270) nem espelhado — com a instância girada ou espelhada. A geometria do símbolo continua girada/espelhada.
 */

const ITENS = [
  { familiaId: 'fam_inc_suporte_extintor', typeId: 'parede', texto: 'SE' },
  { familiaId: 'fam_inc_hidrante_mangotinho', typeId: 'mgt25', texto: 'M' },
  { familiaId: 'fam_inc_hidrante_recalque', typeId: 'rec65', texto: 'RR' },
  { familiaId: 'fam_inc_hidrante_abrigo', typeId: 'hid_65', texto: 'H' },
] as const;

/** Rotação em radianos e o ângulo legível em graus esperado (literal). */
const ROTACOES = [
  { rot: 0, graus: 0 },
  { rot: Math.PI / 2, graus: 90 },
  { rot: Math.PI, graus: 0 },
  { rot: (3 * Math.PI) / 2, graus: 90 },
  { rot: -Math.PI / 2, graus: 90 },
  { rot: 2 * Math.PI, graus: 0 },
  { rot: Math.PI / 4, graus: 45 },
  { rot: -Math.PI / 6, graus: -30 },
  { rot: (2 * Math.PI) / 3, graus: -60 },
  { rot: (5 * Math.PI) / 4, graus: 45 },
  { rot: (5 * Math.PI) / 3, graus: -60 },
  { rot: (7 * Math.PI) / 12, graus: -75 },
] as const;

function cena(familiaId: string, typeId: string, extra: Partial<Component> = {}): Project {
  const familia = familiaDaBiblioteca(familiaId);
  if (!familia) throw new Error(`família ausente: ${familiaId}`);
  const p = createEmptyProject('simbolos-legiveis');
  const f: Familia = structuredClone(familia);
  p.componentFamilies = { [f.id]: f };
  p.elements.c1 = {
    id: 'c1', kind: 'component', familyId: f.id, typeId, levelId: p.levels[0]!.id, order: 1,
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1', ...extra,
  };
  return p;
}

const ops = (p: Project) =>
  componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { escala: 100 });

const arredondado = (pts: { x: number; y: number }[]): number[][] =>
  pts.map((q) => [Math.round(q.x * 1e6) / 1e6, Math.round(q.y * 1e6) / 1e6]);

describe('texto dos símbolos do preventivo na planta', () => {
  for (const item of ITENS) {
    it(`${item.familiaId} ("${item.texto}"): legível em todas as rotações e espelhado`, () => {
      for (const { rot, graus } of ROTACOES) {
        for (const mirrored of [false, true]) {
          const r = ops(cena(item.familiaId, item.typeId, { rotation: rot, mirrored }));
          const rotulos = r.labels.filter((l) => l.text === item.texto);
          expect(rotulos, `${item.familiaId} rot=${rot} mirrored=${mirrored}`).toHaveLength(1);
          const rotulo = rotulos[0]!;
          expect(rotulo.text).toBe(item.texto);
          expect(rotulo.rotation).toBeCloseTo(graus, 9);
          expect(rotulo.rotation!).toBeGreaterThan(-90);
          expect(rotulo.rotation!).toBeLessThanOrEqual(90);
        }
      }
    });
  }

  it('a geometria do símbolo segue a rotação e o espelho da instância (só o texto se mantém legível)', () => {
    const retangulo = (extra: Partial<Component>): number[][] => {
      const r = ops(cena('fam_inc_suporte_extintor', 'parede', extra));
      const fechado = r.strokes.find((s) => s.closed && s.pts.length === 4)!;
      return arredondado(fechado.pts);
    };
    // Suporte de parede 300 × 250 mm em (1, 2): o tipo parede projeta o corpo para o ambiente, cantos locais
    // (0,-0.25), (0.3,-0.25), (0.3,0), (0,0) (a face da parede fica em y = 0 e a peça ocupa y < 0).
    expect(retangulo({ rotation: 0, mirrored: false })).toEqual([[1, 1.75], [1.3, 1.75], [1.3, 2], [1, 2]]);
    expect(retangulo({ rotation: Math.PI / 2, mirrored: false })).toEqual([[1.25, 2], [1.25, 2.3], [1, 2.3], [1, 2]]);
    expect(retangulo({ rotation: Math.PI / 2, mirrored: true })).toEqual([[1.25, 2], [1.25, 1.7], [1, 1.7], [1, 2]]);
    expect(retangulo({ rotation: Math.PI, mirrored: false })).toEqual([[1, 2.25], [0.7, 2.25], [0.7, 2], [1, 2]]);
  });
});
