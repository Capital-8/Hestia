import type { PecaResolvida } from '@hestia/engine';
export type LadoFitaVisual = 'n' | 's' | 'l' | 'o';
/** Dados de uma fita do catálogo usados no desenho (só o que o 3D precisa). */
export interface FitaVisual {
    /** Cor "#rrggbb"; ausente usa `COR_FITA_PADRAO`. */
    cor?: string;
    /** Espessura da fita (mm) para fora da aresta; ausente usa `ESPESSURA_FITA_PADRAO_MM`. */
    espessura?: number;
}
export interface FitaFaixa {
    lado: LadoFitaVisual;
    /** Centro da caixa da faixa no sistema da família (m). */
    centro: [number, number, number];
    /** Tamanho da caixa nos eixos X, Y e Z (m). */
    tamanho: [number, number, number];
    cor: number;
}
/** Cor neutra de uma fita sem cor no catálogo (creme, como as fitas claras de mercado). */
export declare const COR_FITA_PADRAO = 14866370;
/** Espessura típica de fita de borda quando o catálogo não informa (mm). */
export declare const ESPESSURA_FITA_PADRAO_MM = 0.45;
type PecaParaFita = Pick<PecaResolvida, 'eixo' | 'origem' | 'tamanho' | 'espessura' | 'fita' | 'vazio'>;
/** Faixas de fita de uma peça, na ordem n, s, l, o. Peça vazia, sem fita ou com medida inválida devolve lista vazia. */
export declare function fitasDaPeca(peca: PecaParaFita, fitas?: Readonly<Record<string, FitaVisual>>): FitaFaixa[];
export {};
