/**
 * Orçamento de VRAM da cena 3D (Fase 2.1). O navegador não informa o consumo real (ver `gpu-capacidade.md`), então o
 * orçamento é contábil: cada lote de GPU registra os bytes das suas arrays de capacidade e o gestor soma. O teto padrão
 * fica bem abaixo dos 2 GB do plano e serve de alarme para reallocação/regressão, não de limite de hardware.
 *
 * A residência (o que fica montado em cada nível) continua no `CacheMalhas` por nível, que já é LRU em bytes; aqui só se
 * mede o que foi para a GPU, inclusive os buffers globais que atravessam vários níveis.
 */
export declare const TETO_VRAM_PADRAO: number;
/** Contabilidade por chave (categoria/material ou linha). */
export declare class OrcamentoVram {
    readonly teto: number;
    private por;
    constructor(teto?: number);
    /** Registra o tamanho atual da chave (0 remove). */
    definir(chave: string, bytes: number): void;
    remover(chave: string): void;
    /** Bytes somados de todas as chaves. */
    get usado(): number;
    get livre(): number;
    get excedido(): boolean;
    /** Cópia das chaves e dos bytes, para diagnóstico (ordem de inserção). */
    get entradas(): ReadonlyArray<readonly [string, number]>;
    limpar(): void;
}
