/*
 * Medidas usuais de marcenaria como botões ao lado de Largura, Altura e Profundidade. São atalhos: o campo continua livre
 * (qualquer número) e nenhum valor é obrigatório.
 */

export type IdMedidaPadrao = 'L' | 'A' | 'P';

export const MEDIDAS_PADRAO: Readonly<Record<IdMedidaPadrao, readonly number[]>> = {
  /** Larguras de módulo (mm). */
  L: [300, 400, 450, 600, 800, 900, 1000, 1200],
  /** Alturas (mm): aéreo 700, balcão com pés e tampo 850, guarda-roupa e torre 2100 e 2400. */
  A: [350, 700, 850, 900, 2100, 2400],
  /** Profundidades (mm): aéreo 350, roupeiro 560, balcão 600. */
  P: [350, 560, 600],
};

/** Arredonda ao múltiplo de `passo` (mm); sem `-0`. */
export function arredondarMm(valor: number, passo = 10): number {
  const r = Math.round(valor / passo) * passo;
  return r === 0 ? 0 : r;
}

/** Medidas usuais da medida `id`, em ordem crescente. */
export function medidasPadraoDe(id: IdMedidaPadrao): readonly number[] {
  return MEDIDAS_PADRAO[id];
}
