import type { Pincel } from './pincel.ts';
/** Célula da grade: texto, coluna inicial, quantas colunas e linhas ocupa e o alinhamento. */
export interface CelulaGrade {
    texto: string;
    col: number;
    span?: number;
    linhas?: number;
    alinhar?: 'esq' | 'dir' | 'centro';
    /** Corpo do texto em mm de papel (padrão: corpo do estilo). */
    fonteMm?: number;
    /** Desenho livre dentro da célula (forma da barra): recebe a caixa em mm (y para baixo); o texto é ignorado. */
    desenho?: (p: Pincel, caixa: {
        x0: number;
        y0: number;
        x1: number;
        y1: number;
    }) => void;
}
export interface LinhaGrade {
    celulas: CelulaGrade[];
    alturaMm?: number;
}
/**
 * Grade de tabela em mm de papel (escala 1), de cima para baixo a partir de (0, 0): contorno, linhas entre as linhas e
 * colunas coladas, com células que ocupam várias colunas ou linhas (cabeçalho em dois níveis, linha TOTAL). Devolve a
 * altura total (mm). Serve a todas as tabelas dos desenhos de detalhamento.
 */
export declare function desenharGrade(p: Pincel, largurasMm: readonly number[], linhas: readonly LinhaGrade[], alturaPadraoMm?: number): number;
