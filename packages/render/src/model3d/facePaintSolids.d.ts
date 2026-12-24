import { type JunctionLevel, type ResolvedLevel, type ResolvedWall } from '@hestia/engine';
import { type FaceSlot, type Id, type Project, type Wall } from '@hestia/model';
import { type LevelSolids, type SolidBatch } from './solids.ts';
/** Checks whether any element in `ids` has at least one `FacePaintEntry`. */
export declare function hasFacePaintIn(p: Project | undefined, ids: readonly Id[]): boolean;
/** Fast-path lookup for a single `(elementId, face, layerIndex)` material override. */
export declare function faceSlotMaterialOverride(p: Project | undefined, elementId: Id, face: FaceSlot, layerIndex: number, defaultMaterialId: Id): Id;
/** Cache key suffix for `wallLayerKey` when a wall has face paints. */
export declare function facePaintWallKey(p: Project | undefined, wallId: Id): string;
/** Returns `[extLayerIdx, intLayerIdx]` for the outermost and innermost regular wall layers. */
export declare function wallBoundaryLayerIndices(rw: ResolvedWall): [number, number];
/** Returns `true` if `w.facePaints` has at least one entry applicable to `layerIndex`. */
export declare function wallLayerHasFacePaint(w: Wall, layerIndex: number, extLayerIdx: number, intLayerIdx: number, p?: Project): boolean;
/** Extrudes one resolved wall layer into `byMat` with coplanar face paint splitting and zero z-fighting. */
export declare function appendPaintedWallLayer(byMat: Map<Id, SolidBatch>, rw: ResolvedWall, l: ResolvedWall['layers'][number], p: Project, jl?: JunctionLevel, extLayerIdx?: number, intLayerIdx?: number): void;
/** Builds level wall solids (with painted layers and extrusions) when any wall on the level has face paints. */
export declare function buildPaintedLevelSolids(r: ResolvedLevel, jl: JunctionLevel | undefined, p: Project): LevelSolids;
