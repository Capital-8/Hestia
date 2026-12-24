import { type Id, type Project } from '@hestia/model';
import type { PlanTheme, StrokeOp } from './types.ts';
/** Comprimento do traço (mm de papel). */
export declare const TRACO_MM = 3;
/** Distância entre traços vizinhos (mm de papel). */
export declare const PASSO_MM = 1;
/** Traços de condutores dos eletrodutos do pavimento. Vazio sem circuitos, sem fiação ou com as marcas desligadas. */
export declare function marcasDeCondutoresNaPlanta(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number, theme: Pick<PlanTheme, 'ink'>): StrokeOp[];
