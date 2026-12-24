/** Folga horizontal entre blocos lado a lado da mesma tabela na prancha (mm de papel). */
export declare const TABELA_BLOCO_ESPACO_MM = 4;
export interface OpcoesPaginacaoTabela {
    /** Largura útil da folha (mm de papel). */
    larguraUtilMm: number;
    /** Altura útil da folha (mm de papel). */
    alturaUtilMm: number;
    /** Folga entre blocos lado a lado (padrão `TABELA_BLOCO_ESPACO_MM`). */
    espacoBlocoMm?: number;
}
export interface BlocoTabelaPaginado {
    linhaInicio: number;
    linhaFim: number;
    larguraMm: number;
    alturaMm: number;
}
export interface PaginaTabelaPaginada {
    blocos: BlocoTabelaPaginado[];
    larguraMm: number;
    alturaMm: number;
}
export interface PaginacaoTabela {
    /** Uma página por folha; cada página tem um ou mais blocos lado a lado (cabeçalho repetido em cada bloco). */
    paginas: PaginaTabelaPaginada[];
    linhasPorBloco: number;
    blocosPorPagina: number;
    alturaBlocoMaxMm: number;
}
/**
 * Quebra uma tabela em blocos verticais lado a lado que cabem na largura/altura úteis da folha e, quando os blocos
 * não cabem numa folha, continua nas folhas seguintes. Os índices são do quadro completo, em sequência; o total fica
 * no último bloco e cada bloco redesenha título e cabeçalho (o último pode ter menos linhas).
 */
export declare function paginarTabelaLinhas(totalLinhas: number, larguraTabelaMm: number, opts: OpcoesPaginacaoTabela): PaginacaoTabela;
