import * as THREE from 'three';
import { type Project } from '@hestia/model';
import type { FaceHit } from './facePick3d.ts';
/** Builds a lightweight semi-transparent hover highlight mesh for the picked face/layer. */
export declare function faceHighlightMesh(p: Project, hit: FaceHit, layerMode: 'all' | 'layer', color?: number): THREE.Mesh | null;
