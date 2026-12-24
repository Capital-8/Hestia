import { type Id, type Project } from '@hestia/model';
import type { StrokeOp } from './types.ts';
import type { FloorOps } from './floors.ts';
import type { PlanTheme } from './types.ts';
import { type PlanPaint } from './style.ts';
/**
 * Vegetação em planta: um símbolo por planta (copa com o diâmetro real, tronco, folhas de palmeira, vaso), por espécie.
 * A espessura segue a tabela de penas da categoria `vegetacao`; a cor é a da espécie, salvo cor da categoria.
 */
export declare function vegetacaoOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, _theme: PlanTheme, dark: boolean, paint: PlanPaint, scale?: number): FloorOps;
/** Realce de seleção/hover da vegetação: contorno da copa reforçado. */
export declare function vegetacaoSelectionOps(p: Project, levelId: Id, selection: readonly Id[], hover: Id | null, theme: PlanTheme, hidden?: ReadonlySet<Id>): StrokeOp[];
