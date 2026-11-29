import { mesclarCelulas, type AreaFrente } from './frentesGrade.ts';

/*
 * Seleção de vãos da grade de frentes (função pura): cada folha da árvore ocupa um retângulo de células
 * (`c0..c1` em x, `r0..r1` em z). A seleção só vira área quando os vãos escolhidos preenchem um retângulo
 * cheio de células; buracos, diagonais ou células repetidas são recusados. A geometria é a mesma de
 * `mesclarCelulas` (frentesGrade.ts), que também dá o id canônico `area-c<c0>-r<r0>`.
 */

/** Folha da árvore com o retângulo de células que ela ocupa na grade de frentes. */
export interface FolhaDaSelecao {
  id: string;
  c0: number;
  c1: number;
  r0: number;
  r1: number;
}

/** Motivo único para seleção não retangular (inclui vão repetido ou inexistente). */
const ERRO_RETANGULO = 'a seleção não forma um retângulo';

/**
 * Área que cobre exatamente os vãos selecionados, ou o motivo da recusa.
 * Lista vazia → 'nenhum vão selecionado'; seleção que não forma um retângulo cheio → 'a seleção não forma um retângulo'.
 */
export function areaDaSelecao(vaoIds: string[], folhas: FolhaDaSelecao[]): AreaFrente | string {
  if (vaoIds.length === 0) return 'nenhum vão selecionado';
  const porId = new Map(folhas.map((folha) => [folha.id, folha]));
  const vistos = new Set<string>();
  const celulas: { c: number; r: number }[] = [];
  for (const id of vaoIds) {
    if (vistos.has(id)) return ERRO_RETANGULO;
    vistos.add(id);
    const folha = porId.get(id);
    if (folha === undefined) return ERRO_RETANGULO;
    for (let r = folha.r0; r <= folha.r1; r++) {
      for (let c = folha.c0; c <= folha.c1; c++) celulas.push({ c, r });
    }
  }
  const area = mesclarCelulas(celulas);
  return typeof area === 'string' ? ERRO_RETANGULO : area;
}
