import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';

/*
 * Símbolos de planta dos móveis: contorno limpo com quinas arredondadas no lugar da projeção das peças, como se desenha à
 * mão em planta de layout. Coordenadas em mm no plano `xy` da família (frente em y = 0).
 */

type P2 = [string, string];

/** Retângulo de quinas arredondadas (4 trechos por quina). */
export function retanguloSuave(x: string, y: string, w: string, d: string, raio: string): P2[] {
  const r = `min(${raio}, (${w}) / 2, (${d}) / 2)`;
  const quinas: Array<[string, string, number]> = [
    [`(${x}) + (${w}) - ${r}`, `(${y}) + (${d}) - ${r}`, 0],
    [`(${x}) + ${r}`, `(${y}) + (${d}) - ${r}`, 90],
    [`(${x}) + ${r}`, `(${y}) + ${r}`, 180],
    [`(${x}) + (${w}) - ${r}`, `(${y}) + ${r}`, 270],
  ];
  return quinas.flatMap(([cx, cy, a0]) => [0, 1, 2, 3, 4].map((k): P2 => {
    const a = a0 + (90 * k) / 4;
    return [`${cx} + ${r} * cos(${a})`, `${cy} + ${r} * sin(${a})`];
  }));
}

export const areaSuave = (x: string, y: string, w: string, d: string, raio: string): Primitivo2D => ({
  tipo: 'polilinha', pontos: retanguloSuave(x, y, w, d, raio), fechada: true,
});

export const linha = (x0: string, y0: string, x1: string, y1: string, tracejado = false): Primitivo2D => ({
  tipo: 'linha', de: [x0, y0], ate: [x1, y1], ...(tracejado ? { tracejado } : {}),
});

/** Símbolo de planta que substitui a projeção: contorno com máscara mais os traços internos. */
export function simboloPlantaMovel(contorno: P2[], internos: Primitivo2D[], quando?: string): Simbolo2D {
  const s = simboloComMascara(contorno, internos);
  return quando === undefined ? s : { ...s, quando };
}
