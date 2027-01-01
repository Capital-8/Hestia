import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';

/*
 * Planta do pergolado: tudo o que passa acima do plano de corte (vigas e caibros) vai tracejado e sem máscara, para
 * não esconder o carro ou a mesa que estão embaixo; os pilares, que o plano corta, vão cheios. O símbolo não repete traço por
 * fórmula, então a lista tem o número máximo de caibros e de pilares, e os que sobram caem sobre o último.
 */

const MAX_CAIBROS = 29;
const MAX_PILARES = 8;
const COR_CORTE = '#6f6a62';

type P2 = [string, string];

function simbolo(id: string, emX: boolean): Simbolo2D {
  const pt = (u: string, v: string): P2 => (emX ? [u, v] : [v, u]);
  const ret = (u0: string, v0: string, u1: string, v1: string): P2[] => [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)];
  const barra = (u0: string, v0: string, u1: string, v1: string): Primitivo2D => ({ tipo: 'polilinha', pontos: ret(u0, v0, u1, v1), fechada: true, tracejado: true });
  // Cada viga mestra pelas duas faces; na viga simples as duas caem no mesmo lugar e, na parede, o fundo é a viga de apoio.
  const fora = ['viga == "dupla" ? bc : bc + (secPilar - vb) / 2', 'viga == "dupla" ? bc + vb : bc + (secPilar + vb) / 2'] as const;
  const dentro = ['viga == "dupla" ? bc + vb + secPilar : bc + (secPilar - vb) / 2', 'viga == "dupla" ? bc + 2 * vb + secPilar : bc + (secPilar + vb) / 2'] as const;
  const vigas = [fora, dentro].flatMap(([v0, v1]) => [
    barra('0', v0, 'compV', v1),
    barra('0', `apoio == "parede" ? compC - vb : compC - (${v1})`, 'compV', `apoio == "parede" ? compC : compC - (${v0})`),
  ]);
  const caibros = Array.from({ length: MAX_CAIBROS }, (_, n): Primitivo2D => {
    const u = `100 + min(${n}, nCaibros - 1) * passoC`;
    return barra(u, '0', `${u} + cb`, 'fimC');
  });
  const pilares = Array.from({ length: MAX_PILARES }, (_, n): Primitivo2D => {
    const q = `min(${n}, nPil - 1)`;
    const fila = `floor(${q} / pilaresPorViga)`;
    const u = `bv + (${q} - ${fila} * pilaresPorViga) * passoPil`;
    const v = `(${fila} == 0 ? vFrente : vFundo)`;
    return { tipo: 'mascara', cor: COR_CORTE, borda: true, pontos: ret(u, v, `${u} + secPilar`, `${v} + secPilar`) };
  });
  return {
    id, nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: emX ? 'vx == 1' : 'vx == 0',
    primitivos: [...vigas, ...caibros, ...pilares],
  };
}

export const simbolosPergolado = (): Simbolo2D[] => [simbolo('plantaX', true), simbolo('plantaY', false)];
