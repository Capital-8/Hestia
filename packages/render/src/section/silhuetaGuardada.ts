import { semFrestas } from '@hestia/engine';
import { union, type MultiPolygon } from '@hestia/geom';
import { assinaturaDoKernelDoDesenho } from '../kernelPronto.ts';

/** Vistas guardadas (a mais antiga sai primeiro). */
const TETO = 4;

interface Entrada {
  kernel: string;
  /** Coordenadas das partes, com o tamanho de cada parte, anel e polígono no meio: comparação exata, sem hash. */
  assinatura: Float64Array;
  silhueta: MultiPolygon;
}

const guardadas: Entrada[] = [];

function assinaturaDe(partes: readonly MultiPolygon[]): Float64Array {
  let n = partes.length;
  for (const parte of partes) for (const poligono of parte) {
    n += 1;
    for (const anel of poligono) n += 1 + anel.length * 2;
  }
  const a = new Float64Array(n);
  let i = 0;
  for (const parte of partes) {
    a[i++] = parte.length;
    for (const poligono of parte) {
      a[i++] = poligono.length;
      for (const anel of poligono) {
        a[i++] = anel.length;
        for (const p of anel) {
          a[i++] = p.x;
          a[i++] = p.y;
        }
      }
    }
  }
  return a;
}

function iguais(a: Float64Array, b: Float64Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Silhueta da vista: a união das partes visíveis. Destacar um elemento com o cursor refaz a lista de desenho, mas não
 * muda as partes; sem guardar, cada elemento sob o cursor na elevação repetia a união da casa inteira.
 */
export function silhuetaDe(partes: readonly MultiPolygon[]): MultiPolygon {
  if (partes.length === 0) return [];
  const kernel = assinaturaDoKernelDoDesenho();
  const assinatura = assinaturaDe(partes);
  const i = guardadas.findIndex((g) => g.kernel === kernel && iguais(g.assinatura, assinatura));
  if (i >= 0) {
    const g = guardadas.splice(i, 1)[0]!;
    guardadas.push(g);
    return g.silhueta;
  }
  const silhueta = semFrestas(union(...partes));
  guardadas.push({ kernel, assinatura, silhueta });
  if (guardadas.length > TETO) guardadas.shift();
  return silhueta;
}
