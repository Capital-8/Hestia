import type { Project } from '@hestia/model';
/**
 * Caches do desenho da prancha (desempenho 0.2.5). O projeto é imutável (immer: o que não muda mantém a mesma
 * referência), então "a versão do modelo" é o conjunto das referências dos campos do projeto, menos `sheets`: mover,
 * redimensionar ou inserir uma vista só troca `sheets`, e o desenho das OUTRAS vistas continua valendo. Editar qualquer
 * campo do modelo (paredes, níveis, tipos, cortes...) troca uma referência e invalida tudo que dependia dele.
 */
export type Sig = readonly unknown[];
/** Assinatura do modelo: pares campo/referência dos campos do projeto que o desenho das vistas lê. */
export declare function modelSig(p: Project): Sig;
export declare function sameSig(a: Sig, b: Sig): boolean;
/** Cache LRU por chave de texto; cada entrada só vale para a assinatura do modelo com que foi calculada. */
export declare class SigCache<V> {
    private readonly max;
    private readonly items;
    hits: number;
    misses: number;
    constructor(max: number);
    get size(): number;
    has(key: string, sig: Sig): boolean;
    get(key: string, sig: Sig): V | undefined;
    set(key: string, sig: Sig, value: V): void;
    clear(): void;
}
/** Devolve o valor do cache ou calcula, guarda e devolve. */
export declare function memo<V>(cache: SigCache<V>, key: string, sig: Sig, compute: () => V): V;
