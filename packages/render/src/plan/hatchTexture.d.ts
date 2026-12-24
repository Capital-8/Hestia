import * as THREE from 'three';
import { type HatchKind, type TamanhoPeca } from '@hestia/model';
/** Texels por família na textura do padrão. */
export declare const HATCH_TEXELS = 4;
/** Máximo de traços de uma família (dois texels). */
export declare const HATCH_MAX_DASHES = 8;
/**
 * Padrão como textura de dados para o fragment shader, uma linha por família: (cos, sin, s0, u0), (passo, avanço da fase,
 * período, nº de traços), traços 0–3 e traços 4–7 (o último componente do 2º par marca o traço grosso). Montada uma vez
 * por padrão e reusada por todos os materiais.
 */
export declare function hatchTexture(kind: HatchKind, tamanho?: TamanhoPeca): {
    textura: THREE.DataTexture;
    familias: number;
};
