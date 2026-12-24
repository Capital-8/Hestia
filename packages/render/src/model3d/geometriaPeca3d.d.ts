import * as THREE from 'three';
import type { PartBox, PartProfile } from '@hestia/engine';
import type { OpeningPiece } from './openingParts.ts';
/**
 * Geometria de uma peça da esquadria no sistema local do vão (x = t, y = s, z = altura). Peça com `profile` vira UM prisma
 * extrudado da seção do modelo: `plane 'ts'` extruda em z (ombreira) e `plane 'sz'` extruda em t (travessa). A caixa
 * envolvente da peça é a mesma que orienta e posiciona o prisma; sem `profile`, é a caixa de sempre.
 */
export declare function geometriaDaPeca(piece: OpeningPiece): THREE.BufferGeometry;
/** Caixa alinhada de uma peça fechada (antes de dobradiça/deslocamento). */
export declare function caixaDaPeca(piece: OpeningPiece): PartBox;
/**
 * Prisma da seção. Em `'ts'` os pontos são (t, s) e a extrusão corre em z a partir de `box.z0`; em `'sz'` os pontos são
 * (s, z) e a extrusão corre em t a partir de `box.t0`; em `'tz'` são (t, z) e a extrusão corre em s a partir de `box.s0`
 * (disco, cilindro). A permutação final põe a geometria no sistema da peça (t, s, z).
 */
export declare function geometriaDoPerfil(profile: PartProfile, box: PartBox): THREE.BufferGeometry;
/** Posição do pivô da dobradiça no sistema local do vão, ou null se a peça não gira. */
export declare function pivoDaPeca(piece: OpeningPiece): {
    x: number;
    y: number;
    z: number;
} | null;
/** Geometria fechada da peça levada para o referencial do pivô: quem gira é o grupo da dobradiça. */
export declare function geometriaRelativaAoPivo(piece: OpeningPiece): THREE.BufferGeometry;
/** Deslocamento do estado aberto (correr), no sistema local do vão. */
export declare function deslocamentoDaPeca(piece: OpeningPiece): {
    dx: number;
    dy: number;
    dz: number;
};
