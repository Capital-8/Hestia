import * as THREE from 'three';
import { type Project, type SheetViewport } from '@hestia/model';
import type { ParamsVista3dWasm } from '@hestia/geom';
import { OrbitCamera } from '../model3d/orbit.ts';
import type { CenaVetorial } from './vista3d.ts';
/** Arestas de silhueta (vistas de `olho`): a louça curva não tem aresta viva no contorno, só a virada da face. */
export declare function silhuetas(posicoes: Float32Array, olho: THREE.Vector3, direcao: THREE.Vector3 | null): Float32Array;
/** Câmera da vista: o retrato salvo (ponto de vista ou cópia embutida) ou o enquadramento padrão da edificação. */
export declare function cameraDe(p: Project, vp: SheetViewport, box: THREE.Box3, boxEnquadramento?: THREE.Box3): OrbitCamera;
/**
 * Ajusta o enquadramento 3D à caixa da vista sem mudar direção, alvo nem projeção: se a caixa do modelo não cabe no
 * quadro, afasta a câmera até as oito esquinas ficarem dentro com folga. Assim a prancha mostra o desenho inteiro em
 * vez de recortá-lo na borda (o quadro da vista continua sendo a região de recorte).
 */
export declare function enquadrarNoQuadro(orb: OrbitCamera, box: THREE.Box3, folga?: number): void;
/**
 * Câmera da vista pronta para o papel. O isométrico das instalações sem câmera salva é ortogonal e enquadra os próprios
 * pontos (tubos e peças) para o desenho ocupar o quadro; as demais vistas só se afastam até a caixa caber.
 */
export declare function cameraDoQuadro(p: Project, vp: SheetViewport, cena: CenaVetorial): OrbitCamera;
/** Calcula os parâmetros planos da câmera/viewport para o kernel Rust. */
export declare function parametrosDaCameraVista3d(p: Project, vp: SheetViewport, box: THREE.Box3, boxEnquadramento?: THREE.Box3): ParamsVista3dWasm;
/** Ponto do mundo em mm de papel (y para cima no papel). */
export declare function paraPapel(p: THREE.Vector3, viewProj: THREE.Matrix4, vp: SheetViewport, clip: THREE.Vector4, out: {
    x: number;
    y: number;
}): void;
/** Recorte 2D de um segmento contra o quadro da vista (Liang–Barsky), em mm de papel. */
export declare function recortaSegmento(a: {
    x: number;
    y: number;
}, b: {
    x: number;
    y: number;
}, vp: SheetViewport): {
    a: {
        x: number;
        y: number;
    };
    b: {
        x: number;
        y: number;
    };
} | null;
