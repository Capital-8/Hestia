import * as THREE from 'three';
import type { EixoAlca } from './alcasPeca.ts';
export interface AlcaFamiliaVisual {
    id: string;
    /** Posição no sistema da família, em metros. */
    posicao: readonly [number, number, number];
    eixo: EixoAlca;
    /** Sentido positivo da seta (padrão +). */
    sentido?: 1 | -1;
}
export declare class AlcasFamilia {
    private readonly camera;
    private readonly canvas;
    private readonly agendar;
    private readonly grupo;
    private readonly raycaster;
    private readonly geoSeta;
    private readonly geoProxy;
    private readonly matProxy;
    private readonly material;
    private readonly materialHover;
    private alcas;
    private alvo;
    private emHover;
    private destruido;
    constructor(raiz: THREE.Object3D, camera: THREE.Camera, canvas: HTMLCanvasElement, agendar: () => void);
    /** Mostra as alças dadas (posições em metros); lista vazia ou `null` esconde. */
    definirAlvo(alvo: readonly AlcaFamiliaVisual[] | null): void;
    private reconstruir;
    /** Reposiciona e reescala as setas (tamanho constante na tela). */
    atualizar(): void;
    private ndc;
    /** Id da alça sob o ponteiro (ou null). Não altera nada. */
    pick(clientX: number, clientY: number): string | null;
    /** Realça a alça sob o ponteiro (ou tira o realce). */
    hover(clientX: number, clientY: number): string | null;
    /** Realça a alça `id` (ou nenhuma). */
    definirRealce(id: string | null): void;
    destruir(): void;
}
