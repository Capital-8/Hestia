/**
 * Estado de interação da galeria (W10c), isolado do React para ser testável com valores literais:
 * seleção de até duas capturas (as da comparação lado a lado) e o alvo do `Esc`.
 *
 * `Esc` sai primeiro da captura ampliada, depois da comparação e só então fecha a galeria
 * (`UI §6.3`/`§8`); nunca fecha a view Render (`UI §6.4`).
 */

/** Quantas capturas a comparação lado a lado aceita (`UI §8.1`). */
export const SELECAO_MAX = 2;

/** O que o `Esc` fecha nesta ordem: captura ampliada, comparação ou a galeria inteira. */
export type AlvoEsc = 'visualizador' | 'comparador' | 'galeria';

/**
 * Marca/desmarca uma captura. Com a seleção cheia, a mais antiga sai para dar lugar à nova —
 * o usuário compara sempre as duas últimas que clicou, sem precisar desmarcar antes.
 */
export function alternarSelecao(atual: readonly string[], nome: string, max: number = SELECAO_MAX): string[] {
  if (atual.includes(nome)) return atual.filter((item) => item !== nome);
  if (atual.length < max) return [...atual, nome];
  return [...atual.slice(atual.length - (max - 1)), nome];
}

/** Decide o alvo do `Esc` com o que está aberto; a captura ampliada tem precedência. */
export function alvoDoEsc(estado: { visualizando: boolean; comparando: boolean }): AlvoEsc {
  if (estado.visualizando) return 'visualizador';
  if (estado.comparando) return 'comparador';
  return 'galeria';
}
