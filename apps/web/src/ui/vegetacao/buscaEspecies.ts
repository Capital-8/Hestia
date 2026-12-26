import { NOMES_VEGETACAO } from './nomes.ts';
import { NOMES_VEGETACAO_NOVAS } from './nomesNovas.ts';
import { semAcento as simplificar } from '../typeSelectorModel.ts';

/** Texto pesquisável da espécie: id, nome científico e nomes comuns de todos os idiomas. */
export function textoDe(sp: { id: string; nomeCientifico: string }): string {
  return simplificar([sp.id, sp.nomeCientifico, NOMES_VEGETACAO[sp.id] ?? '', ...Object.values(NOMES_VEGETACAO_NOVAS[sp.id] ?? {})].join(' | '));
}
