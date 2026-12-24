import type { ImportFn, ImportedModel } from './types';
export interface ImportRequest {
    type: 'import';
    id: number;
    name: string;
    bytes: Uint8Array;
    scale?: number;
    /** Para testes: nao calcula a cor media das texturas. */
    skipAverageColor?: boolean;
}
export interface CancelRequest {
    type: 'cancel';
    id: number;
}
export type WorkerInbound = ImportRequest | CancelRequest;
export type WorkerOutbound = {
    type: 'progress';
    id: number;
    fraction: number;
    label: string;
} | {
    type: 'done';
    id: number;
    model: ImportedModel;
} | {
    type: 'error';
    id: number;
    name: string;
    message: string;
};
export declare const IMPORTERS: Record<string, () => Promise<ImportFn>>;
export declare function extensionOf(name: string): string;
/** Todos os ArrayBuffer do modelo, sem repeticao, para transferir sem copiar. */
export declare function collectTransferables(model: ImportedModel): ArrayBuffer[];
export type Post = (msg: WorkerOutbound, transfer?: ArrayBuffer[]) => void;
/** Roda uma importacao e envia progresso, resultado ou erro por `post`. Nunca lanca. */
export declare function runImportRequest(req: ImportRequest, importer: ImportFn, post: Post, signal?: AbortSignal): Promise<void>;
/** Trata uma mensagem recebida pelo Worker. `controllers` guarda os cancelamentos por id. */
export declare function handleWorkerMessage(msg: WorkerInbound, post: Post, controllers: Map<number, AbortController>, resolveImporter?: (ext: string) => Promise<ImportFn> | null): Promise<void>;
