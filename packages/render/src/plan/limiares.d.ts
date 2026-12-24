import type { Viewport } from '../viewport.ts';
/**
 * Decisões da geometria que mudam com o zoom (hachura a partir de 40 px/m, espessura equivalente de uma região a 5 px,
 * linha de interface a 1,6 px...). Em vez de pôr o zoom cru na chave da geometria, cada comparação com o zoom registra o
 * limiar que consultou: entre dois limiares seguidos a geometria é a mesma, então a chave passa a ser a assinatura do
 * zoom (quantos limiares ele já passou), e não o zoom.
 */
export declare class Limiares {
    private readonly vistos;
    /** Anota que a geometria consultou o limiar `z` (zoom em px/m). */
    registrar(z: number): void;
    /** Limiares consultados, em ordem crescente e sem repetição. */
    lista(): number[];
}
/** Vista de construção da geometria: a vista comum, mais o registro de limiares (ausente fora do quadro, nos testes). */
export type VistaComLimiares = Viewport & {
    limiares?: Limiares;
};
/** `v.zoom >= z`, registrando `z` como limiar quando a vista leva o registro. */
export declare function zoomAtinge(v: Viewport, z: number): boolean;
/**
 * Uma região de espessura equivalente `emMetros` (2·área/perímetro) atinge `px` pixels de tela neste zoom? É o mesmo que
 * `emMetros × zoom >= px`, escrito como um limiar de zoom (`px / emMetros`) para a geometria poder registrá-lo.
 */
export declare function espessuraAtinge(v: Viewport, emMetros: number, px: number): boolean;
/** Assinatura do zoom: quantos limiares ele já alcançou. Zooms de mesma assinatura dão a mesma geometria. */
export declare function assinaturaDeZoom(limiares: readonly number[], zoom: number): number;
