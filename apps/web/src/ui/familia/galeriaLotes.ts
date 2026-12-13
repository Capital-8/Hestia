/*
 * Desenho em lotes da galeria: a primeira pintura mostra poucos cartões (abre rápido) e os demais entram em tempo ocioso.
 * Função pura, sem DOM: o teste prova o passo e o fim da fila; o componente só agenda o próximo lote.
 */

/** Cartões desenhados de imediato ao abrir a galeria. */
export const LOTE_INICIAL_GALERIA = 24;

/** Cartões por lote ocioso depois do primeiro. */
export const LOTE_GALERIA = 24;

/** Próximo limite de cartões visíveis: soma um lote, sem passar do total. */
export function proximoLimiteGaleria(atual: number, total: number, lote = LOTE_GALERIA): number {
  const seguro = Number.isFinite(atual) ? Math.max(0, Math.floor(atual)) : 0;
  const limite = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const passo = Number.isFinite(lote) ? Math.max(1, Math.floor(lote)) : 1;
  return Math.min(limite, seguro + passo);
}
