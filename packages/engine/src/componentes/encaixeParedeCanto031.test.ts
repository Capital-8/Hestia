import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { encaixarNaParede } from './encaixeParede.ts';
import { retanguloNoMundo } from './encaixeColisao.ts';
import type { CaixaLocal, FaceDeParede, Pose } from './encaixeTipos.ts';

/*
 * D16: extintor clicado na face norte (lado livre em −y) com rotação 0 e a caixa local a avançar para +y. O cursor fica
 * exatamente sobre a linha da face e o centro da caixa projeta no lado sólido; o encaixe tem de aceitar o clique e
 * encostar o FUNDO na face (a caixa inteira fica na sala), inclusive no canto NE sem entrar na parede leste.
 */

const EXTINTOR: CaixaLocal = { min: [0, 0, 0.15], max: [0.14, 0.14, 0.65] };

function v2(x: number, y: number): Vec2 {
  return { x, y };
}

/** Sala x∈[0,4], y∈[0,3] com as quatro faces internas; a parte livre fica à esquerda de a→b. */
const SALA: readonly FaceDeParede[] = [
  { a: v2(0, 0), b: v2(4, 0) }, // sul, livre y > 0
  { a: v2(4, 0), b: v2(4, 3) }, // leste, livre x < 4
  { a: v2(4, 3), b: v2(0, 3) }, // norte, livre y < 3
  { a: v2(0, 3), b: v2(0, 0) }, // oeste, livre x > 0
];

function pose(x: number, y: number, rotation = 0): Pose {
  return { x, y, rotation, mirrored: false, z: 0 };
}

describe('encaixe do extintor na face norte (D16)', () => {
  it('clique no meio da face norte: encosta o fundo em y = 3 e mantém a caixa inteira na sala', () => {
    const r = encaixarNaParede(pose(2, 3), EXTINTOR, SALA, 0.75);
    expect(r).not.toBeNull();
    if (r === null) return;
    expect(r.face).toBe(2);
    expect(r.pose.rotation).toBeCloseTo(0, 9);
    expect(r.pose.x).toBeCloseTo(2, 9);
    expect(r.pose.y).toBeCloseTo(2.86, 9);
    const cantos = retanguloNoMundo(r.pose, EXTINTOR);
    const ys = cantos.map((c) => c.y);
    expect(Math.max(...ys)).toBeCloseTo(3, 9);
    expect(Math.min(...ys)).toBeCloseTo(2.86, 9);
    expect(Math.max(...ys)).toBeLessThanOrEqual(3 + 1e-9);
  });

  it('canto NE: o clique a 0,096 m do canto encaixa e a caixa encosta nas duas faces sem entrar na parede leste', () => {
    // Clique a 0,096 m da face leste (x = 4): x = 3,904, y = 3. A caixa de 0,14 m tem centro em 3,974, dentro da face.
    const r = encaixarNaParede(pose(3.904, 3), EXTINTOR, SALA, 0.75);
    expect(r).not.toBeNull();
    if (r === null) return;
    expect(r.face).toBe(2);
    expect(r.pose.rotation).toBeCloseTo(0, 9);
    expect(r.pose.x).toBeCloseTo(3.86, 9);
    expect(r.pose.y).toBeCloseTo(2.86, 9);
    const cantos = retanguloNoMundo(r.pose, EXTINTOR);
    expect(Math.max(...cantos.map((c) => c.x))).toBeCloseTo(4, 9);
    expect(Math.max(...cantos.map((c) => c.y))).toBeCloseTo(3, 9);
    expect(Math.min(...cantos.map((c) => c.x))).toBeCloseTo(3.86, 9);
    expect(Math.min(...cantos.map((c) => c.y))).toBeCloseTo(2.86, 9);
  });
});
