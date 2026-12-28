/**
 * Peça desenhada por uma forma dada (retângulo, círculo, cantos definidos): o traçado da foto diz onde ela está, o
 * tamanho e o giro; a forma continua a dela, não vira o contorno solto da foto.
 */

import type { V2 } from '../linear.ts';

interface Momentos {
  c: V2;
  /** Ângulo do eixo maior, em radianos, e desvios ao longo dele e através. */
  giro: number;
  a: number;
  b: number;
}

/** Momentos da área do polígono (fórmulas de Green): exatos sob mover, esticar e girar. */
export function momentos(p: readonly V2[]): Momentos {
  let [A, sx, sy, xx, yy, xy] = [0, 0, 0, 0, 0, 0];
  const o = p[0]!;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = [p[i]![0] - o[0], p[i]![1] - o[1]];
    const [x1, y1] = [p[(i + 1) % p.length]![0] - o[0], p[(i + 1) % p.length]![1] - o[1]];
    const f = x0 * y1 - x1 * y0;
    A += f / 2;
    sx += ((x0 + x1) * f) / 6;
    sy += ((y0 + y1) * f) / 6;
    xx += ((x0 * x0 + x0 * x1 + x1 * x1) * f) / 12;
    yy += ((y0 * y0 + y0 * y1 + y1 * y1) * f) / 12;
    xy += ((x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * f) / 24;
  }
  const [cx, cy] = [sx / A, sy / A];
  const [uxx, uyy, uxy] = [xx / A - cx * cx, yy / A - cy * cy, xy / A - cx * cy];
  const giro = 0.5 * Math.atan2(2 * uxy, uxx - uyy);
  const meio = (uxx + uyy) / 2;
  const d = Math.hypot((uxx - uyy) / 2, uxy);
  return { c: [cx + o[0], cy + o[1]], giro, a: Math.sqrt(Math.max(0, meio + d)), b: Math.sqrt(Math.max(0, meio - d)) };
}

const girar = ([x, y]: V2, t: number): V2 => [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)];
/** Giro de até 45°: além disso o eixo maior só trocou de lado. */
const curto = (t: number): number => t - (Math.PI / 2) * Math.round(t / (Math.PI / 2));

/** `forma` levada a ocupar o lugar de `alvo`: centro, largura, altura e um giro pequeno. */
function encaixar(forma: readonly V2[], alvo: readonly V2[]): V2[] {
  const [f, a] = [momentos(forma), momentos(alvo)];
  // Forma quase redonda ou quadrada não tem eixo que se possa medir.
  const alongada = (m: Momentos): boolean => m.a > m.b * 1.2;
  let giro = alongada(f) && alongada(a) ? curto(a.giro - f.giro) : 0;
  if (Math.abs(giro) > 0.35) giro = 0;
  // Largura e altura se medem nos eixos da própria forma.
  const proprios = (p: readonly V2[], c: V2, t: number): V2[] => p.map((q) => girar([q[0] - c[0], q[1] - c[1]], -t));
  const caixa = (p: readonly V2[]): [number, number] => {
    let [xx, yy, A] = [0, 0, 0];
    for (let i = 0; i < p.length; i++) {
      const [[x0, y0], [x1, y1]] = [p[i]!, p[(i + 1) % p.length]!];
      const s = x0 * y1 - x1 * y0;
      A += s / 2;
      xx += ((x0 * x0 + x0 * x1 + x1 * x1) * s) / 12;
      yy += ((y0 * y0 + y0 * y1 + y1 * y1) * s) / 12;
    }
    return [Math.sqrt(xx / A), Math.sqrt(yy / A)];
  };
  const de = proprios(forma, f.c, 0);
  const [lf, hf] = caixa(de);
  const [la, ha] = caixa(proprios(alvo, a.c, giro));
  return de.map(([x, y]) => {
    const q = girar([(x * la) / lf, (y * ha) / hf], giro);
    return [q[0] + a.c[0], q[1] + a.c[1]];
  });
}

/**
 * Os pontos novos da forma sobre o alvo (mesmo plano): muda lugar, tamanho e giro, e os cantos continuam os desenhados
 * (o traçado de uma foto, alisado e frouxo, sempre parece mais redondo que a peça). `travado`: coordenada que a foto não
 * mede (olha ao longo dela); fica a desenhada.
 */
export function ajustarForma(forma: readonly V2[], alvo: readonly V2[], travado: readonly [boolean, boolean] = [false, false]): V2[] {
  return encaixar(forma, alvo).map((p, i): V2 => [travado[0] ? forma[i]![0] : p[0], travado[1] ? forma[i]![1] : p[1]]);
}
