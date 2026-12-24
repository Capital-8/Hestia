import * as THREE from 'three';
import { type CurvaDoVao, type OpeningGeometry } from '@hestia/engine';
import type { Project } from '@hestia/model';
import type { OpeningPiece } from './openingParts.ts';
/**
 * Esquadria curva (0.3.0): em parede em arco (só curva ou curva e inclinada) o batente, a folha e o vidro são varridos ao
 * longo do arco, em vez de caixas retas tangentes. A peça é montada como sempre no referencial do vão (x ao longo da
 * tangente no centro do vão, y na normal, z a partir do peitoril); em parede inclinada ela passa antes pelo referencial da
 * inclinação (`ref`). Depois cada vértice vai ao arco com a mesma lei do furo do sólido da parede: ao longo do arco, o
 * ângulo é `x / R_z` (R_z = R + k·Y_médio, o raio da superfície média na cota do ponto, com o alargamento do cone do
 * `tiltMap`) e o raio é `R + k·y`.
 */
export type { CurvaDoVao };
/** Dados da curva do vão: null quando a parede é reta (a esquadria continua em caixas retas). */
export declare function curvaDoVao(p: Project, g: OpeningGeometry): CurvaDoVao | null;
/**
 * Geometria da peça (no referencial local do vão, antes de `ref`) varrida ao longo do arco. O resultado fica no referencial do
 * vão SEM `ref` (a transformação da inclinação já está dentro da curva): quem desenha usa só rotação e posição do vão.
 */
export declare function curvarGeometria(geo: THREE.BufferGeometry, c: CurvaDoVao, ref: THREE.Matrix4 | null): THREE.BufferGeometry;
/** A peça fechada acompanha o arco; a folha aberta (articulada) gira como corpo rígido no referencial reto. */
export declare const pecaAcompanhaArco: (piece: OpeningPiece) => boolean;
