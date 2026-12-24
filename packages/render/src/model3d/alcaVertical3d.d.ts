import * as THREE from 'three';
import type { Id } from '@hestia/model';
/** Comprimento visual da seta vertical (m). */
export declare const COMPRIMENTO_ALCA_VERTICAL_3D = 0.4;
/** Raio visual da base da seta (m). */
export declare const RAIO_ALCA_VERTICAL_3D = 0.045;
export interface PontoAlcaVertical3d {
    componentId: Id;
    ligacaoId: string;
    ponto: readonly [number, number, number];
}
export declare class AlcasVerticais3d {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private visuais;
    private assinatura;
    constructor(raiz: THREE.Object3D);
    /** Recria as setas nas pontas livres; `hover` destaca a alça sob o cursor. */
    atualizar(pontas: readonly PontoAlcaVertical3d[], hover?: {
        componentId: Id;
        ligacaoId: string;
    } | null): void;
    quantidade(): number;
    limpar(): void;
    destruir(): void;
}
