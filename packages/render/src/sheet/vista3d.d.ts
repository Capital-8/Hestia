import * as THREE from 'three';
import { type Id, type Project, type SheetViewport } from '@hestia/model';
import { type ResolvedLevel } from '@hestia/engine';
import { type TriBvh } from '../model3d/triBvh.ts';
import { type EixoDeRede, type VetoresDaCena } from '../model3d/scene3d.ts';
import { type ViewportParts } from './types.ts';
export interface CenaVetorial {
    trianglePositions: Float32Array;
    triangleIndices: Uint32Array;
    edges: Float32Array;
    box: THREE.Box3;
    /** Caixa usada para enquadramento da câmera (edificação sem terreno vasto). */
    boxEnquadramento: THREE.Box3;
    bvh: TriBvh | null;
    wasmHandle: number;
    /** Eixos das tubulações (isométrico das instalações): não passam pela remoção de linhas ocultas. */
    eixos?: EixoDeRede[] | undefined;
}
/** Diagnóstico da montagem da vista 3D (testes e medição): construções de cena, arestas antes/depois da deduplicação. */
export declare function estatisticasVista3d(): {
    construcoes: number;
    arestasEntrada: number;
    arestasSaida: number;
    triangulos: number;
    bytesTriangulos: number;
    bytesIndices: number;
    bytesArestas: number;
};
export declare function zerarEstatisticasVista3d(): void;
/** Converte segmentos planos `[x0, y0, x1, y1, ...]` em `ViewportParts`. */
export declare function segmentosParaParts(segs: Float32Array): ViewportParts;
export declare function prepararCenaVetorial(vetores: VetoresDaCena, forcarTs?: boolean): CenaVetorial | null;
/** Libera imediatamente o handle Wasm associado a uma cena vetorial (quando descartada). */
export declare function liberarCenaVetorial(cena: CenaVetorial | null): void;
/** Monta uma cena própria (sem provedor) e devolve só a geometria vetorial. */
export declare function construirVetoresVista3d(p: Project, isometrico?: boolean, resolvidos?: ReadonlyMap<Id, ResolvedLevel>): VetoresDaCena | null;
/** Calcula os segmentos visíveis planos `[x0, y0, x1, y1, ...]` a partir de uma cena preparada (Wasm ou TS). */
export declare function segmentosDeCenaVista3d(cena: CenaVetorial, p: Project, vp: SheetViewport): Float32Array;
/** Calcula os segmentos a partir de vetores brutos (útil no worker e nos testes de paridade). */
export declare function vista3dPartsDeVetores(vetores: VetoresDaCena, p: Project, vp: SheetViewport, forcarTs?: boolean): ViewportParts;
export { parametrosDaCameraVista3d } from './vista3dCamera.ts';
export { acrescentarRedes, emPranchaDeInstalacoes, redesDaCenaVista3d, type RedeNoPapel } from './vista3dRedes.ts';
/**
 * Partes da vista 3D para a prancha: caminhos vetoriais em mm de papel, já recortados ao quadro. Sem modelo, devolve
 * vazio (a moldura e a legenda continuam sendo do compositor da prancha).
 */
export declare function vista3dParts(p: Project, vp: SheetViewport): ViewportParts;
