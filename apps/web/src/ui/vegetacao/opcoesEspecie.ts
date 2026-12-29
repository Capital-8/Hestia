import { medidaDaEspecie, type MedidaEspecie, type Project } from '@hestia/model';
import { CATALOGO_VEGETACAO, ESPECIES_NOVAS, ESPECIES_PILOTO, obterEspecieVegetacao, type EspecieVegetacao } from '@hestia/render';
import { ESPECIE_INICIAL } from '@hestia/tools';
import { t, type Dict, type Lang } from '../../editor/i18n.ts';
import type { TypeOption } from '../TypeSelector.tsx';
import { textoDe } from './buscaEspecies.ts';
import { nomeDaEspecie } from './nomes.ts';

/** Espécie com que as ferramentas começam quando nada foi escolhido. */
export const ESPECIE_PADRAO = ESPECIE_INICIAL.especieId;

const GRUPOS = ['arvores', 'palmeiras', 'arbustos', 'forracoes', 'vasos'] as const satisfies readonly EspecieVegetacao['grupo'][];

/** A biblioteca mostra só as espécies com o visual aprovado; o catálogo completo segue valendo para abrir projetos. */
const APROVADAS: ReadonlySet<string> = new Set([...ESPECIES_PILOTO, ...ESPECIES_NOVAS]);

/** Medidas do catálogo da espécie (altura total e diâmetro da copa). */
export function medidaDoCatalogo(id: string): MedidaEspecie {
  const sp = obterEspecieVegetacao(id);
  return { altura: sp.alturaPadraoM, copa: sp.diametroCopaM };
}

/** Medidas com que a espécie entra neste projeto. */
export const medidaNoProjeto = (p: Pick<Project, 'settings'>, id: string): MedidaEspecie => medidaDaEspecie(p, id, medidaDoCatalogo(id));

/** Espécies para a lista padrão de tipos, agrupadas pelo porte; `usadas` entram mesmo fora da biblioteca aprovada. */
export function especieOptions(p: Pick<Project, 'settings'>, lang: Lang, usadas: readonly string[] = []): TypeOption[] {
  return GRUPOS.flatMap((grupo) =>
    CATALOGO_VEGETACAO.filter((sp) => sp.grupo === grupo && (APROVADAS.has(sp.id) || usadas.includes(sp.id))).map((sp) => ({
      id: sp.id,
      name: nomeDaEspecie(sp.id),
      code: '',
      family: t(lang, `veg_g_${grupo}` as keyof Dict),
      busca: textoDe(sp),
      subject: { kind: 'vegetacao' as const, type: { id: sp.id, code: '', ...medidaNoProjeto(p, sp.id) } },
    })),
  );
}
