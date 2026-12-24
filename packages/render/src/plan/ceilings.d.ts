import { type ResolvedCeiling } from '@hestia/engine';
import type { DetailLevel, Id, Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { type FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/** Cor do forro na planta: a do material da primeira camada (a de cima, como no tipo), ou cinza sem material. */
export declare function ceilingFillMaterial(c: ResolvedCeiling): Id | undefined;
/**
 * Forros na planta de forro (decisão 0021): contorno e furos preenchidos com a cor do material da primeira camada, com
 * hachura em médio/fino com zoom suficiente, e a faixa de contorno como nas lajes. Com etiquetas ligadas, marca e área.
 * Só a planta de forro (direção 'up') chama esta função; na planta baixa forro não é desenhado.
 */
export declare function ceilingFills(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, hidden?: ReadonlySet<Id>, paint?: PlanPaint, scale?: number): FloorOps;
/** Destaque de seleção e de hover dos forros na planta de forro, no mesmo padrão das lajes. */
export declare function ceilingSelectionOps(p: Project, levelId: Id, selection: Id[], hover: Id | null, theme: PlanTheme, v: Viewport, hidden?: ReadonlySet<Id>, grips?: boolean): FloorOps;
