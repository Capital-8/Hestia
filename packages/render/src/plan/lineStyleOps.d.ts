import type { Vec2 } from '@hestia/geom';
import { type DetailLine, type LineStylePattern, type Project } from '@hestia/model';
import type { Espessura, LabelOp, StrokeOp } from './types.ts';
/**
 * Ciclo do padrão em mm de papel: comprimentos alternados traço, vão, traço, vão... (índices pares desenham). O padrão
 * mede o papel, então tem o mesmo tamanho em qualquer escala e zoom.
 */
export declare const LINE_PATTERN_CYCLES: Record<Exclude<LineStylePattern, 'solid'>, readonly number[]>;
/**
 * Distância (m) do meio da linha ao centro do texto, ao longo da normal "para cima" do texto. A caixa do texto gira com a
 * linha: a normal é o eixo da altura da caixa, então o centro fica a meia altura mais o afastamento. Em inclinação o texto
 * girado parece colado à linha (o olho mede a folga na vertical e as pontas da caixa avançam sobre ela): soma-se uma folga
 * que cresce com a inclinação (zero na horizontal e na vertical, máxima a 45°), medida em corpo de fonte.
 */
export declare function lengthLabelOffsetM(spec: {
    textMm: number;
    offsetMm: number;
}, rotationDeg: number, scale: number): number;
/** Pedaços desenhados do padrão ao longo da polilinha; `solid` (ou excesso de pedaços) devolve a polilinha inteira. */
export declare function pedacosDoPadrao(pts: readonly Vec2[], pattern: LineStylePattern, mmM: number): Vec2[][];
export interface DetailLineOpsInput {
    p: Project;
    line: DetailLine;
    scale: number;
    /** Espessura de projeção da categoria na vista: dá a relação px/mm do zoom corrente. */
    projecao: Espessura;
    ink: string;
    select: string;
    selected: boolean;
}
/** Traços (padrão, peso e cor do estilo) e o rótulo de comprimento, se ligado, de uma linha de detalhe. */
export declare function detailLineStyledOps(i: DetailLineOpsInput): {
    strokes: StrokeOp[];
    labels: LabelOp[];
};
