import type { Vec2 } from '@hestia/geom';
import type { LancePilha } from './pilarPilha.ts';
/**
 * Recorte do detalhamento de um pilar: o lance do próprio pilar (inteiro) e, se existirem, um pequeno trecho do lance
 * de baixo e do de cima. Só apresentação: escolhe quais lances entram e quanto de cada vizinho se mostra.
 */
export interface JanelaPilar {
    /** Janela vertical mostrada, em metros acima da base do primeiro lance do recorte; infinito quando não há vizinho. */
    zLo: number;
    zHi: number;
}
export declare function lancesDoRecorte(pilha: readonly LancePilha[], pilarId: string): {
    lances: LancePilha[];
    alvo: number;
    numero: number;
    total: number;
};
/** Recorta uma polilinha (x, y = cota) à faixa `[lo, hi]` da cota; devolve os pedaços que sobram. */
export declare function recortarPorCota(pts: readonly Vec2[], lo: number, hi: number): Vec2[][];
