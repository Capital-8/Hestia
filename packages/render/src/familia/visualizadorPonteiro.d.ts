import { type PecaResolvida } from '@hestia/engine';
import type { FacePeca } from '@hestia/model';
import * as THREE from 'three';
import type { AlvoSelecao3D, CliqueFace3D, CliqueVao3D, HoverVao3D, ModoInteracao3DFamilia, SondaClique3D } from './tiposVisualizador.ts';
import type { PecaNaCena } from './visualizadorPecas.ts';
import type { VaosOverlay } from './vaosOverlay.ts';
/** Configura o raycaster com coordenadas de ponteiro CSS; devolve falso se o canvas tem área zero. */
export declare function prepararRaycasterCanvas(raycaster: THREE.Raycaster, camera: THREE.Camera, canvas: HTMLCanvasElement, clientX: number, clientY: number): boolean;
/** Todas as peças visíveis sob o pixel CSS, da mais próxima para a mais distante, sem repetir índices. */
export declare function pecasSobRaycaster(raycaster: THREE.Raycaster, camera: THREE.Camera, canvas: HTMLCanvasElement, visuais: readonly PecaNaCena[], indiceDoObjeto: WeakMap<THREE.Object3D, number>, clientX: number, clientY: number): Array<{
    indice: number;
    distancia: number;
}>;
/** Índice da peça visível sob o pixel CSS, a distância até ela e a face, ou null. */
export declare function pecaSobRaycaster(raycaster: THREE.Raycaster, camera: THREE.Camera, canvas: HTMLCanvasElement, visuais: readonly PecaNaCena[], indiceDoObjeto: WeakMap<THREE.Object3D, number>, clientX: number, clientY: number): {
    indice: number;
    distancia: number;
    face: FacePeca | null;
} | null;
/** Verifica se a peça bloqueia o hover de espaço no modo Selecionar conforme o alvo ativo. */
export declare function pecaBloqueiaHoverEspaco(alvo: AlvoSelecao3D, achada: {
    indice: number;
} | null, pecas: readonly PecaResolvida[]): boolean;
/** Monta o snapshot de sonda (`SondaClique3D`) para o clique no canvas. */
export declare function montarSondaClique(evento: PointerEvent, raycaster: THREE.Raycaster, camera: THREE.Camera, canvas: HTMLCanvasElement, visuais: readonly PecaNaCena[], indiceDoObjeto: WeakMap<THREE.Object3D, number>, vaosOverlay: VaosOverlay, corpoSob?: (clientX: number, clientY: number) => {
    indice: number;
    distancia: number;
} | null): SondaClique3D;
export interface ContextoPointerUp {
    evento: PointerEvent;
    modoInteracao: ModoInteracao3DFamilia;
    raycaster: THREE.Raycaster;
    camera: THREE.Camera;
    canvas: HTMLCanvasElement;
    visuais: readonly PecaNaCena[];
    pecas: readonly PecaResolvida[];
    indiceDoObjeto: WeakMap<THREE.Object3D, number>;
    vaosOverlay: VaosOverlay;
    temOuvintesSonda: boolean;
    emitirSonda: (s: SondaClique3D) => void;
    corpoSob?: (clientX: number, clientY: number) => {
        indice: number;
        distancia: number;
    } | null;
    selecionar: (i: number | null) => void;
    emitirSelecionar: (i: number | null, somar: boolean) => void;
    selecionarVao: (id: string | null) => void;
    notificarClicarVao: (c: CliqueVao3D) => void;
    notificarClicarFace: (c: CliqueFace3D) => void;
}
export declare function tratarPointerUpVisualizador(ctx: ContextoPointerUp): void;
export declare function tratarPointerMoveVisualizador(ctx: {
    evento: PointerEvent;
    modoInteracao: ModoInteracao3DFamilia;
    alvoSelecao: AlvoSelecao3D;
    raycaster: THREE.Raycaster;
    camera: THREE.Camera;
    canvas: HTMLCanvasElement;
    visuais: readonly PecaNaCena[];
    pecas: readonly PecaResolvida[];
    indiceDoObjeto: WeakMap<THREE.Object3D, number>;
    vaosOverlay: VaosOverlay;
    notificarPassarVao: (h: HoverVao3D | null) => void;
    agendarDesenho: () => void;
}): void;
