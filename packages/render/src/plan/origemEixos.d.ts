import type { Viewport } from '../viewport.ts';
import type { PlanOps } from './types.ts';
/** Cores dos eixos da origem (padrão de CAD e three.js): X vermelho, Y verde, Z azul. Legíveis nos temas claro e escuro. */
export declare const EIXO_X_COR = "#e5484d";
export declare const EIXO_Y_COR = "#30a46c";
export declare const EIXO_Z_COR = "#3e63dd";
/** Comprimento dos eixos na tela (px), a espessura (px), o raio do círculo do Z (px) e o tamanho da seta (px). */
export declare const EIXOS_PLANTA_PX = 32;
/**
 * Marcador da origem (0, 0) na planta, em metros para o zoom dado (px/m): eixo X vermelho no sentido +X, eixo Y verde no
 * sentido +Y (para cima na tela), rótulos "X" e "Y" nas pontas e um círculo azul na origem (o Z, que sai do papel). O
 * comprimento e a espessura são constantes na tela: o comprimento em metros é `EIXOS_PLANTA_PX / zoom`.
 */
export declare function origemEixosPlanta(zoom: number): PlanOps;
type AtualizacaoDoQuadro = {
    liveKey?: string;
    live?: () => PlanOps;
};
/**
 * Soma o marcador da origem à camada viva do quadro (só na tela de edição: prancha, PDF, DXF e plotagem não passam por aqui).
 * Desligado, devolve a atualização como veio. A chave leva o zoom, porque o comprimento em metros depende dele.
 */
export declare function comEixosDaOrigem<T extends AtualizacaoDoQuadro>(upd: T, ligado: boolean, v: Viewport): T;
export {};
