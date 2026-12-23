import type { Component, Project } from './types.ts';
import { polosPelaTensao } from './quadroMontagem.ts';

/*
 * Chegada dos condutores do medidor ao quadro: por onde entram, quantas fases e a bitola. Dado opcional da instância;
 * quando ausente é deduzido dos circuitos. Valores típicos de mercado (conferir).
 */

export const LADOS_CHEGADA_QUADRO = ['cima', 'baixo', 'esquerda', 'direita'] as const;
export type LadoChegadaQuadro = (typeof LADOS_CHEGADA_QUADRO)[number];

export interface ChegadaQuadro {
  lado: LadoChegadaQuadro;
  fases: 1 | 2 | 3;
  /** Tensão entre fase e neutro (V). */
  tensaoFaseNeutro: 127 | 220;
  secaoFaseMm2: number;
  secaoNeutroMm2: number;
  secaoTerraMm2: number;
}

type ProjetoChegada = Pick<Project, 'circuitosEletricos'>;

/** Ids dos pontos de ligação das fases da chegada, na ordem L1, L2, L3. */
export const PONTOS_FASE_CHEGADA = ['entrada_geral', 'entrada_geral_L2', 'entrada_geral_L3'] as const;

/** Chegada sugerida pelos circuitos do quadro. */
export function chegadaSugeridaDoQuadro(p: ProjetoChegada, c: Pick<Component, 'id' | 'ligacoesQuadro'>): ChegadaQuadro {
  const tensoes = Object.values(p.circuitosEletricos ?? {}).filter((x) => x.quadroId === c.id).map((x) => x.tensao);
  const bifasico = tensoes.some((v) => polosPelaTensao(v) === 2);
  const trifasico = tensoes.some((v) => polosPelaTensao(v) === 3);
  const tensaoFaseNeutro = tensoes.some((v) => v < 200) ? 127 : tensoes.length > 0 ? 220 : 127;
  // Em 127/220 V os circuitos de 220 V pedem duas fases; em 220/380 V bastam as fases da maior tensão.
  let fases: 1 | 2 | 3 = trifasico ? 3 : bifasico && tensaoFaseNeutro === 127 ? 2 : 1;
  for (const l of c.ligacoesQuadro ?? []) {
    for (const id of [l.origem, l.destino]) {
      if (id === 'entrada_geral_L3') fases = 3;
      else if (id === 'entrada_geral_L2' && fases < 2) fases = 2;
    }
  }
  return { lado: 'cima', fases, tensaoFaseNeutro, secaoFaseMm2: 10, secaoNeutroMm2: 10, secaoTerraMm2: 10 };
}

/** Chegada gravada no quadro ou, sem ela, a sugerida. */
export function chegadaDoQuadro(p: ProjetoChegada, c: Pick<Component, 'id' | 'ligacoesQuadro' | 'chegadaQuadro'>): ChegadaQuadro {
  return c.chegadaQuadro ?? chegadaSugeridaDoQuadro(p, c);
}
