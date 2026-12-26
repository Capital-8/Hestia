/**
 * Agrupamento das tabelas de elementos (sem tela): grupos por tipo ou nível e somas. Trabalha sobre as linhas que o
 * engine já entregou, em uma passada: agrupar nunca recalcula quantidades.
 */
import type { Agrupamento } from './modelo.ts';

export interface Grupo<R> {
  id: string;
  titulo: string;
  linhas: R[];
}

/** De onde sai o grupo de uma linha, para cada agrupamento que a tabela oferece. */
export interface CamposDeGrupo<R> {
  tipo?: (r: R) => readonly [id: string, titulo: string];
  nivel?: (r: R) => readonly [id: string, titulo: string];
}

export interface OpcoesDeGrupo {
  /** Ids dos níveis na ordem do projeto. */
  niveis: readonly string[];
  comparar: (a: string, b: string) => number;
}

/** Grupos na ordem de exibição (níveis na ordem do projeto, tipos por nome). Dentro do grupo, a ordem das linhas fica. */
export function agruparLinhas<R>(linhas: readonly R[], agrupar: Agrupamento, campos: CamposDeGrupo<R>, o: OpcoesDeGrupo): Grupo<R>[] | null {
  const campo = agrupar === '' ? undefined : campos[agrupar];
  if (!campo) return null;
  const grupos = new Map<string, Grupo<R>>();
  for (const r of linhas) {
    const [id, titulo] = campo(r);
    const g = grupos.get(id);
    if (g) g.linhas.push(r);
    else grupos.set(id, { id, titulo, linhas: [r] });
  }
  const pos = new Map(o.niveis.map((id, i) => [id, i] as const));
  return [...grupos.values()].sort((a, b) =>
    agrupar === 'nivel' ? (pos.get(a.id) ?? pos.size) - (pos.get(b.id) ?? pos.size) : o.comparar(a.titulo, b.titulo) || (a.id < b.id ? -1 : 1),
  );
}

/** Soma das linhas que têm o valor; null quando nenhuma tem (a célula fica vazia, como as das linhas). */
export const somar = <R>(linhas: readonly R[], valor: (r: R) => number | null): number | null =>
  linhas.reduce<number | null>((a, r) => {
    const v = valor(r);
    return v === null ? a : (a ?? 0) + v;
  }, null);
