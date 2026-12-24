import type { ImportOptions, ImportedModel } from './types';
import type { WorkerInbound, WorkerOutbound } from './importWorker';
/** Subconjunto de `Worker` usado aqui (facilita teste com um Worker falso). */
export interface WorkerLike {
    postMessage(msg: WorkerInbound, transfer?: ArrayBuffer[]): void;
    terminate(): void;
    onmessage: ((e: {
        data: WorkerOutbound;
    }) => void) | null;
    onerror: ((e: {
        message?: string;
    }) => void) | null;
}
export type WorkerFactory = () => WorkerLike;
export interface ImportInWorkerOptions extends ImportOptions {
    /**
     * Transfere o buffer de `file.bytes` ao Worker (o chamador perde o acesso, zero copia). Padrao false: envia uma copia,
     * para o chamador manter os bytes (ex.: guardar o arquivo original no projeto).
     */
    transferInput?: boolean;
    /** Fabrica de Worker (para teste). Padrao: o Worker real do Vite. */
    workerFactory?: WorkerFactory;
}
export declare function importInWorker(file: {
    name: string;
    bytes: Uint8Array;
}, opts?: ImportInWorkerOptions): Promise<ImportedModel>;
