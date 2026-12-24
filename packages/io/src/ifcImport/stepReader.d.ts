import { type Lang } from '../i18n.ts';
import type { StepValue } from './step.ts';
export declare class Reader {
    private readonly s;
    private readonly lang;
    private i;
    constructor(s: string, start?: number, lang?: Lang);
    get pos(): number;
    seek(at: number): void;
    private code;
    /** Pula espaços e comentários `/* ... *\/`. */
    skip(): void;
    /** Lê um identificador simples (`IFCWALL`, `DATA`...). */
    ident(): string;
    /** Avança um caractere se for exatamente `ch`. */
    take(ch: string): boolean;
    expect(ch: string): void;
    /** Inteiro sem sinal (id de entidade, índice). */
    int(): number;
    /** Real (aceita sinal, decimal, expoente). */
    real(): number;
    /** Texto STEP com escapes decodificados. */
    str(): string;
    /** Decodifica um escape de barra (o `\` já foi consumido). */
    private escape;
    /** Percorre um parâmetro com a mesma gramática de `value()` (mesmos erros), sem criar o valor. */
    skipValue(): void;
    /** Salta um texto entre apóstrofos (respeitando `''` e escapes) sem montá-lo. */
    private skipStr;
    /** Um parâmetro: ref, número, texto, enum, `$`, `*`, lista ou valor tipado. */
    value(): StepValue;
}
