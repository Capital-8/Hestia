/*
 * Seleção de módulos aninhados no editor de famílias (D1b). Funções puras sobre o campo `deAninhado` e sobre o id
 * achatado da peça (`<aninhado>[<i>]/<peca>`, ver `packages/engine/src/componentes/aninhados.ts`).
 */

/** Id do aninhado de que a peça veio, ou null (peça da própria família ou sem o campo). */
export function aninhadoDaPeca(p: { deAninhado?: string | null }): string | null {
  return typeof p.deAninhado === 'string' && p.deAninhado !== '' ? p.deAninhado : null;
}

/** Instância do aninhado no id achatado: o trecho antes do primeiro '/' (`a[2]/p1` → `a[2]`). Sem '/' ou vazio → null. */
export function instanciaDaPeca(idPeca: string): string | null {
  const i = idPeca.indexOf('/');
  return i > 0 ? idPeca.slice(0, i) : null;
}

/** Índices (na ordem da lista) das peças que vieram do aninhado `aninhadoId`, instâncias de `repetir` incluídas. */
export function indicesDoGrupo(pecas: readonly { deAninhado?: string | null }[], aninhadoId: string): number[] {
  return pecas.flatMap((p, i) => (aninhadoDaPeca(p) === aninhadoId ? [i] : []));
}

/** O que um clique numa peça da família significa: peça de módulo aninhado (seleciona o módulo inteiro) ou peça própria. */
export type AcaoDoClique =
  | { tipo: 'aninhado'; id: string; somar: boolean }
  | { tipo: 'peca'; id: string };

/** Clique numa peça: se veio de um aninhado (`deAninhado` não vazio), a ação é o aninhado; senão, a própria peça. `somar` vale Shift ou Ctrl/Cmd. */
export function acaoDoClique(peca: { id: string; deAninhado?: string | null }, somar: boolean): AcaoDoClique {
  const aninhado = aninhadoDaPeca(peca);
  return aninhado !== null ? { tipo: 'aninhado', id: aninhado, somar } : { tipo: 'peca', id: peca.id };
}
