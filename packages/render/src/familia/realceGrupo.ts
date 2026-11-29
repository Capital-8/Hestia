/*
 * Realce de um grupo de peças no visualizador da família (módulo aninhado selecionado, FICHA D1b). Função pura: o
 * visualizador guarda o conjunto e aplica o mesmo aspecto da seleção de uma peça (ver `aplicarSelecao`).
 */

/** Índices válidos da lista de peças (inteiros em 0..total-1, sem repetição). Fora da faixa, são descartados. */
export function conjuntoDoRealce(indices: readonly number[], total: number): ReadonlySet<number> {
  return new Set(indices.filter((i) => Number.isInteger(i) && i >= 0 && i < total));
}
