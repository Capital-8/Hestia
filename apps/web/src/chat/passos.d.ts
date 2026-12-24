/**
 * Passos de desfazer do assistente: o texto gravado no histórico (traduzido na hora de mostrar) e, para o registro da
 * conversa, se cada um está desfeito.
 */
import type { ProjectStore } from '@hestia/model';
/** O que é preciso do histórico; o projeto do app tem as duas. */
type Historico = {
    readonly subscribe?: ProjectStore['subscribe'];
    readonly situacaoDoPasso?: ProjectStore['situacaoDoPasso'];
};
export declare const PREFIXO_PASSO = "ia:";
export declare const usePassos: import("zustand").UseBoundStore<import("zustand").StoreApi<{
    readonly desfeitos: ReadonlySet<string>;
}>>;
export declare function rotuloDoPasso(passo: {
    op: string;
    tipo: string;
    n: number;
    nome?: string;
} | null): string;
export declare const ultimoPasso: () => string | undefined;
/** Guarda o passo recém-gravado e passa a acompanhar o Desfazer e o Refazer do projeto. */
export declare function registrarPasso(store: Historico, rotulo: string): void;
export {};
