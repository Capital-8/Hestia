import type { Id } from '@hestia/model';

/* Ordem, tamanho dos lotes e agendamento da montagem 3D por níveis. */

/** Teto do lote: fatias grandes demais voltam a travar a tela mesmo com o orçamento. */
export const LOTE_MAXIMO = 8;

/** Níveis na ordem de montagem: o visível primeiro, depois os mais perto dele. Empate: a ordem do projeto. */
export function ordemDeMontagem(ids: readonly Id[], visivel: Id | null): Id[] {
  const origem = Math.max(0, visivel ? ids.indexOf(visivel) : 0);
  return ids
    .map((id, i) => ({ id, i }))
    .sort((a, b) => Math.abs(a.i - origem) - Math.abs(b.i - origem) || a.i - b.i)
    .map((x) => x.id);
}

/** Tamanho do próximo lote: dobra quando a fatia coube com folga, divide quando estourou o orçamento (mínimo 1). */
export function proximoLote(atual: number, duracaoMs: number, orcamentoMs: number): number {
  if (duracaoMs > orcamentoMs) return Math.max(1, Math.floor(atual / 2));
  if (duracaoMs < orcamentoMs / 2) return Math.min(LOTE_MAXIMO, atual * 2);
  return atual;
}

/** Agenda por tempo ocioso depois de ceder um quadro (`requestAnimationFrame`): sem `requestIdleCallback` (WebKitGTK), `setTimeout(0)` em laço sufocava a pintura do 1º quadro. */
export function agendarPadrao(tarefa: () => void): void {
  const raf = (globalThis as { requestAnimationFrame?: (f: () => void) => number }).requestAnimationFrame;
  const ric = (globalThis as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const depois = (): void => {
    if (typeof ric === 'function') ric(tarefa, { timeout: 100 });
    else setTimeout(tarefa, 0);
  };
  if (typeof raf === 'function' && (typeof document === 'undefined' || !document.hidden)) raf(depois);
  else depois();
}
