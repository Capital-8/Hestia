import type { MultiPolygon } from '@hestia/geom';
import { type DetailLevel, type Id, type Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { type FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/**
 * Operações 2D dos elementos estruturais (sapatas, vigas e pilares) em planta baixa, separadas por categoria gráfica:
 * cada parte sai com o estilo da SUA categoria no `build.ts` (sapata, viga e pilar têm categorias próprias desde o
 * adendo 2 do ADR 0060). O pilar lê o `PlanPaint` da categoria `column` para o preenchimento e a espessura de corte.
 */
export interface StructuralPlanParts {
    footings: FloorOps;
    beams: FloorOps;
    columns: FloorOps;
}
export declare function structuralPlanParts(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, hidden?: ReadonlySet<Id>, paintColumn?: PlanPaint, scale?: number, 
/** Planta de formas (disciplina de estrutura): desenha também os pilares de baixo que chegam ou passam pelo nível. */
comPilaresQueChegam?: boolean, paintBeam?: PlanPaint, paintFooting?: PlanPaint): StructuralPlanParts;
/** Operações dos três estruturais juntas (compatibilidade): os chamadores antigos recebem a lista na ordem de sempre. */
export declare function structuralPlanOps(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, hidden?: ReadonlySet<Id>, paintWall?: PlanPaint, _paintSlab?: PlanPaint, scale?: number): FloorOps;
/**
 * Destaca pilares, vigas e sapatas sob hover e seleção + alças de ponta para viga isolada.
 */
export declare function structuralSelectionOps(p: Project, levelId: Id, selection: readonly Id[], hover: Id | null, theme: PlanTheme, viewport: Viewport): FloorOps;
/**
 * Pegadas dos elementos estruturais do nível para o modo Reveal.
 */
export declare function structuralPegadas(p: Project, levelId: Id): Map<Id, MultiPolygon>;
