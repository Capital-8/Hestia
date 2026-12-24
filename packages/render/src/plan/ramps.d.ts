import { type MultiPolygon } from '@hestia/geom';
import { type DetailLevel, type Id, type Project } from '@hestia/model';
import type { ResolvedRamp } from '@hestia/engine';
import type { Viewport } from '../viewport.ts';
import { type FloorOps } from './floors.ts';
import { type StairView } from './stairs.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/**
 * Cota de corte padrão, em m acima da base da rampa (1,20 m, como o corte padrão do intervalo de vista). A planta usa a
 * cota absoluta da vista (`RampView`); sem ela, vale esta, relativa à base de cada rampa.
 */
export declare const RAMP_CUT_HEIGHT = 1.2;
/** Pegada da rampa em planta: a união de lances e patamares (a mesma da seleção e do fantasma). */
export declare function rampFootprint(r: ResolvedRamp): MultiPolygon;
/** Texto da inclinação em % e em `1:X`: `8,33 % (1:12)`. */
export declare const rampSlopeText: (slope: number) => string;
/**
 * Rampas do nível na planta (decisão da rampa §4.1): preenchimento das fatias com a cor do material do tipo (mesma regra
 * da escada); as fatias até a cota de corte saem cheias, as de cima saem leves (alpha 0,35) quando dentro do intervalo de
 * vista. O contorno de cada lance e patamar é contínuo abaixo do corte e tracejado acima. Uma seta de subida e um rótulo
 * com a inclinação por lance; a linha de corte transversal aparece onde o plano cruza o lance. No grosseiro, só o
 * preenchimento da pegada. Com etiquetas ligadas, o código do tipo no centroide.
 */
export declare function rampFills(p: Project, ramps: ResolvedRamp[], theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, view?: StairView, paint?: PlanPaint, scale?: number): FloorOps;
/** Rampas do nível abaixo, apagadas como os pisos e lajes de referência: só o preenchimento da pegada. */
export declare function belowRampOps(ramps: ResolvedRamp[], theme: PlanTheme): FloorOps;
/** Destaque de seleção e de hover das rampas, no padrão dos pisos e lajes (contorno da pegada). */
export declare function rampSelectionOps(p: Project, ramps: ResolvedRamp[], selection: Id[], hover: Id | null, theme: PlanTheme, v: Viewport, grips?: boolean): FloorOps;
