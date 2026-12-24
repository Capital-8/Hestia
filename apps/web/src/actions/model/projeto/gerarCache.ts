/** Cache das plantas geradas: programas iguais devolvem civilmente a mesma escolha. */

import type { Programa } from './tipos.ts';

const CACHE_PLANTAS = new Map<string, unknown>();
const CACHE_MAXIMO = 32;

export function chaveDoPrograma(p: Programa, quantas: number): string {
  return `${quantas}|${JSON.stringify(Object.keys(p).sort().map((k) => [k, p[k as keyof Programa]]))}`;
}

export function memorizar<T>(chave: string, produzir: () => T): T {
  const guardado = CACHE_PLANTAS.get(chave);
  // Devolve cópia para nenhum consumidor alterar a guardada.
  if (guardado !== undefined) return structuredClone(guardado as T);
  const resultado = produzir();
  if (CACHE_PLANTAS.size >= CACHE_MAXIMO) CACHE_PLANTAS.delete(CACHE_PLANTAS.keys().next().value!);
  CACHE_PLANTAS.set(chave, structuredClone(resultado));
  return resultado;
}
