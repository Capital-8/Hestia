import { type MultiPolygon } from '@hestia/geom';
import type { DetailLevel } from '@hestia/model';
import { type PlanPaint } from './style.ts';
import type { PlanTheme, StrokeOp } from './types.ts';
/**
 * X dos furos quadrangulares de piso, laje ou telhado na planta (decisão 0024 §3): as duas diagonais que ligam os
 * vértices opostos do contorno do furo (shaft, claraboia). Furo com mais de quatro vértices não leva X, porque a
 * diagonal entre vértices opostos só é definida para quadrilátero. No grosseiro o símbolo não sai. A largura é a da
 * projeção da categoria (o X segue a categoria do elemento, com peso e visibilidade dela).
 */
export declare function holeMarkOps(polygon: MultiPolygon, theme: PlanTheme, paint: PlanPaint, detail: DetailLevel): StrokeOp[];
