import type { Vec2 } from '@hestia/geom';
import type { CotasEstribo } from './formaTrechos.ts';
import type { Lang } from '../i18n.ts';
import type { Pincel } from './pincel.ts';
/** Fator de ampliação da forma desdobrada (as cotas escritas continuam sendo as reais). */
export declare const AMPLIACAO_FORMA = 2.5;
export interface DadosEstribo {
    /** Cotas dos trechos (cm) da barra desdobrada, as mesmas do detalhe de dobramento; `null` = sem cotas de trecho. */
    cotas: CotasEstribo | null;
    lang?: Lang;
    /** Ângulo de gancho da ponta inicial (graus), do metadado da barra; 0 = sem gancho. */
    anguloGancho: number;
    /** Ampliação da forma desdobrada em relação à escala do desenho (padrão `AMPLIACAO_FORMA`). */
    ampliacao?: number;
    /** Raio de dobra e ponta reta reais do gancho (m); com eles a forma sai com o U legível. */
    raioM?: number;
    retoM?: number;
}
/** Tamanhos mínimos no papel (mm) do raio e da ponta do gancho: abaixo disso o U vira dois tracinhos que se tocam. */
export declare const GANCHO_MIN_MM: {
    raio: number;
    ponta: number;
};
export interface FormaEsquematica {
    /** Caminho do eixo da barra, centrado em (0, 0). */
    pts: Vec2[];
    /** Barra de canto (ou longitudinal) que o gancho envolve: centro e raio. */
    canto: {
        c: Vec2;
        r: number;
    };
    raio: number;
}
/**
 * Estribo retangular esquemático de meias dimensões `W`×`H`, com o raio de dobra e a ponta nunca menores que os mínimos
 * pedidos (`raioMin`, `pontaMin`, na unidade do desenho). Os dois ganchos dobram em volta do MESMO canto, com o mesmo
 * raio: ficam duas pernas retas paralelas, a `2·R` uma da outra, abraçando a barra do canto. A geometria é a mesma do
 * modelo 3D (`estriboRetangular2D`), só com o gancho legível. `canto`: 0 = superior direito, 1 = inferior direito,
 * 2 = inferior esquerdo, 3 = superior esquerdo.
 */
export declare function estriboEsquematico(W: number, H: number, raio: number, ponta: number, raioMin: number, pontaMin: number, canto?: number, angulo?: number): FormaEsquematica;
/** Estribo circular esquemático de raio de eixo `Rc`: o anel com o gancho em U legível (mesma regra do retangular). */
export declare function anelEsquematico(Rc: number, raio: number, ponta: number, raioMin: number, pontaMin: number, angulo?: number): FormaEsquematica;
/** Desenha a barra envolvida pelo gancho (ponto cheio dentro do U). */
export declare function desenharBarraDoCanto(p: Pincel, c: Vec2, r: number): void;
/**
 * Estribo desdobrado desenhado com a geometria real da barra gerada pelo app (caminho, dobras e ganchos), ampliado
 * `AMPLIACAO_FORMA` vezes, com a cota de cada lado igual à do detalhe de dobramento e o ângulo do gancho. Alinha o topo em `yTopo` e centra em `cx`.
 * Devolve a altura ocupada (m) para o chamador empilhar o texto da chamada.
 */
export declare function desenharEstriboDesdobrado(p: Pincel, caminho: readonly Vec2[], cx: number, yTopo: number, d: DadosEstribo): {
    yMin: number;
};
/** Estribo circular desdobrado: o anel ampliado, com o gancho em U legível, a cota do diâmetro e o ângulo do gancho. */
export declare function desenharEstriboCircular(p: Pincel, caminho: readonly Vec2[], cx: number, yTopo: number, d: {
    diametroMm: number;
    anguloGancho: number;
    raioM?: number;
    retoM?: number;
    raioAnelM?: number;
}, lang: Lang): {
    yMin: number;
};
