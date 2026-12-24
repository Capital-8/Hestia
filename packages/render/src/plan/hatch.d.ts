import type { Polygon, Vec2 } from '@hestia/geom';
import { type HatchKind, type TamanhoPeca } from '@hestia/model';
import type { HachuraPapel } from './types.ts';
/** Espaçamento entre linhas paralelas da hachura, em metros (o mesmo passo do padrão anterior de 16 px por 0,2 m). */
export declare const HATCH_SPACING = 0.05;
/** Mínimo em pixels entre linhas para o padrão real ainda ser desenhado (abaixo vira mancha: omite). */
export declare const HATCH_MIN_PITCH_PX = 3;
/** Mínimo em mm de papel entre linhas para o padrão real sair no papel (abaixo omite). */
export declare const HATCH_MIN_PITCH_MM = 0.8;
/** Espessura das linhas de hachura, em pixels de tela: não engrossa nem afina com o zoom. */
export declare const HATCH_PX = 1;
/** Espessura e comprimento do ponto do padrão `dots`. */
export declare const DOT_PX = 2;
export declare const DOT_LEN = 0.0125;
/** Diâmetro do ponto dos padrões (grãos e agregado) em fração do ponto de `dots`. */
export declare const POINT_FACTOR = 0.75;
/**
 * Segmento de hachura em metros. `dot` marca um ponto (traço curto de `DOT_PX`) em vez de uma linha de `HATCH_PX`; `point`
 * marca o ponto redondo dos padrões (segmento curtíssimo centrado nele).
 */
export interface HatchSegment {
    a: Vec2;
    b: Vec2;
    dot?: boolean;
    point?: boolean;
}
/** Contadores do cache de segmentos (CPU/folha): o mesmo contorno e padrão não são recalculados. */
export declare function estatisticasSegmentosHachura(): {
    geracoes: number;
    reusos: number;
};
/** Zera os contadores do cache de segmentos. */
export declare function zerarEstatisticasSegmentosHachura(): void;
/**
 * Hachura vetorial de um contorno: segmentos recortados à região (regra par-ímpar, então furos ficam vazios), em metros.
 * `solid` não tem linhas: é só a cor de preenchimento, desenhada pelo chamador. Resultado por contorno fica em cache, com
 * a mesma identidade que o triangulado de `gpuPlan` usa. `spacing` é o passo base em metros (padrão `HATCH_SPACING`); o
 * estilo de prancha o calcula em mm de papel pela escala da vista, e o comprimento do ponto acompanha (um quarto do passo).
 */
export declare function hatchSegments(poly: Polygon, kind: HatchKind, spacing?: number, angleDeg?: number, tamanho?: TamanhoPeca): HatchSegment[];
/** Passo base da hachura em prancha, em mm de papel (o mesmo da folha: `HATCH_PITCH_MM`). */
export declare const PRANCHA_PITCH_MM = 1.5;
/** Espessura do ponto em prancha, em mm de papel (a mesma da folha). */
export declare const PRANCHA_DOT_MM = 0.3;
/** Hachura de prancha na escala 1:`escala`: linha de 0,13 mm até 1:75 e de 0,09 mm nas escalas menores. */
export declare function hachuraDePrancha(escala: number): HachuraPapel;
/** Teto da linha de hachura de prancha com "Linhas finas (tela)" ligada, em pixels: um fio. */
export declare const FINA_LINHA_PX = 1;
/** Teto do ponto de hachura de prancha com "Linhas finas (tela)" ligada, em pixels. */
export declare const FINA_PONTO_PX = 1.5;
/** Piso da linha e do ponto de hachura de prancha, em pixels (abaixo disso a cobertura parcial os deixa como um fio claro). */
export declare const PISO_LINHA_PX = 0.5;
export declare const PISO_PONTO_PX = 0.6;
/**
 * Medidas da hachura em coordenadas do mundo (metros) e em pixels para o `zoom` (px/m); sem `papel`, as de sempre. Em
 * prancha o passo e a espessura vêm do papel na escala da vista (a hachura acompanha o desenho e engrossa com o zoom, como
 * os contornos). Com `fina` ("Linhas finas (tela)"), a espessura fica limitada a um fio, como já acontece com os contornos.
 */
export declare function medidasDaHachura(papel: HachuraPapel | undefined, zoom: number, fina?: boolean): {
    espaco: number;
    linhaPx: number;
    pontoPx: number;
};
