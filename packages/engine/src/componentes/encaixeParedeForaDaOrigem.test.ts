import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { encaixarNaParede } from './encaixeParede.ts';
import { retanguloNoMundo } from './encaixeColisao.ts';
import type { CaixaLocal, FaceDeParede, Pose } from './encaixeTipos.ts';

/*
 * Defeito D2: paredes que NÃO começam na origem (0,0). `quinasDaFace` mede a quina relativa ao início da face (a→b); o centro
 * da peça precisa ser limitado no mesmo referencial e devolvido ao mundo somando a origem (a·d).
 */

const PROFUNDIDADE = 0.56;
const CAIXA: CaixaLocal = { min: [0, 0, 0], max: [0.8, PROFUNDIDADE, 0.72] };
const SPOT: CaixaLocal = { min: [0, 0, 0], max: [0.06, 0.06, 0.1] };

function v2(x: number, y: number): Vec2 {
  return { x, y };
}

function pose(x: number, y: number, rotation = Math.PI, mirrored = false): Pose {
  return { x, y, rotation, mirrored, z: 0 };
}

function centroRect(c: readonly [Vec2, Vec2, Vec2, Vec2]): Vec2 {
  return { x: (c[0].x + c[2].x) / 2, y: (c[0].y + c[2].y) / 2 };
}

/** Parede isolada ao longo de a→b; a peça clicada com centro em `centro` (rotação π: frente para y+). */
function poseNoCentro(cx: number, cy: number, caixa: CaixaLocal = CAIXA, rotacao = Math.PI): Pose {
  const mx = (caixa.min[0] + caixa.max[0]) / 2;
  const my = (caixa.min[1] + caixa.max[1]) / 2;
  if (rotacao === Math.PI) return pose(cx + mx, cy + my, rotacao);
  return pose(cx - mx, cy - my, rotacao);
}

/** Sala deslocada: interior x∈[5,9], y∈[3,7]; faces com a parte livre (dentro da sala) à esquerda de a→b. */
const SALA_DESLOCADA: readonly FaceDeParede[] = [
  { a: v2(5, 3), b: v2(9, 3) }, // 0: sul, livre y > 3
  { a: v2(9, 3), b: v2(9, 7) }, // 1: leste, livre x < 9
  { a: v2(9, 7), b: v2(5, 7) }, // 2: norte, livre y < 7
  { a: v2(5, 7), b: v2(5, 3) }, // 3: oeste, livre x > 5
];

