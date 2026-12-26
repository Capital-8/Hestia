import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import type { Pt3 } from './ifc.ts';
import type { EletricoReconhecido } from './reconhecerEletricaDados.ts';
import type { Limites3D } from './reconhecerEletricaGeometriaLimites.ts';
import { distanciaCaixa, TOLERANCIA_LIGACAO_ELETRICA_M, type CaixaAlvo } from './reconhecerEletricaLigacoesPlano.ts';
import type { ResultadoReconhecimento } from './reconhecerEletricaRegras.ts';

/*
 * Caixa de ligação que o texto não identifica com certeza: a classe do arquivo diz que é caixa, o corpo tem o tamanho de uma, e duas ou
 * mais pontas de eletroduto terminam na face ou dentro dele. Vira caixa nativa pela medida; o nome do arquivo não entra.
 */

/** Maior lado (m) de um corpo que ainda é caixa: a maior caixa da biblioteca tem 200 mm, com folga para a tampa. */
const LADO_MAXIMO_M = 0.25;
/** Lado (m) acima do qual já não é caixa de embutir 4x2 ou 4x4. */
const LADO_EMBUTIR_M = 0.135;
/** Face menor (m) até a qual a caixa de embutir é a retangular (4x2). */
const LADO_ESTREITO_M = 0.09;

const lados = (l: Limites3D): [number, number, number] => [l.max.x - l.min.x, l.max.y - l.min.y, l.max.z - l.min.z];

export function ehCorpoDeCaixa(classe: string, limites: Limites3D | null): limites is Limites3D {
  return classe === 'IFCJUNCTIONBOX' && limites !== null && lados(limites).every((v) => v > 0 && v <= LADO_MAXIMO_M);
}

/** Pontas de fora dos produtos de conduto: os vértices entre dois trechos do mesmo produto não contam. */
function pontasDeConduto(reconhecidos: readonly EletricoReconhecido[]): Pt3[] {
  const porProduto = new Map<number, EletricoReconhecido[]>();
  for (const r of reconhecidos) if (r.conduto && r.segmento) porProduto.set(r.entidadeId, [...(porProduto.get(r.entidadeId) ?? []), r]);
  return [...porProduto.values()].flatMap((t) => [t[0]!.segmento!.a, t[t.length - 1]!.segmento!.b]);
}

/**
 * Diz se a caixa recebe os eletrodutos: duas pontas ou mais nela, e nenhuma delas já alcançando outra peça reconhecida (lá a
 * peça é a dona da ponta, e uma segunda caixa no mesmo lugar só criaria ambiguidade).
 */
export function filtroDeCaixaComEletrodutos(reconhecidos: readonly EletricoReconhecido[]): (limites: Limites3D) => boolean {
  const pontas = pontasDeConduto(reconhecidos);
  const pecas = reconhecidos.filter((r) => !r.conduto && r.limites).map((r) => r.limites!);
  const alcanca = (p: Pt3, l: Limites3D): boolean => distanciaCaixa(p, l as unknown as CaixaAlvo) <= TOLERANCIA_LIGACAO_ELETRICA_M;
  return (limites) => {
    const minhas = pontas.filter((p) => alcanca(p, limites));
    return minhas.length >= 2 && !minhas.some((p) => pecas.some((l) => alcanca(p, l)));
  };
}

/** Família e tipo pela medida do corpo: deitada no teto é octogonal; na parede, 4x2 ou 4x4; maior que isso, de passagem. */
export function caixaPelaMedida(limites: Limites3D): { familia: Familia; resultado: ResultadoReconhecimento } {
  const [x, y, z] = lados(limites);
  const [, meio, maior] = [x, y, z].sort((a, b) => a - b) as [number, number, number];
  let familyId = 'fam_caixa_passagem';
  let typeId: string | null = maior <= 0.125 ? 'cp100' : maior <= 0.175 ? 'cp150' : 'cp200';
  if (maior <= LADO_EMBUTIR_M) {
    familyId = z < x && z < y ? 'fam_caixa_octogonal' : meio <= LADO_ESTREITO_M ? 'fam_caixa_4x2' : 'fam_caixa_4x4';
    typeId = null;
  }
  const familia = familiaDaBiblioteca(familyId)!;
  return {
    familia,
    resultado: { familyId, typeId: typeId ?? familia.tipoPadrao ?? familia.tipos[0]?.id ?? null, valores: {}, confianca: 'certa', motivo: 'caixa com eletrodutos, pela medida do corpo' },
  };
}
