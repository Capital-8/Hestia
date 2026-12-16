import { describe, expect, it } from 'vitest';
import { setSectionSegmentLength } from './sectionPath.ts';

describe('comprimento digitado de um trecho da linha de corte', () => {
  it('linha reta: a ponta b vai para o comprimento na direção do trecho', () => {
    const r = setSectionSegmentLength({ x: 0, y: 0 }, { x: 4, y: 0 }, undefined, 0, 2);
    expect(r).not.toBeNull();
    expect(r!.a).toEqual({ x: 0, y: 0 });
    expect(r!.b.x).toBeCloseTo(2, 9);
    expect(r!.b.y).toBeCloseTo(0, 9);
    expect(r!.vertices).toEqual([]);
    expect(r!.movedB).toBe(true);
  });

  it('último trecho: só a ponta b muda e os vértices ficam', () => {
    const r = setSectionSegmentLength({ x: 0, y: 0 }, { x: 4, y: 0 }, [{ x: 2, y: 0 }], 1, 5);
    expect(r!.b.x).toBeCloseTo(7, 9);
    expect(r!.vertices).toEqual([{ x: 2, y: 0 }]);
    expect(r!.a).toEqual({ x: 0, y: 0 });
  });

  it('trecho do meio: o resto da linha acompanha a mudança (translação rígida)', () => {
    const r = setSectionSegmentLength({ x: 0, y: 0 }, { x: 4, y: 0 }, [{ x: 2, y: 0 }], 0, 3);
    expect(r!.vertices[0]!.x).toBeCloseTo(3, 9);
    expect(r!.vertices[0]!.y).toBeCloseTo(0, 9);
    expect(r!.b.x).toBeCloseTo(5, 9);
    expect(r!.movedB).toBe(true);
    expect(r!.a).toEqual({ x: 0, y: 0 });
  });

  it('mantém a direção do trecho (diagonal)', () => {
    const r = setSectionSegmentLength({ x: 0, y: 0 }, { x: 3, y: 4 }, undefined, 0, 10);
    expect(r!.b.x).toBeCloseTo(6, 9);
    expect(r!.b.y).toBeCloseTo(8, 9);
  });

  it('trecho de comprimento zero usa o eixo x', () => {
    const r = setSectionSegmentLength({ x: 1, y: 1 }, { x: 1, y: 1 }, undefined, 0, 2);
    expect(r!.b.x).toBeCloseTo(3, 9);
    expect(r!.b.y).toBeCloseTo(1, 9);
  });

  it('recusa trecho inexistente e comprimento não positivo', () => {
    expect(setSectionSegmentLength({ x: 0, y: 0 }, { x: 4, y: 0 }, undefined, 1, 2)).toBeNull();
    expect(setSectionSegmentLength({ x: 0, y: 0 }, { x: 4, y: 0 }, undefined, -1, 2)).toBeNull();
    expect(setSectionSegmentLength({ x: 0, y: 0 }, { x: 4, y: 0 }, undefined, 0, 0)).toBeNull();
    expect(setSectionSegmentLength({ x: 0, y: 0 }, { x: 4, y: 0 }, undefined, 0, Number.NaN)).toBeNull();
  });
});
