import { type Vec2 } from '@hestia/geom';
import { dimensionFormatStyle, dimensionLaneOffsetMm, type AngularDimensionGeometry, type Dimension, type DimensionGeometry, type DimensionStyle } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import type { Espessura, FillOp, LabelOp, StrokeOp } from './types.ts';
/**
 * Desenho UNIVERSAL das cotas (planta, planta de área, corte e elevação): estilo CAD (marcadores, linhas de extensão com
 * folga e ultrapassagem), texto legível, linha de chamada quando o valor não cabe e anti-sobreposição dos rótulos.
 * Tudo em mm de papel (`DimensionStyle`) × escala da vista; a geometria fica em metros no plano da vista.
 */
export interface DimOps {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Uma cota pronta para desenhar: pontos medidos (ou a geometria angular) e o texto já formatado. */
export interface DimItem {
    d: Dimension;
    a: Vec2;
    b: Vec2;
    text: string;
    ang?: AngularDimensionGeometry;
    /** Estilo da família da cota (`Dimension.familyId`), já resolvido; ausente mantém o estilo global da vista. */
    style?: DimensionStyle;
}
export interface DimLayoutCtx {
    /** Escala de impressão (1:n) da vista. */
    scale: number;
    style?: DimensionStyle;
    /** Vista: decide "cabe no trecho" pelo zoom (e registra o limiar). Sem ela, vale a conta nominal. */
    v?: Viewport;
}
/** Folga da interrupção da linha de cota em volta do texto, em mm de papel. */
export declare const MASCARA_MM = 0.45;
/** Estilo efetivo: padrão + projeto (`style`) + família da cota + campos da própria cota (o último vence). */
export declare function effectiveDimStyle(style: DimensionStyle | undefined, d: Dimension, family?: DimensionStyle): DimensionStyle;
/**
 * Campos de formatação do estilo que valem como definidos pelo projeto: os iguais ao padrão não sobrepõem as unidades do
 * projeto (o padrão `precision: 2` não pode apagar as casas das unidades do projeto). Mesma regra do DXF e da prancha.
 */
export declare const styleFormatOf: typeof dimensionFormatStyle;
/** Retângulo orientado do texto (centro, meia largura/altura e rotação em graus). */
export interface TextBox {
    c: Vec2;
    hw: number;
    hh: number;
    rot: number;
}
export interface DimLayout {
    item: DimItem;
    style: DimensionStyle;
    textMm: number;
    g?: DimensionGeometry;
    ang?: AngularDimensionGeometry;
    textAt: Vec2;
    rotation: number;
    /** Largura/altura do texto em metros. */
    w: number;
    h: number;
    /** O valor cabe no trecho entre as linhas de extensão. */
    fits: boolean;
    /** O texto foi afastado da posição padrão (linha de chamada). */
    moved: boolean;
    leader?: [Vec2, Vec2];
    /** Polilinha da linha de chamada: da origem (meio do trecho medido) até a borda do texto, com o trecho reto final. */
    leaderPath?: Vec2[];
    /** Como o valor foi colocado: `beside` = logo fora, junto à linha de chamada da ponta; `leader` = com linha de chamada. */
    placement?: 'beside' | 'leader';
    box: TextBox;
}
export declare const boxCorners: (b: TextBox, grow?: number) => Vec2[];
export { dimensionLaneOffsetMm };
/**
 * Disposição das cotas de uma vista: posição do texto de cada uma, com linha de chamada quando o valor não cabe e
 * ANTI-SOBREPOSIÇÃO entre os rótulos (determinística: ordem pelo ponto médio e pelo id). Primeiro ficam os rótulos que
 * cabem e os fixos (angulares, `textAt` manual); depois os demais tentam, na ordem, a posição padrão, as pistas
 * alternadas de `LANE_HEIGHTS` (para fora da cota) e, por fim, deslocamentos laterais.
 */
export declare function layoutDimensions(items: readonly DimItem[], ctx: DimLayoutCtx): DimLayout[];
/** Aparência de uma cota no desenho. */
export interface DimLook {
    color: string;
    /** Peso de papel da linha fina (linha de cota, chamadas, extensão) e do marcador. */
    fina: Espessura;
    marcador: Espessura;
    /** Multiplicador de espessura (destaque de hover/seleção). */
    fator?: number;
    /** Texto em negrito (destaque). */
    bold?: boolean;
}
/** Desenha uma cota disposta por `layoutDimensions`. */
export declare function drawDimension(l: DimLayout, scale: number, look: DimLook): DimOps;
