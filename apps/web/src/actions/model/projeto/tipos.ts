/** Tipos do gerador de plantas: programa de necessidades e planta abstrata (ambientes como união de retângulos). */

import { type ResolvedUnits } from '@hestia/model';
import type { RetNota, UsoAmbiente } from '@hestia/model';

export type Ret = RetNota;

export interface Comodo {
  chave: string;
  nome: string;
  uso: UsoAmbiente;
  rets: Ret[];
  suite?: boolean;
}

/** `aberta`: sem parede (linha de separação); as demais viram porta, vão ou porta de correr. */
export type TipoPorta = 'entrada' | 'interna' | 'banho' | 'vao' | 'correr' | 'aberta';

export interface Ligacao {
  /** Ambiente de destino (a porta abre para ele). */
  a: string;
  /** Outro lado: id de ambiente ou `exterior`. */
  b: string;
  tipo: TipoPorta;
  alinhamento?: 'inicio' | 'fim' | 'centro';
  /** Sem parede para recebê-la, a porta é dispensada em vez de reprovar a planta. */
  opcional?: boolean;
}

export interface PavimentoPlano {
  comodos: Comodo[];
  ligacoes: Ligacao[];
}

/** Escada em U ocupando um vão retangular; a saída e a chegada ficam na borda de maior `y` (fundos). */
export interface EscadaPlano {
  vao: Ret;
}

export interface Planta {
  tipologia: string;
  pavimentos: PavimentoPlano[];
  escada?: EscadaPlano;
}

export interface Programa {
  /** Unidades do projeto para os textos das faltas e dos achados; não muda a geometria. */
  unidades?: ResolvedUnits;
  pavimentos: 1 | 2;
  /** Térrea: todos os quartos. Sobrado: quartos do superior. */
  quartos: number;
  quartosTerreo: number;
  suites: number;
  /** Térrea: total de banheiros (com os das suítes). Sobrado: banheiros do superior. */
  banheiros: number;
  closet: boolean;
  lavabo: boolean;
  lavanderia: boolean;
  escritorio: boolean;
  cozinhaIntegrada: boolean;
  /** Vagas cobertas (0 a 2). */
  garagem: number;
  varanda: boolean;
  /** Limites do corpo da casa (m), pelo eixo: envelope livre depois dos recuos, ou o tamanho pedido. */
  larguraMax: number;
  profundidadeMax: number;
  /** `true` quando o pedido fixou largura: o gerador prefere ocupá-la. */
  larguraFixa?: boolean;
  /** Comprimento do lance da escada em U (m), para o vão. */
  comprimentoEscada: number;
}

export const r4 = (v: number): number => Math.round(v * 10000) / 10000;
export const ret = (x0: number, y0: number, x1: number, y1: number): Ret => ({ x0: r4(x0), y0: r4(y0), x1: r4(x1), y1: r4(y1) });
/** Os retângulos sem a área do `buraco`, em pedaços que não se sobrepõem a ele. */
export function subtrair(rets: readonly Ret[], buraco: Ret): Ret[] {
  return rets.flatMap((r) => {
    if (r.x1 <= buraco.x0 || r.x0 >= buraco.x1 || r.y1 <= buraco.y0 || r.y0 >= buraco.y1) return [r];
    const x0 = Math.max(r.x0, buraco.x0);
    const x1 = Math.min(r.x1, buraco.x1);
    return [
      ret(r.x0, r.y0, x0, r.y1),
      ret(x1, r.y0, r.x1, r.y1),
      ret(x0, r.y0, x1, buraco.y0),
      ret(x0, buraco.y1, x1, r.y1),
    ].filter((q) => q.x1 - q.x0 > 0.05 && q.y1 - q.y0 > 0.05);
  });
}

export const largura = (r: Ret): number => r.x1 - r.x0;
export const altura = (r: Ret): number => r.y1 - r.y0;
export const areaRet = (r: Ret): number => largura(r) * altura(r);
export const areaComodo = (c: Comodo): number => c.rets.reduce((s, r) => s + areaRet(r), 0);
export const limitarA = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
