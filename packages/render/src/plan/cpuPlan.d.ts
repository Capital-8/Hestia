import { type Viewport } from '../viewport.ts';
import type { PlanDrawList } from './types.ts';
/** Renderizador de planta em CPU (Canvas2D): usado só quando não há GPU disponível. */
/** Desenha a planta num canvas 2D, ajustando o tamanho do canvas à vista e ao pixel de tela (DPR). */
export declare function drawPlanOnCanvas(c: HTMLCanvasElement, dl: PlanDrawList, v: Viewport, dpr: number): void;
export declare function drawPlanCpu(ctx: CanvasRenderingContext2D, dl: PlanDrawList, v: Viewport, dpr: number): void;
