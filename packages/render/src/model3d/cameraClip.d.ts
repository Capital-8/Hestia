/**
 * Planos de recorte da câmera orbital, dimensionados pela distância ao alvo (decisão do corte de parede ao aproximar).
 * Com um plano próximo fixo (0,05 m), uma parede a menos de 5 cm da câmera some e mostra o interior; com um plano
 * proporcional à distância, o corte só alcança a faixa mínima junto da câmera, e a faixa cresce longe do alvo.
 */
/** Constantes dos planos: o plano próximo é `nearRatio` da distância, limitado a [nearMin, nearMax]. */
export declare const CLIP: {
    readonly nearRatio: 0.005;
    readonly nearMin: 0.01;
    readonly nearMax: 0.5;
    /** Plano distante mínimo (m): cobre o modelo e o zoom máximo (600 m). */
    readonly farMin: 2000;
    /** Plano distante = (distância + raio do modelo) · farFactor, quando isso passa do mínimo. */
    readonly farFactor: 2;
};
/** Folga mínima (m) entre a câmera e a primeira superfície no zoom: a face da parede nunca entra no plano próximo. */
export declare const ZOOM_MARGIN = 0.2;
/**
 * Planos de recorte para uma câmera a `distance` (m) do alvo, num modelo de raio `sceneRadius` (m, 0 se vazio).
 * Perto do alvo o plano próximo é pequeno (ex.: 0,5 m → 0,01 m); longe, cresce até 0,5 m. O distante cobre o modelo.
 */
export declare function clipPlanes(distance: number, sceneRadius?: number): {
    near: number;
    far: number;
};
/**
 * Distância nova do zoom. `requested` é a pedida (já calculada pelo passo da roda). `obstacle` é a distância da câmera à
 * primeira superfície do modelo sobre o eixo de visão, ou null. Ao aproximar, a câmera para a `ZOOM_MARGIN` (ou o plano
 * próximo, se for maior) antes dela, para não atravessar a parede. Afastar nunca é limitado; aproximar a partir de
 * dentro da folga não anda.
 */
export declare function zoomedDistance(current: number, requested: number, obstacle: number | null): number;
