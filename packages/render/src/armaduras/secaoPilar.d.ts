import { type Lang, type Id, type Project } from '@hestia/model';
import type { ChamadaPlantaArmadura, PontoPlantaArmadura, PrimitivaPlantaArmadura } from './planta.ts';
/**
 * Seção horizontal de pilar para detalhamento (vista opcional, escala padrão 1:20): contorno do concreto, estribo com
 * gancho, longitudinais como círculos cheios e cotas de cobrimento (em cm, sem unidade). Pura, em metros e no referencial
 * local do pilar (centro na origem, eixos alinhados à rotação do pilar). Sem cálculo e sem verificação de norma.
 */
export declare const ESCALA_SECAO_PILAR = 20;
export interface CotaSecaoPilar {
    id: string;
    valorMm: number;
    /** Texto em cm, sem unidade (convenção de cotas). */
    texto: string;
    /** Pontos medidos (face do concreto → face interna do cobrimento), em coordenadas locais. */
    a: PontoPlantaArmadura;
    b: PontoPlantaArmadura;
}
export interface OpcoesSecaoHorizontalPilar {
    /** Escala denominador do detalhe; padrão 20 (1:20). */
    escala?: number;
    /** Cota absoluta do plano de corte; ausente = meio da altura do pilar. */
    planoZ?: number;
    /** Alternativa a `planoZ`: deslocamento (m) a partir da base do pilar. */
    cutOffsetM?: number;
    /** Idioma do separador decimal dos textos das cotas (padrão português). */
    lang?: Lang;
}
export interface ResultadoSecaoHorizontalPilar {
    colunaId: Id;
    escala: number;
    recobrimentoMm: number;
    primitivas: PrimitivaPlantaArmadura[];
    chamadas: ChamadaPlantaArmadura[];
    cotas: CotaSecaoPilar[];
    caixa: {
        minX: number;
        minY: number;
        maxX: number;
        maxY: number;
    };
    avisos: string[];
}
export declare function zerarEstatisticasSecaoPilar(): void;
export declare function estatisticasSecaoPilar(): {
    montagens: number;
    reusos: number;
};
/**
 * Monta a seção horizontal de um pilar. Memoizada por projeto, pilar, corte e escala; o projeto é imutável.
 * Devolve resultado vazio com aviso quando o pilar não existe.
 */
export declare function projetarSecaoHorizontalPilar(project: Project, columnId: Id, opts?: OpcoesSecaoHorizontalPilar): ResultadoSecaoHorizontalPilar;
/** Caixa de enquadramento (m, no referencial local `(u,v)` da vista) para a seção horizontal de pilar. */
export declare function caixaDaSecaoHorizontalPilar(project: Project, columnId: Id, opts?: OpcoesSecaoHorizontalPilar): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};
