import { NOMES_VEGETACAO } from './nomes.ts';
import { NOMES_VEGETACAO_NOVAS } from './nomesNovas.ts';

const simplificar = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[-_]/g, ' ')
    .toLowerCase();

/** Texto pesquisável da espécie: id, nome científico e nomes comuns de todos os idiomas. */
function textoDe(sp: { id: string; nomeCientifico: string }): string {
  return simplificar([sp.id, sp.nomeCientifico, NOMES_VEGETACAO[sp.id] ?? '', ...Object.values(NOMES_VEGETACAO_NOVAS[sp.id] ?? {})].join(' | '));
}

/** Espécies cujo nome contém o que foi digitado (sem diferenciar acento, maiúscula ou hífen). */
export function filtrarEspecies<T extends { id: string; nomeCientifico: string }>(especies: readonly T[], busca: string): readonly T[] {
  const q = simplificar(busca).trim();
  return q ? especies.filter((sp) => textoDe(sp).includes(q)) : especies;
}
