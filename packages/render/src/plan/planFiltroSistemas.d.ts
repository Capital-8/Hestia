import { type Id, type Project } from '@hestia/model';
import type { FillOp, StrokeOp } from './types.ts';
export declare function destaquesDeFiltroSistemas(p: Project, levelId: Id, planId: Id | undefined, hidden: ReadonlySet<Id> | undefined): {
    fills: FillOp[];
    strokes: StrokeOp[];
};
