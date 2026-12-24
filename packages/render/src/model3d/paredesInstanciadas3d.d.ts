import { type JunctionLevel, type LayerBand, type ResolvedLevel } from '@hestia/engine';
import { type Id, type Project } from '@hestia/model';
import { type MatrizCaixa } from './caixas3d.ts';
import { type SolidBatch } from './solids.ts';
/**
 * Paredes retas como caixas parametrizadas (desempenho 3D). A camada de parede que, depois da junção, é só prismas
 * retangulares planos (início, fim, espessura, altura e cota) vira uma caixa por prisma: a CPU entrega os parâmetros e a GPU
 * expande a caixa unitária (ver `caixas3d.ts`). Os cortes da junção e os vãos de esquadria já vêm nas faixas da camada
 * (`wallLayerBandsAfterJunction`), então cada pedaço que sobra é uma caixa. O que não é assim (topo inclinado, canto em
 * esquadria que não é retângulo, furo, peças que se sobrepõem) segue como geometria, pelo mesmo caminho de antes.
 */
/** Uma caixa de parede: de qual parede, de qual material e a matriz que a leva ao mundo. */
export interface CaixaDeParede {
    wallId: Id;
    materialId: Id;
    matriz: MatrizCaixa;
}
/** Resultado das paredes de um nível: os lotes de geometria (o que não virou caixa), as caixas e as arestas delas. */
export interface ParedesDoNivel {
    batches: SolidBatch[];
    caixas: CaixaDeParede[];
    arestas: number[];
    /** As mesmas arestas, por parede (para trocar só as de uma parede). */
    arestasPorParede: Map<Id, number[]>;
}
/** Uma camada em caixas: as matrizes e, quando as arestas são pedidas, as arestas da camada (pares de pontos). */
export interface CamadaEmCaixas {
    matrizes: MatrizCaixa[];
    arestas: number[];
}
/**
 * As caixas de uma camada a partir das suas faixas (já fundidas), ou null se a camada tem de ficar como geometria: faixa
 * inclinada, polígono que não é retângulo, furo, peça fina demais, peças que se sobrepõem. Com `comArestas`, as arestas saem
 * da união das caixas (`arestasDaUniao`: sem as juntas entre peças, como na geometria fundida); se as caixas não são uma
 * extrusão comum, a camada também fica como geometria.
 */
export declare function caixasDaCamada(bands: readonly LayerBand[], baseZ: number, comArestas: boolean): CamadaEmCaixas | null;
/**
 * Sólidos das paredes do nível com caixas: como `buildLevelSolids`, mas a camada que `caixasDaCamada` aceita vira caixas e só
 * as outras são extrudadas (e entram no cache de camadas).
 */
export declare function buildLevelSolidsComCaixas(r: ResolvedLevel, jl: JunctionLevel | undefined, comArestas: boolean, p?: Project): ParedesDoNivel;
