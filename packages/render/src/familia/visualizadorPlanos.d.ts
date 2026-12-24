import * as THREE from 'three';
export interface Plano3D {
    id: string;
    eixo: 'x' | 'y' | 'z';
    posM: number;
}
export declare class PlanosNaCena {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private readonly material;
    private geometrias;
    definir(planos: readonly Plano3D[], visivel: boolean, alcance?: number): void;
    limpar(): void;
    destruir(): void;
}
