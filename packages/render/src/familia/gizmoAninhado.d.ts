import * as THREE from 'three';
import type { AlcaGizmoComponente, AlvoComponente3D } from '../model3d/gizmoComponenteTipos.ts';
import { type CaixaVisual, type GuiaVisual } from './guiasEncaixe.ts';
export type { AlvoComponente3D, CaixaVisual, GuiaVisual };
export interface RetanguloCanvas {
    left: number;
    top: number;
    width: number;
    height: number;
}
/** Ponto do ponteiro (px CSS) no NDC da câmera, dado o retângulo do canvas (Y para cima). Canvas sem área → (0, 0). */
export declare function ndcDoPonteiroNoRect(clientX: number, clientY: number, rect: RetanguloCanvas): {
    x: number;
    y: number;
};
export declare class GizmoAninhado {
    private gizmo;
    private alvo;
    private readonly deslocamento;
    private destruido;
    private readonly raiz;
    private readonly camera;
    private readonly canvas;
    private readonly agendar;
    private readonly guias;
    constructor(raiz: THREE.Object3D, camera: THREE.Camera, canvas: HTMLCanvasElement, agendar: () => void);
    /** Mostra o gizmo sobre `alvo` (cria na primeira vez); `null` oculta-o (sem pick). */
    definirAlvo(alvo: AlvoComponente3D | null): void;
    /** Remonta o gizmo para o alvo atual (escala pela distância da câmera); chamado também ao orbitar. */
    atualizar(): void;
    /** Id da alça de mover sob o ponteiro (ou null). Não altera nada. */
    pick(clientX: number, clientY: number): AlcaGizmoComponente | null;
    /** Realça a alça sob o ponteiro (ou tira o realce); agenda o desenho se mudou. */
    hover(clientX: number, clientY: number): void;
    ndc(clientX: number, clientY: number): {
        x: number;
        y: number;
    };
    /** Preview: soma `dM` (m) à posição dos meshes de `indices` (via `meshDe`) e ao gizmo. Não grava nada. */
    transladar(indices: readonly number[], dM: [number, number, number], meshDe: (indice: number) => THREE.Object3D | undefined): void;
    /** Guias do encaixe do arrasto (m) sobre a caixa; `caixa` null ou lista vazia escondem. Não grava nada. */
    definirGuiasEncaixe(guias: readonly GuiaVisual[], caixa: CaixaVisual | null): void;
    /** Zera o deslocamento de preview e volta o gizmo ao alvo. */
    limparDeslocamento(): void;
    destruir(): void;
}
