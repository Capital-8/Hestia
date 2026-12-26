/**
 * Regras puras das tabelas de elementos (sem tela): colunas escondidas e agrupamento com subtotais. Trabalham sobre as
 * linhas que o engine já entregou: trocar coluna ou agrupamento nunca recalcula quantidades.
 */

/** Agrupamento escolhido na tabela. */
export type Agrupamento = '' | 'tipo' | 'nivel';

/** Colunas na tela: as não escondidas; se todas estiverem escondidas (preferência antiga), volta tudo. */
export function colunasVisiveis<C extends { id: string }>(colunas: readonly C[], ocultas: ReadonlySet<string>): C[] {
  const out = colunas.filter((c) => !ocultas.has(c.id));
  return out.length > 0 ? out : [...colunas];
}

/** Mostra/esconde uma coluna; a última visível não pode ser escondida. */
export function alternarColuna(ocultas: ReadonlySet<string>, id: string, todas: readonly string[]): ReadonlySet<string> {
  const next = new Set(ocultas);
  if (next.has(id)) next.delete(id);
  else if (todas.some((t) => t !== id && !next.has(t))) next.add(id);
  else return ocultas;
  return next;
}
