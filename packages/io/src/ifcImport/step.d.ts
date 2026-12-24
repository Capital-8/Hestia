/**
 * Leitor de texto STEP (STEP, formato do IFC), o formato dos arquivos IFC. Sem dependências: um tokenizador que percorre a string
 * uma vez e guarda cada entidade como uma lista de parâmetros tipados. Tolerante de propósito — o que não interessa fica
 * opaco, e o importador decide depois o que sabe ler.
 *
 * Cuidados que o formato exige e que já custaram caro em outros leitores:
 * - espaço em volta do `=` (`#1 = IFCPROJECT(...)`) é comum;
 * - comentários `/* ... *\/` no meio do arquivo;
 * - textos com apóstrofo dobrado (`''`), `\\` e os escapes `\X2\hhhh...\X0\`, `\X4\`, `\X\hh` e `\S\c`;
 * - parâmetro derivado (`*`), omitido (`$`) e valores tipados (`IFCLENGTHMEASURE(1.0)`).
 */
export type StepValue = {
    k: 'ref';
    id: number;
} | {
    k: 'num';
    v: number;
} | {
    k: 'str';
    v: string;
} | {
    k: 'enum';
    v: string;
} | {
    k: 'null';
} | {
    k: 'derived';
} | {
    k: 'list';
    items: StepValue[];
} | {
    k: 'type';
    name: string;
    arg: StepValue;
};
import type { Lang } from '../i18n.ts';
export interface StepEntity {
    id: number;
    type: string;
    args: StepValue[];
}
export interface StepFile {
    schema: string;
    entities: StepEntities;
    /** Entidades agrupadas por tipo (`IFCWALL`, `IFCFACE`...): evita varrer o arquivo inteiro a cada consulta. */
    types: StepTypes;
    /** Entidades que o tokenizador não conseguiu ler (não impedem o resto do arquivo). */
    broken: number;
}
export declare const siPrefix: (name: string) => number;
/** Converte ponto e vírgula do cabeçalho em schema legível (`IFC4`, `IFC2X3`...). */
export declare function schemaOf(text: string): string;
/** Índice compacto das entidades do arquivo (Structure of Arrays): ~16 bytes por entidade em vez de um objeto com árvore. */
declare class StepIndex {
    readonly text: string;
    private readonly lang;
    count: number;
    ids: Uint32Array<ArrayBuffer>;
    typeIdx: Uint32Array<ArrayBuffer>;
    start: Uint32Array<ArrayBuffer>;
    names: string[];
    nameIndex: Map<string, number>;
    /** `byId[id]` = posição+1 da última entidade com esse id (0 = ausente); vira Map se os ids forem muito esparsos. */
    private dense;
    private sparse;
    private argsCache;
    private typeLists;
    constructor(text: string, lang: Lang);
    push(id: number, type: string, start: number): void;
    /** Monta a busca por id depois da leitura. */
    seal(): void;
    indexOf(id: number): number;
    /** Vale quando é a última entidade com aquele id (a que o `Map` original guardaria). */
    isLive(i: number): boolean;
    entityAt(i: number): StepEntity;
    argsAt(i: number): StepValue[];
    ofType(name: string): StepEntity[];
}
/** Entidades por id, na interface de um `Map` somente leitura (iteração na ordem do arquivo). */
export declare class StepEntities {
    private readonly ix;
    constructor(ix: StepIndex);
    get size(): number;
    get(id: number): StepEntity | undefined;
    has(id: number): boolean;
    values(): IterableIterator<StepEntity>;
    keys(): IterableIterator<number>;
    entries(): IterableIterator<[number, StepEntity]>;
    [Symbol.iterator](): IterableIterator<[number, StepEntity]>;
    forEach(fn: (e: StepEntity, id: number) => void): void;
}
/** Entidades por tipo: a lista de um tipo só é montada quando alguém pede (e fica guardada para as próximas consultas). */
export declare class StepTypes {
    private readonly ix;
    constructor(ix: StepIndex);
    get(name: string): StepEntity[] | undefined;
    has(name: string): boolean;
    /** Nomes dos tipos presentes, na ordem da primeira aparição; não materializa nenhuma lista. */
    keys(): IterableIterator<string>;
    get size(): number;
    [Symbol.iterator](): IterableIterator<[string, StepEntity[]]>;
}
/**
 * Lê o arquivo. Percorre o texto uma vez validando a sintaxe de cada entidade (sem criar os valores) e guarda só id,
 * tipo e posição; os parâmetros são interpretados quando `args` é lido. Erro em uma entidade não derruba as outras:
 * ela é contada em `broken`. O texto precisa continuar vivo enquanto o `StepFile` for usado.
 */
export declare function parseStep(text: string, onProgress?: (done: number, total: number) => void, lang?: Lang): StepFile;
export declare const isRef: (v: StepValue | undefined) => v is {
    k: "ref";
    id: number;
};
export declare const refId: (v: StepValue | undefined) => number | null;
export declare const textOf: (v: StepValue | undefined) => string;
export declare const enumOf: (v: StepValue | undefined) => string;
export declare const numOf: (v: StepValue | undefined) => number | null;
export declare const listOf: (v: StepValue | undefined) => StepValue[];
export {};
