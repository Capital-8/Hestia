import { applyCommand as aplicar, createEmptyProject, familiaDaBiblioteca, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { RAIO_CIRCULO_LUZ_PX, RAIO_RAIO_LUZ_PX, centroDoSimbolo } from './planLuminaria.ts';
import { LIGHT } from './types.ts';

/** Projeto com uma instância da família de luz informada (ou de uma família sem `luz`). */
function projeto(familiaId: string, x = 2, y = 1): Project {
  const p = createEmptyProject('t');
  const familia = familiaDaBiblioteca(familiaId);
  expect(familia, `família ${familiaId}`).toBeDefined();
  aplicar(p, { type: 'upsertFamily', family: structuredClone(familia!) });
  p.elements.c1 = { id: 'c1', kind: 'component', familyId: familiaId, typeId: null, levelId: p.levels[0]!.id, order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: 'c1' };
  return p;
}

const simbolo = (p: Project) => componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium').strokes.filter((s) => s.role === 'luminaria');

describe('símbolo 2D de luminária na planta do projeto', () => {
  it('família com luz: círculo de 24 lados em pixels fixos + 4 raios', () => {
    const ops = simbolo(projeto('fam_luz_spot_embutir'));
    expect(ops).toHaveLength(5);
    const circulo = ops[0]!;
    expect(circulo.closed).toBe(true);
    expect(circulo.pts).toHaveLength(24);
    expect(circulo.deslocamentoPx?.[0]?.x).toBeCloseTo(7, 9);
    expect(circulo.deslocamentoPx?.[0]?.y).toBeCloseTo(0, 9);
    expect(circulo.deslocamentoPx?.[6]?.x).toBeCloseTo(0, 9);
    expect(circulo.deslocamentoPx?.[6]?.y).toBeCloseTo(7, 9);
    // Posição local do spot de embutir: (45, 45) mm a partir do canto → (2,045; 1,045).
    expect(circulo.pts[0]).toEqual({ x: 2.045, y: 1.045 });
    const raios = ops.slice(1);
    for (const raio of raios) expect(raio.pts).toEqual([{ x: 2.045, y: 1.045 }, { x: 2.045, y: 1.045 }]);
    expect(raios[0]!.deslocamentoPx?.[0]?.x).toBeCloseTo(RAIO_CIRCULO_LUZ_PX * Math.SQRT1_2, 9);
    expect(raios[0]!.deslocamentoPx?.[0]?.y).toBeCloseTo(RAIO_CIRCULO_LUZ_PX * Math.SQRT1_2, 9);
    expect(raios[0]!.deslocamentoPx?.[1]?.x).toBeCloseTo(RAIO_RAIO_LUZ_PX * Math.SQRT1_2, 9);
    expect(raios[0]!.deslocamentoPx?.[1]?.y).toBeCloseTo(RAIO_RAIO_LUZ_PX * Math.SQRT1_2, 9);
  });

  it('família sem luz não desenha símbolo', () => {
    expect(simbolo(projeto('fam_armario_baixo'))).toEqual([]);
  });

  it('centro do símbolo acompanha rotação e espelho do componente', () => {
    const familia = familiaDaBiblioteca('fam_luz_spot_embutir')!;
    const c = { id: 'c1', kind: 'component' as const, familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1, x: 2, y: 1, z: 0, rotation: Math.PI / 2, mirrored: true, mark: 'c1' };
    // Local (45,45) mm com espelho em X: (-0,045; 0,045) girado 90° → (-0,045; -0,045).
    const centro = centroDoSimbolo(c, familia.luz!, []);
    expect(centro.x).toBeCloseTo(1.955, 9);
    expect(centro.y).toBeCloseTo(0.955, 9);
  });
});
