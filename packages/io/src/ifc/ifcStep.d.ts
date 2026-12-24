/**
 * Escritor de texto STEP (STEP, formato do IFC) para o IFC4, sem dependências. Cada entidade vira uma linha `#n=TIPO(...);` com ids
 * sequenciais a partir de #1, na ordem em que é criada: a mesma entrada dá o mesmo texto (determinismo).
 */
/** Referência a outra entidade: `#n`. */
export declare const ref: (id: number) => string;
/** Atributo omitido (`$`). */
export declare const OMIT = "$";
/** Enumeração IFC: `.NAME.`. */
export declare const en: (name: string) => string;
/** Lista STEP: `(a,b,c)`. */
export declare const list: (items: readonly string[]) => string;
/**
 * Real STEP com ponto decimal e 6 casas (1 µm, em metros). Zero negativo e resíduos abaixo de 5e-7 saem como zero, para o
 * texto não depender do sinal de um zero numérico.
 */
export declare function num(v: number): string;
/**
 * Texto STEP entre apóstrofos. Apóstrofo dobra e barra vira `\\`. Caractere fora do ASCII imprimível vai em UTF-16 dentro
 * de `\X2\ ... \X0\` (a forma que o IFC usa para acentos e símbolos: "Térreo" sai como `T\X2\00E9\X0\rreo`).
 */
export declare function stepString(s: string): string;
/** Inteiro STEP. */
export declare const int: (v: number) => string;
/** Escritor de entidades: `add` devolve o id da entidade criada. */
export declare class StepWriter {
    private readonly lines;
    private next;
    /** Cria a entidade `TIPO(args)` e devolve o seu id. */
    add(type: string, args: readonly string[]): number;
    /** Linhas STEP já escritas, na ordem de criação (localizar uma entidade pelo GlobalId depois de criada). */
    get written(): readonly string[];
    /** Texto completo do arquivo: cabeçalho, seção DATA com as entidades e o rodapé. */
    text(opts: {
        fileName: string;
        timestamp: string;
    }): string;
}
