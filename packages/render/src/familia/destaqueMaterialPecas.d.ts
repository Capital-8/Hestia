import * as THREE from 'three';
export declare class DestaqueMaterialPecas {
    private readonly raiz;
    private readonly redesenhar;
    private readonly grupo;
    private readonly preenchimento;
    private readonly contorno;
    private raf;
    private filhos;
    constructor(raiz: THREE.Object3D, redesenhar: () => void);
    /** Liga o destaque nas malhas dadas; lista vazia desliga. */
    definir(malhas: readonly THREE.Mesh[]): void;
    destruir(): void;
}
