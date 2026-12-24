/** Código WinAnsi de um caractere (Latin-1 e as extras acima); fora disso, `?`. */
export declare function winAnsiCode(ch: string): number;
/** Largura de um caractere em milésimos de em. */
export declare function charWidth(ch: string): number;
/** Largura do texto em mm, para o tamanho `sizeMm` (altura do corpo, como no CAD). */
export declare function textWidthMm(text: string, sizeMm: number): number;
/** Texto como string de PDF entre parênteses, com os caracteres escapados e em WinAnsi. */
export declare function pdfString(text: string): string;
