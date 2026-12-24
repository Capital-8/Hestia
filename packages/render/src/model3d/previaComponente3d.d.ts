import * as THREE from 'three';
import { type Component, type Project } from '@hestia/model';
/**
 * Prévia 3D em tempo real de um componente sendo posicionado da biblioteca: compila as malhas locais uma única vez
 * por família/tipo/espelho usando `buildComponentSolids` e só atualiza `position` e `rotation` a cada movimento do mouse.
 * Todas as malhas recebem `userData.semPick = true` e `userData.ghost = true` para o raio 3D atravessar direto para a
 * parede ou o piso sob o cursor.
 */
export declare class PreviaComponente3D {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private assinatura;
    private recursos;
    constructor();
    atualizar(projeto: Project | null, componente: Component | null): void;
    private reconstruir;
    private limpar;
    destruir(): void;
}
