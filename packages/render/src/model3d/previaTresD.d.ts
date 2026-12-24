import * as THREE from 'three';
import type { Id } from '@hestia/model';
import { type Superficie3dHit } from './pick3d.ts';
export interface SegmentoPrevia3DVisual {
    a: readonly [number, number, number];
    b: readonly [number, number, number];
    dashed?: boolean;
    invalid?: boolean;
    point?: readonly [number, number, number];
    portKind?: 'livre' | 'ativa';
    normal?: readonly [number, number, number];
    label?: string;
    /** Eixo do mundo que o segmento indica (inferência 3D): X vermelho, Y verde, Z azul. */
    eixo?: 'x' | 'y' | 'z';
    /** Guia de eixo mais fina (opacidade menor) que o traço ativo. */
    fina?: boolean;
    /** Linha da grade do plano de trabalho: traço fino e discreto. */
    grade?: boolean;
}
export interface Raio3DVisual {
    origem: [number, number, number];
    direcao: [number, number, number];
}
/** Raio (m) do anel da porta livre: grande o bastante para a alça "+" do 3D ser vista e clicada. */
export declare const RAIO_PORTA_LIVRE_3D = 0.055;
/** Raio (m) do anel da porta ativa (a que o traçado vai encaixar). */
export declare const RAIO_PORTA_ATIVA_3D = 0.075;
/** Monta o raio 3D em coordenadas do mundo a partir da câmera e do ponto normalizado (-1..1). */
export declare function raioDaCamera3d(camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}): Raio3DVisual;
/** Superfícies 3D visíveis sob `ndc`, ordenadas da mais próxima à mais distante, pulando elementos rejeitados. */
export declare function coletarSuperficies3d(root: THREE.Object3D, camera: THREE.Camera, ndc: {
    x: number;
    y: number;
}, normalizarId?: (id: Id) => Id, aceitar?: (id: Id) => boolean): Superficie3dHit[];
export declare class PreviaTresD {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private assinatura;
    private geos;
    private readonly matValida;
    private readonly matInvalida;
    private readonly matEixos;
    private readonly matEixosFinos;
    private readonly matGrade;
    private readonly matTracejada;
    constructor(raiz: THREE.Object3D);
    atualizar(segs: readonly SegmentoPrevia3DVisual[]): void;
    private adicionarLinhas;
    private limparMalhas;
    destruir(): void;
}
