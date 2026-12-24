import type { SimboloResolvido } from '@hestia/engine';
import type { ViewportParts } from './types.ts';
export interface CaixaSimbolo {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** Desenha o símbolo centralizado na caixa; nada quando o símbolo não tem primitivos válidos. */
export declare function desenharSimboloNaCaixa(out: ViewportParts, simbolo: SimboloResolvido, caixa: CaixaSimbolo, cor?: string): void;
