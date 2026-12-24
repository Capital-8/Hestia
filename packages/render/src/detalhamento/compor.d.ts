import type { ComposicaoDetalhe, DesenhoDetalhe } from './tipos.ts';
/** Respiro entre desenhos da composição (mm de papel). */
export declare const RESPIRO_COMPOSICAO_MM = 10;
/** Tamanho de um desenho em mm de papel (a caixa em metros reais na escala própria). */
export declare function tamanhoDoDesenhoMm(d: DesenhoDetalhe): {
    w: number;
    h: number;
};
/** Um ou mais desenhos já posicionados entre si (mm de papel, origem no canto inferior esquerdo do bloco). */
export interface Bloco {
    itens: {
        d: DesenhoDetalhe;
        x: number;
        y: number;
    }[];
    w: number;
    h: number;
    /** Distância (mm) da base do bloco até uma linha de referência comum (ex.: a base do pilar): blocos de uma mesma linha com `ref` ficam alinhados por ela. */
    ref?: number;
}
/** Bloco de um desenho só. */
export declare const blocoDe: (d: DesenhoDetalhe) => Bloco;
/** Junta desenhos posicionados livremente (x, y = canto inferior esquerdo, em mm) num bloco normalizado para a origem. */
export declare function blocoLivre(itens: readonly {
    d: DesenhoDetalhe;
    x: number;
    y: number;
}[]): Bloco;
/**
 * Posiciona blocos em LINHAS (de cima para baixo; dentro de cada linha, da esquerda para a direita, alinhados pelo topo)
 * numa composição contínua, sem moldura. Devolve cópias rasas dos desenhos com `posicao` e o tamanho total.
 */
export declare function comporBlocosEmLinhas(linhas: readonly (readonly Bloco[])[], respiroMm?: number): {
    desenhos: DesenhoDetalhe[];
    composicao: ComposicaoDetalhe;
};
/** Atalho: cada desenho vira um bloco. */
export declare const comporEmLinhas: (linhas: readonly (readonly DesenhoDetalhe[])[], respiroMm?: number) => {
    desenhos: DesenhoDetalhe[];
    composicao: ComposicaoDetalhe;
};
/**
 * Distribui blocos em linhas que não passam de `larguraAlvoMm` (quebra a linha quando o próximo não cabe), na ordem.
 * Um bloco mais largo que o alvo ocupa uma linha só.
 */
export declare function comporBlocosQuebrando(blocos: readonly Bloco[], larguraAlvoMm: number, respiroMm?: number): Bloco[][];
/** Atalho: desenhos soltos quebrados em linhas pela largura alvo. */
export declare const comporQuebrando: (desenhos: readonly DesenhoDetalhe[], larguraAlvoMm: number, respiroMm?: number) => {
    desenhos: DesenhoDetalhe[];
    composicao: ComposicaoDetalhe;
};