describe('encaixe na parede fora da origem (D2)', () => {
  it('parede de (5,2) a (9,2): mantém o ponto clicado e encosta o fundo na face', () => {
    const parede: FaceDeParede[] = [{ a: v2(5, 2), b: v2(9, 2) }];
    const antes = poseNoCentro(7.0, 2 + 0.28 + 0.1);
    const r = encaixarNaParede(antes, CAIXA, parede, 0.3);
    expect(r).not.toBeNull();
    if (r === null) return;
    expect(r.face).toBe(0);
    expect(r.naoCoube).toBeUndefined();
    expect(r.distancia).toBeCloseTo(0.1, 9);
    expect(r.pose.x).toBeCloseTo(7.4, 9);
    expect(r.pose.y).toBeCloseTo(2.56, 9);
    expect(r.pose.rotation).toBeCloseTo(Math.PI, 9);
    const centro = centroRect(retanguloNoMundo(r.pose, CAIXA));
    expect(centro.x).toBeCloseTo(7.0, 9);
    expect(centro.y).toBeCloseTo(2.28, 9);
  });

  it('extremidades de uma parede reta isolada não são quina: clique perto do fim não recua', () => {
    const parede: FaceDeParede[] = [{ a: v2(5, 2), b: v2(9, 2) }];
    const antes = poseNoCentro(8.9, 2 + 0.28 + 0.05);
    const r = encaixarNaParede(antes, CAIXA, parede, 0.3);
    expect(r).not.toBeNull();
    if (r === null) return;
    expect(r.naoCoube).toBeUndefined();
    expect(r.pose.x).toBeCloseTo(9.3, 9);
    expect(r.pose.y).toBeCloseTo(2.56, 9);
    const centro = centroRect(retanguloNoMundo(r.pose, CAIXA));
    expect(centro.x).toBeCloseTo(8.9, 9);
  });

  it('paredes sul e norte da sala deslocada: sul mantém o clique no meio; norte mantém o clique no meio', () => {
    // Sul (face 0): clique no meio, centro em x = 7,0.
    const sul = encaixarNaParede(poseNoCentro(7.0, 3 + 0.28 + 0.1), CAIXA, SALA_DESLOCADA, 0.3);
    expect(sul).not.toBeNull();
    if (sul === null) return;
    expect(sul.face).toBe(0);
    expect(sul.naoCoube).toBeUndefined();
    expect(sul.pose.x).toBeCloseTo(7.4, 9);
    expect(sul.pose.y).toBeCloseTo(3.56, 9);
    expect(sul.pose.rotation).toBeCloseTo(Math.PI, 9);
    expect(centroRect(retanguloNoMundo(sul.pose, CAIXA)).x).toBeCloseTo(7.0, 9);

    // Norte (face 2): clique no meio, centro em x = 7,0; orientação invertida (a→b para oeste), rotação 0.
    const norte = encaixarNaParede(poseNoCentro(7.0, 7 - 0.28 - 0.1, CAIXA, 0), CAIXA, SALA_DESLOCADA, 0.3);
    expect(norte).not.toBeNull();
    if (norte === null) return;
    expect(norte.face).toBe(2);
    expect(norte.naoCoube).toBeUndefined();
    expect(norte.pose.rotation).toBeCloseTo(0, 9);
    expect(norte.pose.x).toBeCloseTo(6.6, 9);
    expect(norte.pose.y).toBeCloseTo(6.44, 9);
    const centroNorte = centroRect(retanguloNoMundo(norte.pose, CAIXA));
    expect(centroNorte.x).toBeCloseTo(7.0, 9);
    expect(centroNorte.y).toBeCloseTo(6.72, 9);
  });

  it('quina de duas paredes deslocadas recua meia largura do canto (sul e norte)', () => {
    // Sul: clique a 0,2 m do canto oeste (x = 5,2); largura 0,8 → meia largura 0,4 → centro vai para x = 5,4.
    const sul = encaixarNaParede(poseNoCentro(5.2, 3 + 0.28 + 0.1), CAIXA, SALA_DESLOCADA, 0.3);
    expect(sul).not.toBeNull();
    if (sul === null) return;
    expect(sul.face).toBe(0);
    expect(sul.naoCoube).toBeUndefined();
    expect(sul.pose.x).toBeCloseTo(5.8, 9);
    expect(sul.pose.y).toBeCloseTo(3.56, 9);
    expect(centroRect(retanguloNoMundo(sul.pose, CAIXA)).x).toBeCloseTo(5.4, 9);

    // Norte: clique a 0,2 m do mesmo canto oeste (x = 5,2); recua para x = 5,4.
    const norte = encaixarNaParede(poseNoCentro(5.2, 7 - 0.28 - 0.1, CAIXA, 0), CAIXA, SALA_DESLOCADA, 0.3);
    expect(norte).not.toBeNull();
    if (norte === null) return;
    expect(norte.face).toBe(2);
    expect(norte.naoCoube).toBeUndefined();
    expect(norte.pose.x).toBeCloseTo(5.0, 9);
    expect(norte.pose.y).toBeCloseTo(6.44, 9);
    expect(centroRect(retanguloNoMundo(norte.pose, CAIXA)).x).toBeCloseTo(5.4, 9);
  });

  it('parede diagonal fora da origem: preserva a projeção do clique e encosta o fundo na face', () => {
    const parede: FaceDeParede[] = [{ a: v2(3, 3), b: v2(7, 7) }];
    // Rotação do encaixe: π*3/4 negativa (−π, π]. Centro desejado = meio (5,5) + 0,38·n, n = (−√2/2, √2/2).
    const antes = pose(4.816152237, 5.749533188, -3 * Math.PI / 4);
    const r = encaixarNaParede(antes, CAIXA, parede, 0.3);
    expect(r).not.toBeNull();
    if (r === null) return;
    expect(r.face).toBe(0);
    expect(r.naoCoube).toBeUndefined();
    expect(r.distancia).toBeCloseTo(0.1, 6);
    expect(r.pose.rotation).toBeCloseTo(-3 * Math.PI / 4, 9);
    expect(r.pose.x).toBeCloseTo(4.886862915, 6);
    expect(r.pose.y).toBeCloseTo(5.678822510, 6);
    const centro = centroRect(retanguloNoMundo(r.pose, CAIXA));
    expect(centro.x).toBeCloseTo(4.802010101, 6);
    expect(centro.y).toBeCloseTo(5.197989899, 6);
  });

  it('parede espelhada (a→b invertido) e peça espelhada mantêm o ponto clicado e a face livre', () => {
    // Face invertida: (9,2)→(5,2), livre y < 2 (normal (0,−1)).
    const espelhada: FaceDeParede[] = [{ a: v2(9, 2), b: v2(5, 2) }];
    const antes = poseNoCentro(7.0, 2 - 0.28 - 0.1, CAIXA, 0);
    const r = encaixarNaParede(antes, CAIXA, espelhada, 0.3);
    expect(r).not.toBeNull();
    if (r === null) return;
    expect(r.face).toBe(0);
    expect(r.naoCoube).toBeUndefined();
    expect(r.pose.rotation).toBeCloseTo(0, 9);
    expect(r.pose.x).toBeCloseTo(6.6, 9);
    expect(r.pose.y).toBeCloseTo(1.44, 9);
    const centro = centroRect(retanguloNoMundo(r.pose, CAIXA));
    expect(centro.x).toBeCloseTo(7.0, 9);
    expect(centro.y).toBeCloseTo(1.72, 9);

    // Peça espelhada na sala deslocada: centro em x = 5,2 (pose = centro − (+0,4, −0,28) com rotação π e espelho).
    // Mesmo recuo de meia largura no canto oeste da parede sul.
    const pieceEspelhada = pose(4.8, 3.66, Math.PI, true);
    const rm = encaixarNaParede(pieceEspelhada, CAIXA, SALA_DESLOCADA, 0.3);
    expect(rm).not.toBeNull();
    if (rm === null) return;
    expect(rm.pose.mirrored).toBe(true);
    expect(rm.pose.rotation).toBeCloseTo(Math.PI, 9);
    expect(centroRect(retanguloNoMundo(rm.pose, CAIXA)).x).toBeCloseTo(5.4, 9);
  });

  it('15 spots ao longo de uma parede fora da origem ficam no ponto clicado, sem recuo longe de quina', () => {
    for (let i = 0; i < 15; i++) {
      const cx = 5.5 + (i * 3.0) / 14; // entre x = 5,5 e x = 8,5, longe dos cantos em 5 e 9
      const antes = poseNoCentro(cx, 3 + 0.03 + 0.1, SPOT);
      const r = encaixarNaParede(antes, SPOT, SALA_DESLOCADA, 0.75);
      expect(r, `spot ${i}`).not.toBeNull();
      if (r === null) continue;
      expect(r.face, `spot ${i}`).toBe(0);
      expect(r.naoCoube, `spot ${i}`).toBeUndefined();
      expect(r.pose.rotation, `spot ${i}`).toBeCloseTo(Math.PI, 9);
      expect(r.pose.x, `spot ${i}`).toBeCloseTo(cx + 0.03, 9);
      expect(r.pose.y, `spot ${i}`).toBeCloseTo(3.06, 9);
      const centro = centroRect(retanguloNoMundo(r.pose, SPOT));
      expect(centro.x, `spot ${i}`).toBeCloseTo(cx, 9);
      expect(centro.y, `spot ${i}`).toBeCloseTo(3.03, 9);
    }
  });

  it('peça maior que o trecho entre quinas: fica no ponto mais próximo válido e devolve naoCoube', () => {
    // Sala estreita deslocada: interior x∈[5;5,6], y∈[2;4]; parede sul de comprimento 0,6 < largura 0,8 da peça.
    const estreita: FaceDeParede[] = [
      { a: v2(5, 2), b: v2(5.6, 2) },
      { a: v2(5.6, 2), b: v2(5.6, 4) },
      { a: v2(5.6, 4), b: v2(5, 4) },
      { a: v2(5, 4), b: v2(5, 2) },
    ];
    const r = encaixarNaParede(poseNoCentro(5.45, 2 + 0.28 + 0.1), CAIXA, estreita, 0.3);
    expect(r).not.toBeNull();
    if (r === null) return;
    expect(r.face).toBe(0);
    expect(r.naoCoube).toBe(true);
    expect(r.pose.x).toBeCloseTo(5.7, 9);
    expect(r.pose.y).toBeCloseTo(2.56, 9);
    expect(r.pose.rotation).toBeCloseTo(Math.PI, 9);
    expect(centroRect(retanguloNoMundo(r.pose, CAIXA)).x).toBeCloseTo(5.3, 9);
  });
});
