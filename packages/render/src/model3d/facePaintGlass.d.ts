import { type CoplanarFacePiece, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { type WallFrame } from '@hestia/engine';
import { type FacePaintEntry, type Id, type Project, type Wall } from '@hestia/model';
export interface WallGlassPassThrough {
    allTransBaseMat: Id | null;
    transPiecesTV: CoplanarFacePiece[];
    transCutTV: MultiPolygon;
}
export interface SideUVMapping {
    scaleU: number;
    polyUV: MultiPolygon;
    uvToSZ: (uv: Vec2) => Vec2;
}
export interface PartitionedFaceEntry {
    baseMat: Id;
    explicit: CoplanarFacePiece[];
}
export declare function oriented(r: Ring, ccw: boolean): Ring;
export declare function unionAll(ms: readonly MultiPolygon[]): MultiPolygon;
export declare function mapMulti(m: MultiPolygon, fn: (pt: Vec2) => Vec2): MultiPolygon;
/** Returns `true` if `matId` resolves to a material with opacity `< 0.999`. */
export declare function isMaterialTransparent(p: Project | undefined, matId: Id | undefined): boolean;
/** Returns `true` if `entry` uses a transparent material on its base or any coplanar region or overlay. */
export declare function entryHasTransparentMaterial(p: Project | undefined, entry: FacePaintEntry | undefined): boolean;
/** Returns `true` if `w` has a `layer: 'all'` face paint on `sideExt` or `sideInt` with a transparent material. */
export declare function wallHasAllLayerTransparency(p: Project | undefined, w: Wall): boolean;
/** Scales `.x` coordinates of a `MultiPolygon` by `scaleU`, leaving `.y` unchanged. */
export declare function scaleMultiU(poly: MultiPolygon, scaleU: number): MultiPolygon;
/** Scales `.x` coordinates of each `CoplanarFacePiece` by `scaleU`, leaving `.y` unchanged. */
export declare function scalePiecesU(pieces: readonly CoplanarFacePiece[], scaleU: number): CoplanarFacePiece[];
/** Collects normalized `(t, v)` transparent pieces and cut polygons across `sideExt` and `sideInt` with `layer: 'all'`. */
export declare function buildWallGlassPassThrough(p: Project, w: Wall, f: WallFrame): WallGlassPassThrough;
/** Collects normalized `(t, v)` transparent cut polygons for a single wall layer's `sideExt` and `sideInt` entries. */
export declare function layerSingleSideGlassCutTV(p: Project, w: Wall, f: WallFrame, layerIndex: number, _sLayerExt: number, _sLayerInt: number): {
    extCutTV: MultiPolygon;
    intCutTV: MultiPolygon;
};
/** Maps a wall lateral facet `(s, z)` polygon to unwrapped `(u, v)` coordinates and provides its inverse `uvToSZ`. */
export declare function wallSideToUVMapping(f: WallFrame, baseZ: number, ln: {
    m: Vec2;
    c: number;
}, polySZ: MultiPolygon, sFace: number): SideUVMapping | null;
/** Maps a non-side wall lateral facet (`endA`/`endB`/`opening:...`) from `(s, z)` to `(u, v)`. */
export declare function wallOtherToUVMapping(f: WallFrame, baseZ: number, ln: {
    m: Vec2;
    c: number;
}, polySZ: MultiPolygon, thick: number): SideUVMapping | null;
/** Merges `layer: 'all'` transparent pieces into an outer lateral face partition. */
export declare function mergeOuterGlassPartition(basePart: PartitionedFaceEntry | null, glass: WallGlassPassThrough, layerMatId: Id, scaleU: number): PartitionedFaceEntry;
