/**
 * Casos das faixas de camada de parede: o que o programa gera quando uma parede diagonal atravessa um piso, um pilar ou
 * outra parede. As faixas cortadas saem da booleana em grade de 1 µm; as inteiras, não.
 */
import { difference, multiArea, type MultiPolygon, type Vec2 } from '@hestia/geom';
import type { LayerBand } from '../packages/engine/src/types.ts';

const poligono = (...xy: number[]): MultiPolygon[number] => [Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i]!, y: xy[2 * i + 1]! }))];

const INTEIRA: MultiPolygon = [poligono(11.048970579, -0.2902867445, 6.748970579, -2.2902867455, 6.753187887, -2.2993539575, 11.053187887, -0.2993539565)];
const CORTADA: MultiPolygon = [
  poligono(7.37308805, -2, 6.748971, -2.290287, 6.753188, -2.299354, 7.3967991, -2),
  poligono(9, -1.243296767, 9, -1.254325163, 11.053188, -0.299354, 11.048971, -0.290287),
];

const COTAS_DO_CASO = [0, 2.81, 2.93, 2.97, 2.99, 3, 4.2];
/** Caso reduzido do travamento: camada de 10 mm de uma parede diagonal cortada por um piso entre 2,81 e 3 m. */
export const CASO_DO_PISO: LayerBand[] = COTAS_DO_CASO.slice(1).map((z1, i) => ({ z0: COTAS_DO_CASO[i]!, z1, poly: i === 0 || i === 5 ? INTEIRA : CORTADA }));

/** Parede diagonal de 5 m no ângulo dado, cortada no meio da altura por um retângulo (piso), um pilar e outra parede. */
export function paredeCortada(graus: number, espessura: number): LayerBand[] {
  const a = (graus * Math.PI) / 180;
  const u: Vec2 = { x: Math.cos(a), y: Math.sin(a) };
  const ponto = (s: number, t: number): Vec2 => ({ x: 6.753187887 + u.x * s - u.y * t, y: -2.2993539575 + u.y * s + u.x * t });
  const inteira: MultiPolygon = [[[ponto(0, 0), ponto(5, 0), ponto(5, espessura), ponto(0, espessura)]]];
  const meio = ponto(2.5, 0);
  const quadro = (x0: number, y0: number, x1: number, y1: number): MultiPolygon => [poligono(x0, y0, x1, y0, x1, y1, x0, y1)];
  const piso = quadro(meio.x - 0.9, meio.y - 0.7, meio.x + 0.4, meio.y + 0.6);
  const pilar = quadro(meio.x - 0.15, meio.y - 0.15, meio.x + 0.15, meio.y + 0.15);
  const outra = quadro(meio.x + 0.8, meio.y - 3, meio.x + 0.95, meio.y + 3);
  const cortes = [[piso], [piso, pilar], [piso, pilar, outra], [pilar, outra], [outra]];
  const cotas = [0, 1, 1.4, 1.8, 2.2, 2.6, 3, 4.2];
  return cotas.slice(1).map((z1, i) => {
    const c = cortes[i - 1];
    return { z0: cotas[i]!, z1, poly: c ? difference(inteira, ...c) : inteira };
  });
}

export const volume = (faixas: readonly LayerBand[]): number => faixas.reduce((s, f) => s + multiArea(f.poly) * (f.z1 - f.z0), 0);
export const pecas = (faixas: readonly LayerBand[]): number => faixas.reduce((s, f) => s + f.poly.length, 0);
