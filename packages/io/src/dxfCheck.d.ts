/**
 * Verificador estrutural do DXF R2000 (AC1015) que o Hestia exporta. Não é um parser: confere o que o AutoCAD recusa ou lê
 * errado, para os testes pegarem antes do CAD (o AutoCAD descarta o desenho inteiro, "Invalid or incomplete DXF input").
 * Devolve a lista de problemas; vazia = estrutura válida.
 */
export declare function dxfProblems2000(text: string): string[];
