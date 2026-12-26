import type { Component, Project } from './types.ts';
import { polosPelaTensao } from './quadroMontagem.ts';
import { totalDoCircuito } from './circuitosEletricos.ts';
import { secaoSugeridaPorCorrenteA } from './quadroLigacoes.ts';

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

const GERAIS_COMERCIAIS_A = [40, 50, 63, 80, 100, 125] as const;

/** Terra sugerido: igual à fase até 16 mm²; 16 até 35; acima disso, a bitola comercial da metade para cima. */ // units-ok: comentário do código, não é texto de interface
export function secaoDoTerraDaChegada(secaoFaseMm2: number): number {
  if (secaoFaseMm2 <= 16) return secaoFaseMm2;
  if (secaoFaseMm2 <= 35) return 16;
  return [25, 35, 50, 70, 95, 120].find((s) => s >= secaoFaseMm2 / 2) ?? 120;
}

/** Chegada sugerida pelos circuitos do quadro. */
export function chegadaSugeridaDoQuadro(p: ProjetoChegada, c: Pick<Component, 'id' | 'ligacoesQuadro'>): ChegadaQuadro {
  const circuitos = Object.values(p.circuitosEletricos ?? {}).filter((x) => x.quadroId === c.id);
  const tensoes = circuitos.map((x) => x.tensao);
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
  // Bitola pela carga declarada: cabe o disjuntor geral de padrão comercial que atende a corrente por fase.
  const carga = circuitos.reduce((s, x) => s + totalDoCircuito(x), 0) / (tensaoFaseNeutro * fases);
  const geral = GERAIS_COMERCIAIS_A.find((a) => a >= carga) ?? GERAIS_COMERCIAIS_A[GERAIS_COMERCIAIS_A.length - 1]!;
  const secao = Math.max(10, secaoSugeridaPorCorrenteA(geral));
  return { lado: 'cima', fases, tensaoFaseNeutro, secaoFaseMm2: secao, secaoNeutroMm2: secao, secaoTerraMm2: secaoDoTerraDaChegada(secao) };
}

/** Chegada gravada no quadro ou, sem ela, a sugerida. */
export function chegadaDoQuadro(p: ProjetoChegada, c: Pick<Component, 'id' | 'ligacoesQuadro' | 'chegadaQuadro'>): ChegadaQuadro {
  return c.chegadaQuadro ?? chegadaSugeridaDoQuadro(p, c);
}
