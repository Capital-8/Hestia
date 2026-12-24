import { type Id, type Project } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
/** Appends 3D extrusion and slat solids for painted elements on a level into `byMat`. */
export declare function appendFaceExtrusionSolids(byMat: Map<Id, SolidBatch>, p: Project, levelId: Id, elementIds?: ReadonlySet<Id>): void;
/** Builds standalone `SolidBatch[]` for face extrusions and slats on a level. */
export declare function buildFaceExtrusionSolids(p: Project, levelId: Id, elementIds?: ReadonlySet<Id>): SolidBatch[];
