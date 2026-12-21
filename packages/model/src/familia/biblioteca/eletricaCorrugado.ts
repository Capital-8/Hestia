import type { ItemCatalogo } from '../catalogoMep.ts';
import { CORRUGADO_AMARELO, CORRUGADO_REFORCADO } from '../catalogosMep/eletricaCorrugado.ts';
import type { Familia } from '../tipos.ts';
import { ELETRICA, familiaCatalogo } from './kronaEsgotoApoio.ts';
import { corposCorrugados, parametrosCorrugados } from './eletricaReais031Apoio.ts';
import { tuboCortado } from './kronaReceitas.ts';

/*
 * Eletroduto CORRUGADO corrugado (fase 4, ficha F2): o trecho flexível que a ferramenta Eletroduto usa no modo corrugado. Montado do
 * catálogo do fabricante já transcrito (`catalogosMep/eletricaCorrugado.ts`, itens `eletroduto_corrugado_amarelo` e `..._reforcado`, bitolas
 * 20, 25 e 32, colunas DE, Di e e; estado CONFERIR). Nenhuma medida é escrita aqui: o diâmetro externo, o interno e a espessura vêm
 * por `busca(DN, ...)` do catálogo, e a bitola sem as três cotas ficaria de fora (as três têm).
 *
 * É o 'conduit sem conexões' do Revit: corpo reto (revolução da parede externa ondulada sobre a interna lisa), sem curva nem luva; as duas pontas são `flexivel: true`
 * (aceitam qualquer direção de chegada, sujeitas ao raio mínimo de curvatura do tipo de tubulação) e encaixe `ponta` que aceita
 * qualquer outra ponta ou caixa, como o tubo cortado. O raio mínimo NÃO consta do catálogo: vive em `tiposTubulacao.ts` (CONFERIR).
 * COR: o catálogo não traz a cor. Amarelo para o amarelo e laranja para o reforçado são aparência PROVISÓRIA (CONFERIR).
 */

export const FAMILIA_CORRUGADO_AMARELO = 'fam_eletroduto_corrugado_amarelo';
export const FAMILIA_CORRUGADO_REFORCADO = 'fam_eletroduto_corrugado_reforcado';

const IFC_TUBO = { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CONDUITSEGMENT' } as const;

interface SpecCorrugado {
  id: string;
  nome: string;
  descricao: string;
  itemId: string;
  catalogo: typeof CORRUGADO_AMARELO;
  material: string;
}

/** Item do catálogo fabricante com as colunas renomeadas para ids de parâmetro (DE → De; Di e e ficam). Linha sem as três cotas sai. */
function itemDoCorrugado(s: SpecCorrugado): ItemCatalogo {
  const it = s.catalogo.itens.find((i) => i.id === s.itemId);
  if (!it) throw new Error(`Catálogo do fabricante: item “${s.itemId}” não existe`);
  const renomear: Record<string, string> = { DE: 'De', Di: 'Di', e: 'e' };
  const colunas: Record<string, string> = {};
  for (const [col, alvo] of Object.entries(renomear)) colunas[alvo] = it.colunas[col] ?? col;
  const linhas = it.linhas
    .filter((l) => Object.keys(renomear).every((c) => typeof l.valores[c] === 'number'))
    .map((l) => ({ ...l, valores: Object.fromEntries(Object.entries(renomear).map(([c, alvo]) => [alvo, l.valores[c] as number])) }));
  return { ...it, id: s.id, nome: s.nome, colunas, linhas };
}

function montar(s: SpecCorrugado): Familia {
  const base = tuboCortado(ELETRICA);
  const familia = familiaCatalogo({
    id: s.id,
    nome: s.nome,
    categoria: 'tubulacao', // familiaCatalogo só aceita categorias de tubulação; a real é sobrescrita abaixo
    descricao: s.descricao,
    item: itemDoCorrugado(s),
    // Parede externa ondulada (anel a cada ~1,2·De) e interna lisa; o De é o diâmetro das cristas, o Di o da parede interna.
    corpos: corposCorrugados(s.material),
    ligacoes: base.ligacoes.map((l) => ({ ...l, flexivel: true })),
    ifc: IFC_TUBO,
    caixa: base.caixa,
    fonte: `catálogo do fabricante (${itemDoCorrugado(s).serie}, página ${itemDoCorrugado(s).pagina ?? '?'})`,
    disciplina: 'eletrico',
  });
  return { ...familia, categoria: 'eletroduto', parametros: [...familia.parametros, ...parametrosCorrugados('De', 'Di', 'min(2.5, De / 10)')] };
}

const SPECS: SpecCorrugado[] = [
  {
    id: FAMILIA_CORRUGADO_AMARELO,
    nome: 'Eletroduto corrugado amarelo',
    descricao: 'Trecho de eletroduto corrugado flexível, reto, sem conexões: muda de direção e de cota livremente, respeitando o raio mínimo de curvatura do tipo (CONFERIR). Comprimento L livre.',
    itemId: 'eletroduto_corrugado_amarelo',
    catalogo: CORRUGADO_AMARELO,
    material: 'mat_pvc_amarelo',
  },
  {
    id: FAMILIA_CORRUGADO_REFORCADO,
    nome: 'Eletroduto corrugado reforçado',
    descricao: 'Trecho de eletroduto corrugado flexível reforçado, reto, sem conexões: muda de direção e de cota livremente, respeitando o raio mínimo de curvatura do tipo (CONFERIR). Comprimento L livre.',
    itemId: 'eletroduto_corrugado_reforcado',
    catalogo: CORRUGADO_REFORCADO,
    material: 'mat_pvc_laranja',
  },
];

/** Famílias do eletroduto corrugado corrugado (amarelo e reforçado), montadas do catálogo do fabricante. */
export const ELETRICA_CORRUGADO_FAMILIAS: Familia[] = SPECS.map(montar);
