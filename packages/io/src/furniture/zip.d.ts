import type { ImportedModel, ImportOptions } from './types.ts';
export declare const ZIP_MAX_BYTES: number;
export declare const ZIP_MAX_ENTRIES = 500;
export declare const ZIP_MAX_UNPACKED_BYTES: number;
/** Le um ZIP e devolve o modelo principal. Lanca ImportError para entradas inseguras ou limites excedidos. */
export declare function readZip(file: {
    name: string;
    bytes: Uint8Array;
}, opts: ImportOptions | undefined): Promise<ImportedModel>;
