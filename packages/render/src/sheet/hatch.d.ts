import { type HatchKind, type TamanhoPeca } from '@hestia/model';
import { type SheetPoint, type ViewportParts } from './types.ts';
/**
 * Hachura de padrão de superfície na folha (B6 do roteiro de pranchas). A planta desenha a hachura com um padrão de
 * tela de 8 px; no papel o mesmo desenho sai em traços vetoriais de 0,15 mm, recortados ao polígono da superfície
 * pela regra par-ímpar (furos ficam vazios). Espaçamento em mm de papel, fixo, como o padrão de tela; com `tamanho`
 * real (metros) o passo vale na escala da vista e abaixo de 0,8 mm no papel o padrão é omitido.
 */
/** Passo entre retas paralelas de `diagonal` e `cross` (mm de papel). */
export declare const HATCH_PITCH_MM = 1.5;
/** Passo da malha de pontos de `dots` (mm de papel). */
export declare const DOT_PITCH_MM = 2.1;
/** Período mínimo legível da hachura na tela, em pixels: abaixo dele as linhas viram moiré/mancha e a vista usa a cor média. */
export declare const HATCH_MIN_PX = 3;
/** Período da hachura na tela, em pixels: passo em mm de papel × pixels de tela por mm de papel. */
export declare function periodoHachuraPx(pitchMm: number, zoomPxPorMm: number): number;
/** A hachura deve cair para a cor média nesta tela? Sim quando o período em pixels fica abaixo de `HATCH_MIN_PX`. */
export declare function hachuraSimplificada(pitchMm: number, zoomPxPorMm: number): boolean;
/**
 * Fração média pintada pelo padrão de hachura (0..1), para a cor média da tela não cobrir o desenho de linhas. Aproxima
 * a soma de largura/passo de cada família de traços e a área dos pontos, limitada a 18 %.
 */
export declare function coberturaMediaHachura(kind: HatchKind, papel?: {
    lineMm: number;
    dotMm: number;
    pitchMm?: number;
}): number;
type Poly = SheetPoint[][];
/** Opções do padrão real na folha: peça em metros, conversão de metros para mm de papel e origem do mundo no papel. */
export interface HatchPartsOptions {
    tamanho?: TamanhoPeca;
    /** Milímetros de papel por metro do mundo (escala da vista: 1000 / escala). */
    mmPorM?: number;
    /** Denominador da escala da vista (100 = 1:100); alternativa a `mmPorM`. */
    escala?: number;
    /** Posição do ponto (0, 0) do mundo na folha (mm): ancora o alinhamento do padrão ao mover/zoom. */
    origemMm?: SheetPoint;
}
/**
 * Partes de hachura de um polígono (já em mm de papel) para o padrão `kind`, na cor `color` (já misturada ao papel).
 * `solid` cobre o polígono com a cor da hachura; `none` não desenha nada. Com `tamanho` real na sexta posição (ou em
 * `options.tamanho`), o padrão sai no tamanho pedido em metros, convertido por `mmPorM`/`escala` da vista.
 */
export declare function hatchPartsOf(polys: Poly[], kind: HatchKind, color: string, papel?: {
    lineMm: number;
    dotMm: number;
    pitchMm?: number;
    escala?: number;
}, angleDeg?: number, opts?: HatchPartsOptions | TamanhoPeca): ViewportParts;
export {};
