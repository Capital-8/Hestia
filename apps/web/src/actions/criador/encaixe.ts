/**
 * Encaixes: posiciona um corpo em relação a outro (ou ao móvel inteiro) e devolve coordenadas. Por eixo: `centro`,
 * `min`/`max` (alinhar face), `antes`/`depois` (encostar do lado, com folga).
 */

import { ActionError, type JsonValue } from '@hestia/action-api';
import type { Familia } from '@hestia/model';
import { numeroOpcional, objeto, texto } from '../content/common.ts';
import { solidosDe, uniao, type Limites } from './geometria.ts';
import type { Vec } from './formas.ts';

export const MODOS_ENCAIXE = ['centro', 'min', 'max', 'antes', 'depois'] as const;

export function medidaDoMovel(f: Familia, id: 'L' | 'A' | 'P'): number {
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  const v = tipo?.valores[id] ?? f.parametros.find((p) => p.id === id)?.padrao;
  return typeof v === 'number' ? v : 0;
}

export function limitesDeReferencia(f: Familia, ref: string): Limites {
  if (ref === 'movel') return { min: [0, 0, 0], max: [medidaDoMovel(f, 'L'), medidaDoMovel(f, 'P'), medidaDoMovel(f, 'A')] };
  const { solidos } = solidosDe(f);
  const alvo = uniao(solidos.filter((s) => s.id === ref));
  if (!alvo) {
    const ids = [...new Set(solidos.map((s) => s.id))].slice(0, 30);
    throw new ActionError('not_found', `encaixe: corpo ou peça "${ref}" não existe. Há: movel, ${ids.join(', ')}`);
  }
  return alvo;
}

/** Canto mínimo do corpo novo (caixa `tamanho`), partindo de `base` nos eixos sem regra. */
export function resolverEncaixe(f: Familia, valor: JsonValue, tamanho: Vec, base: Vec): Vec {
  const o = objeto(valor, 'encaixe');
  const ref = limitesDeReferencia(f, texto(o.ref, 'encaixe.ref'));
  const folga = numeroOpcional(o.folga, 'encaixe.folga') ?? 0;
  return (['x', 'y', 'z'] as const).map((eixo, d) => {
    const modo = o[eixo];
    const desvio = numeroOpcional(o[`d${eixo}`], `encaixe.d${eixo}`) ?? 0;
    switch (modo) {
      case undefined: return base[d]! + desvio;
      case 'centro': return (ref.min[d]! + ref.max[d]! - tamanho[d]!) / 2 + desvio;
      case 'min': return ref.min[d]! + desvio;
      case 'max': return ref.max[d]! - tamanho[d]! + desvio;
      case 'antes': return ref.min[d]! - tamanho[d]! - folga + desvio;
      case 'depois': return ref.max[d]! + folga + desvio;
      default: throw new ActionError('invalid_params', `encaixe.${eixo} inválido: use ${MODOS_ENCAIXE.join(', ')}`);
    }
  }) as Vec;
}
