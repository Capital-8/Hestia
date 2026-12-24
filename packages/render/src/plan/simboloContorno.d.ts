import { type OpeningGeometry } from '@hestia/engine';
import type { Project } from '@hestia/model';
import { type PlanPaint } from './style.ts';
import type { ViewClass } from '@hestia/engine';
import type { PlanTheme, StrokeOp } from './types.ts';
/**
 * Símbolo de planta do vão livre com forma (troca atômica do furo, docs/estudo-esquadrias/26): os traços do caixilho abrem pela
 * largura REAL do contorno na cota de corte (`openingPlanSymbolPaths`/`cutHalfWidth`). `null` quando o vão não vai por contorno ou
 * tem folha (esquadria com folha segue o símbolo do modelo, que assume caixa retangular: fase 3); o chamador usa o de sempre.
 */
export declare function simboloDoVaoComContorno(p: Project, g: OpeningGeometry, baseZ: number, cls: ViewClass | undefined, cutAbs: number | undefined, theme: PlanTheme, pt: PlanPaint, fillBase: string): StrokeOp[] | null;
