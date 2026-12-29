import type { Familia } from '../tipos.ts';
import { corposCurvaVerticalCalha, corposCurvaVerticalLeito, type SentidoVertical } from './eletricaCalhaForma.ts';
import { FAMILIA_ELETROCALHA_CURVA, FAMILIA_ELETROCALHA_CURVA45 } from './eletricaCalhas.ts';
import { CALHAS_REAIS } from './eletricaCalhasReais.ts';
import { MATERIAL_ELETRICO } from './eletricaApoio.ts';

/*
 * Curvas verticais de eletrocalha, eletrocalha perfilada e leito: cada curva de planta ganha a interna (aberto para o centro do
 * arco) e a externa (aberto para fora), com os mesmos parâmetros, bocas e classe de exportação. O traçado escolhe pelo id
 * derivado (`<curva>_vert_int` / `<curva>_vert_ext`).
 */

const real = (id: string): Familia => CALHAS_REAIS.find((f) => f.id === id) as Familia;

function verticais(base: Familia, graus: 90 | 45, leito: boolean): Familia[] {
  const material = base.corpos?.[0]?.material ?? MATERIAL_ELETRICO;
  return (['interna', 'externa'] as SentidoVertical[]).map((sentido) => ({
    ...base,
    id: `${base.id}_vert_${sentido === 'interna' ? 'int' : 'ext'}`,
    nome: `${base.nome.replace(/^Curva (90°|45°)/, `Curva vertical ${sentido} $1`)}`,
    descricao: `Curva VERTICAL ${sentido} de ${graus}° (${sentido === 'interna' ? 'o aberto olha para o centro do arco' : 'o aberto olha para fora do arco'}): o fundo acompanha o arco e as abas continuam nas laterais do trecho reto. ${base.descricao}`,
    corpos: leito ? corposCurvaVerticalLeito(material, graus, sentido, graus === 90 ? 3 : 2) : corposCurvaVerticalCalha(material, graus, sentido),
    simbolos: [],
  }));
}

export const CALHAS_VERTICAIS: Familia[] = [
  ...verticais(real('fam_eletrocalha_curva') ?? FAMILIA_ELETROCALHA_CURVA, 90, false),
  ...verticais(FAMILIA_ELETROCALHA_CURVA45, 45, false),
  ...verticais(real('fam_eletrocalha_perfurada_curva'), 90, false),
  ...verticais(real('fam_eletrocalha_perfurada_curva45'), 45, false),
  ...verticais(real('fam_leito_cabos_curva'), 90, true),
  ...verticais(real('fam_leito_cabos_curva45'), 45, true),
];
