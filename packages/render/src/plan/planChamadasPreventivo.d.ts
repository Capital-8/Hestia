import { type DesenhoChamadaPreventivo, type DesenhoPlacaPlanta, type Id, type Project } from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { type CaixaRotulo } from './roofsRotulos.ts';
export declare function chamadaPreventivoEmPlanta(desenho: DesenhoChamadaPreventivo, opcoes: {
    escala: number;
    theme: PlanTheme;
}): {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
};
/** Peças que formam a chamada numerada (balão + traço + número/anotação) dentro das listas do componente. */
export interface PecasChamada {
    /** Índices dos preenchimentos do balão. */
    fills: number[];
    /** Índices dos traços do balão e da linha de chamada. */
    strokes: number[];
    /** Índices dos textos do número e da anotação ligada (quando houver). */
    labels: number[];
    /** Índice do rótulo central (número) dentro de `labels`. */
    centroLabel: number;
    /** Raio do círculo da chamada, em mm de papel. */
    raioMm: number;
}
/** Caixa quadrada do balão no modelo, na escala da vista, para o afastamento dos símbolos. */
export declare function caixaDoBalao(centro: {
    x: number;
    y: number;
}, escala: number, raioMm: number): CaixaRotulo;
/**
 * Desloca em mm de papel (x para a direita, y para baixo, como a tela) só as peças da chamada, in place: o círculo, o
 * número e a anotação acompanham; a linha de chamada continua saindo da borda do círculo até a âncora original. As
 * listas são as do render da planta, ainda não cacheadas entre chamadas.
 */
export declare function deslocarPecasDaChamada(fills: FillOp[], strokes: StrokeOp[], labels: LabelOp[], pecas: PecasChamada, dxMm: number, dyMm: number, escala: number): void;
/** Resultado em operações de desenho de uma chamada. */
export interface ResultadoChamadaRender {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Peças da chamada da prevenção dentro das listas globais recém-montadas. */
export declare function pecasDaChamadaPreventiva(ops: ResultadoChamadaRender, iFills: number, iStrokes: number, iLabels: number): PecasChamada;
/** Caixa do símbolo da placa (retângulo da face, sem a chamada) para o afastamento dos balões. */
export declare function caixaDoSimboloDaPlaca(desenho: Pick<DesenhoPlacaPlanta, 'caixa'>): CaixaRotulo;
/** Peças do balão e do número/anotação da placa dentro das listas globais recém-montadas; null se a placa não tem chamada. */
export declare function pecasDaChamadaDaPlaca(desenho: DesenhoPlacaPlanta, iFills: number, iStrokes: number, iLabels: number): PecasChamada | null;
/** Peças que podem ser afastadas do símbolo: coleção de caixas de símbolos e balões pendentes de uma planta. */
export interface ColecaoBaloes {
    tem: boolean;
    caixas: CaixaRotulo[];
    pendentes: ChamadaPendente[];
}
export interface ChamadaPendente {
    pecas: PecasChamada;
    fixa: boolean;
}
/** Existe chamada numerada (preventivo ou placa) visível neste nível? E as listas de caixas e balões pendentes. */
export declare function colecaoDeBaloes(p: Project, levelId: Id, hidden: ReadonlySet<string> | undefined): ColecaoBaloes;
export declare function registrarBalaoDePlaca(colecao: ColecaoBaloes, desenho: DesenhoPlacaPlanta, simplificada: boolean, iFills: number, iStrokes: number, iLabels: number, fixa: boolean): void;
export declare function registrarBalaoPreventivo(colecao: ColecaoBaloes, ops: ResultadoChamadaRender, iFills: number, iStrokes: number, iLabels: number, fixa: boolean): void;
export declare function estatisticasBaloesDasChamadas(): {
    comparacoes: number;
};
export declare function zerarEstatisticasBaloesDasChamadas(): void;
export declare function posicionarBaloesDasChamadas(fills: FillOp[], strokes: StrokeOp[], labels: LabelOp[], pendentes: readonly {
    pecas: PecasChamada;
    fixa: boolean;
}[], caixasDosSimbolos: readonly CaixaRotulo[], escala: number, quadro?: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}, segmentosArquitetura?: ReadonlyArray<{
    a: {
        x: number;
        y: number;
    };
    b: {
        x: number;
        y: number;
    };
}>): void;
