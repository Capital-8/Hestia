import { type Column, type PosicaoBarra, type Project } from '@hestia/model';
import { type PontoLocal } from './baseElemento.ts';
/**
 * Barras de arranque que a sapata (ou outro elemento de fundação) deixa saindo para o pilar: lidas do que o app já gerou
 * no elemento de baixo (papel `arranque`) e levadas para o quadro local do pilar. Só apresentação.
 */
export interface ArranquePilar {
    posicao: PosicaoBarra;
    /** Marca do elemento de fundação de onde sai o arranque (para a chamada não se confundir com as posições do pilar). */
    marcaOrigem: string;
    /** Uma polilinha por barra, em (u, v, z) com z acima de `zBase`. */
    barras: PontoLocal[][];
    z0: number;
    z1: number;
}
/** Apoio real sob o pilar no quadro local: sapata/bloco, estaca isolada ou viga no nível do pé. */
export type TipoApoioPilar = 'fundacao' | 'estaca' | 'viga';
/** Fundação (ou apoio real) sob o pilar no quadro local do pilar: faixa de cotas (acima de `zBase`) e extensão em u e v. */
export interface FundacaoPilar {
    z0: number;
    z1: number;
    u: [number, number];
    v: [number, number];
    marca: string;
    /** Tipo do apoio encontrado (`estaca` e `viga` avisam quando não têm arranque). */
    tipo: TipoApoioPilar;
    /** Id do elemento de apoio (para cache/dependências). */
    elementoId: string;
}
export declare function fundacaoDoPilar(project: Project, coluna: Column, zBase: number): FundacaoPilar | null;
/** Arranques das fundações ligadas ao pilar (vazio quando não há fundação com arranque). `zBase` é a cota do 0 do desenho. */
export declare function arranquesDoPilar(project: Project, coluna: Column, zBase: number): ArranquePilar[];
