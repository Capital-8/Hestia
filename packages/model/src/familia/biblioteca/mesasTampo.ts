import { ACABAMENTOS_MOVEIS } from '../acabamentos.ts';
import type { Parametro } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { enumerado } from './novosApoio.ts';

/*
 * Tampos das mesas no 3D: madeira com aresta boleada, vidro lapidado, pedra com aresta fina. A cor vem do tipo de tampo ou, se a
 * pessoa escolher, do acabamento `acabTampo`, o mesmo nome que os móveis da Biblioteca já usam no painel de propriedades.
 */

export const ACAB_TAMPO = 'acabTampo';
const PADRAO = 'padrao';

/** Aresta (mm) e material de cada tipo de tampo. */
const TIPOS: ReadonlyArray<readonly [string, string, string, string]> = [
  ['madeira', 'Tampo de madeira', 'comp_carvalho', '5'], ['vidro', 'Tampo de vidro', 'comp_vidro_incolor', '2'],
  ['marmore', 'Tampo de mármore', 'comp_marmore_escuro', '2.5'], ['quartzo', 'Tampo de quartzo', 'comp_calacatta', '2.5'],
];

export const parametroAcabTampo = (): Parametro =>
  enumerado(ACAB_TAMPO, 'Acabamento do tampo', PADRAO, [[PADRAO, 'Do tipo de tampo'], ...ACABAMENTOS_MOVEIS.map((a): readonly [string, string] => [a.id, a.nome])]);

/** Um corpo por tipo de tampo, mais o que recebe o acabamento escolhido. */
export function corposDoTampo(id: string, perfil: Perfil, origem: [string, string, string], extra: { quando?: string; repetir?: string } = {}): Corpo[] {
  const { quando, ...resto } = extra;
  const e = (q: string): string => (quando === undefined ? q : `${q} && ${quando}`);
  const corpo = (s: string, nome: string, aresta: string, material: string, q: string): Corpo => ({
    id: `${id}_${s}`, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil, comprimento: 'espT', arredondarArestas: aresta },
    quadro: { origem }, material, quando: e(q), ...resto,
  });
  return [
    ...TIPOS.map(([t, nome, mat, aresta]) => corpo(t, nome, aresta, mat, `tipoTampo == "${t}" && ${ACAB_TAMPO} == "${PADRAO}"`)),
    corpo('escolhido', 'Tampo', '3', ACAB_TAMPO, `${ACAB_TAMPO} != "${PADRAO}"`),
  ];
}
