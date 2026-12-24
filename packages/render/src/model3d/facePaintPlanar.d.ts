import { type CoplanarFacePiece, type MultiPolygon } from '@hestia/geom';
import { type JunctionLevel, type ResolvedFloor, type ResolvedSlab } from '@hestia/engine';
import { type FaceSlot, type Floor, type Id, type Project, type Slab, type SlabSlope } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
export interface PartitionedEntry {
    baseMat: Id;
    explicit: CoplanarFacePiece[];
}
/** Creates a cached face-paint partition lookup for an element layer. */
export declare function makePartitionLookup(p: Project, el: Floor | Slab, layerIndex: number, fallbackMatId: Id, exactBoundaryLayer?: boolean): (slot: FaceSlot) => PartitionedEntry | null;
/** Extrudes one resolved floor or slab layer into `byMat` with face paints on top, bottom, and edges. */
export declare function appendPaintedFloorOrSlabLayer(byMat: Map<Id, SolidBatch>, el: Floor | Slab, l: {
    layerIndex: number;
    materialId: Id;
}, parts: readonly {
    poly: MultiPolygon;
    z0: number;
    z1: number;
}[], cat: 'floor' | 'slab', slope: SlabSlope | null, p: Project, topLayerIdx: number, bottomLayerIdx: number, elBottomZ: number): void;
/** Builds floor solids (handling painted floors and extrusions) when any floor on the level has face paints. */
export declare function buildPaintedFloorSolids(floors: ResolvedFloor[], jl: JunctionLevel | undefined, p: Project): SolidBatch[];
/** Builds slab solids (handling painted slabs and extrusions) when any slab on the level has face paints. */
export declare function buildPaintedSlabSolids(slabs: ResolvedSlab[], jl: JunctionLevel | undefined, p: Project): SolidBatch[];
