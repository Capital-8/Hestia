import { encaixarAninhado, transladar, type CaixaMm, type GuiaEncaixe } from '@hestia/model';
import type { EixoAninhado } from './aninhadoArrasto.ts';

/*
 * Encaixe do arrasto de módulo aninhado (D1e). Aplica o encaixe do model (`encaixarAninhado`, função pura) ao delta bruto
 * do ponteiro, e SÓ nos eixos que o arrasto está movendo: arrasto de seta, um eixo; pad XY, X e Y; Z nunca. O preview e o
 * commit usam o `deltaMm` devolvido (o mesmo número). Alt desliga o encaixe (`ativo` falso). Funções puras: sem DOM e sem store.
 */

export interface EncaixeDoArrasto {
  deltaMm: [number, number, number];
  guias: GuiaEncaixe[];
}

/** Índice do eixo de uma guia do model (`'x'`…) no eixo do arrasto (0, 1, 2). */
export const INDICE_DO_EIXO: Readonly<Record<GuiaEncaixe['eixo'], EixoAninhado>> = { x: 0, y: 1, z: 2 };

/** Zero sem sinal: `-0` vira `0` (preview e commit não carregam `-0`). */
const semMenosZero = (v: number): number => (v === 0 ? 0 : v);

/**
 * Delta final do arrasto. Com `ativo`, translada o módulo inicial pelo delta bruto, encaixa nos `vizinhos` e soma o ajuste
 * de encaixe apenas nos `eixosAtivos`; as guias de eixo não movido são descartadas. Sem `ativo`, devolve o bruto.
 */
export function aplicarEncaixe(
  movelInicial: CaixaMm,
  deltaBrutoMm: [number, number, number],
  vizinhos: readonly CaixaMm[],
  ativo: boolean,
  eixosAtivos: readonly EixoAninhado[],
): EncaixeDoArrasto {
  const bruto: [number, number, number] = [semMenosZero(deltaBrutoMm[0]), semMenosZero(deltaBrutoMm[1]), semMenosZero(deltaBrutoMm[2])];
  if (!ativo) return { deltaMm: bruto, guias: [] };
  const { delta, guias } = encaixarAninhado(transladar(movelInicial, bruto), vizinhos);
  const ajuste = (e: EixoAninhado): number => (eixosAtivos.includes(e) ? delta[e] : 0);
  return {
    deltaMm: [semMenosZero(bruto[0] + ajuste(0)), semMenosZero(bruto[1] + ajuste(1)), semMenosZero(bruto[2] + ajuste(2))],
    guias: guias.filter((g) => eixosAtivos.includes(INDICE_DO_EIXO[g.eixo])),
  };
}

/**
 * Texto da faixa durante o arrasto: o rótulo base, uma frase por guia (`encosta em <nome>` ou `alinha com <nome>`) e, com
 * Alt, `encaixe desligado`. Ex.: `Mover X: -15 mm · encosta em Lateral`.
 */
export function rotuloComEncaixe(base: string, guias: readonly GuiaEncaixe[], nomeDo: (id: string) => string, ativo: boolean): string {
  const frases = guias.map((g) => `${g.tipo === 'encosta' ? 'encosta em' : 'alinha com'} ${nomeDo(g.vizinhoId)}`);
  if (!ativo) frases.push('encaixe desligado');
  return [base, ...frases].join(' · ');
}
