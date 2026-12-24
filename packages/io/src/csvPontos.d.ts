/**
 * Leitor de CSV de pontos de levantamento (x y z ou n e z). Detecta o separador (`;`, `,`, tabulação ou espaço), a vírgula
 * decimal e o cabeçalho; linhas inválidas são contadas e puladas. Só devolve pontos (FONTES do terreno), em metros.
 */
export type SeparadorCsv = ';' | ',' | '\t' | ' ';
/** Ordem das três primeiras colunas: `xyz` = leste, norte, cota; `nez` = norte, leste, cota. */
export type OrdemColunasCsv = 'xyz' | 'nez';
/** Separadores candidatos, na ordem de preferência em caso de empate. */
export declare const SEPARADORES_CSV: readonly SeparadorCsv[];
export interface OpcoesCsv {
    /** Ausente = detectado. */
    separador?: SeparadorCsv;
    /** Ausente = detectada pelo cabeçalho (`n`/`norte` na 1ª coluna = `nez`); sem cabeçalho, `xyz`. */
    ordem?: OrdemColunasCsv;
}
export interface ResultadoCsv {
    separador: SeparadorCsv;
    ordem: OrdemColunasCsv;
    /** A primeira linha é cabeçalho (não numérica) e foi descartada. */
    cabecalho: boolean;
    /** Algum número usa vírgula como decimal. */
    virgulaDecimal: boolean;
    /** Pontos em ordem de arquivo: x0, y0, z0, x1, y1, z1... (x = leste, y = norte), em metros. */
    pontos: number[];
    /** Linhas com conteúdo (sem o cabeçalho). */
    linhas: number;
    /** Linhas com conteúdo que não viraram ponto. */
    invalidas: number;
    /** Faixa de cota dos pontos lidos (null sem ponto). */
    zMin: number | null;
    zMax: number | null;
}
/** Separador com mais linhas válidas na amostra (empate: ordem de `SEPARADORES_CSV`). */
export declare function detectarSeparadorCsv(linhas: readonly string[]): SeparadorCsv;
/** Lê o texto do CSV. Linhas vazias são ignoradas; a primeira linha não numérica (e só ela) é o cabeçalho. */
export declare function lerCsvPontos(texto: string, opcoes?: OpcoesCsv): ResultadoCsv;
