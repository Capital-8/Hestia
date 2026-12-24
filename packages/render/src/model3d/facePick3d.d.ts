import * as THREE from 'three';
import { type Vec2 } from '@hestia/geom';
import { type FaceSlot, type Id, type Project } from '@hestia/model';
export { faceHighlightMesh } from './faceHighlight.ts';
export interface FaceHit {
    elementId: Id;
    kind: 'wall' | 'floor' | 'slab';
    face: FaceSlot;
    layerIndex: number;
    point: {
        x: number;
        y: number;
        z: number;
    };
    normal: {
        x: number;
        y: number;
        z: number;
    };
    uv: Vec2;
}
/** Raycasts the 3D scene root to resolve the exact element face, layer index, and local `(u, v)` coordinates. */
export declare function pickFace(root: THREE.Object3D, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}, p: Project): FaceHit | null;
