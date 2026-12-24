import * as THREE from 'three';
/** Cores dos eixos da origem (padrão de CAD e three.js): X vermelho, Y verde, Z azul. */
export declare const COR_EIXO_X = "#e5484d";
export declare const COR_EIXO_Y = "#30a46c";
export declare const COR_EIXO_Z = "#3e63dd";
/** Comprimento dos eixos na tela, em pixels (constante em qualquer distância da câmera). */
export declare const EIXOS_ORIGEM_PX = 60;
/**
 * Escala (m por unidade do eixo unitário) que mantém o eixo com `px` pixels na tela: altura visível no ponto da origem
 * dividida pela altura da tela em pixels. Perspectiva usa a distância da câmera à origem; ortogonal, a altura da câmera.
 */
export declare function escalaDosEixos(camera: THREE.Camera, alturaPx: number, px?: number): number;
/**
 * Eixos X, Y e Z saindo da origem (0, 0, 0) do projeto. O mundo do projeto é Z para cima (a câmera orbital usa up = Z, e as
 * paredes têm (x, y) em planta e cota em Z), então o eixo azul aponta para cima e o vermelho e o verde ficam no plano
 * horizontal, coincidindo com X e Y da planta. Não é pickável, não está no modelo (fora do enquadramento e das exportações).
 */
export declare class EixosDaOrigem3d {
    readonly group: THREE.Group<THREE.Object3DEventMap>;
    readonly x: THREE.LineSegments;
    readonly y: THREE.LineSegments;
    readonly z: THREE.LineSegments;
    constructor();
    /** Liga ou desliga. Desligado, nada é desenhado. */
    definir(on: boolean): void;
    get visivel(): boolean;
    /** Mantém o comprimento constante na tela para a câmera e a altura de tela dadas. */
    atualizar(camera: THREE.Camera, alturaPx: number): void;
    dispose(): void;
}
