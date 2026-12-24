import * as THREE from 'three';
import type { VaoResolvido } from './tiposVisualizador.ts';
type GradeMm = {
    xs: number[];
    zs: number[];
};
/** Realces dos vãos marcados e o fantasma da frente que os cobre (modo Frente no 3D). */
export declare class MarcasFrenteOverlay {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private readonly geoCaixa;
    private readonly geoArestas;
    private readonly realces;
    private readonly fantasma;
    private readonly hover;
    constructor(geoCaixa: THREE.BufferGeometry, geoArestas: THREE.EdgesGeometry);
    /**
     * Fantasma da frente do vão sob o cursor (cinza claro). Aparece só enquanto esse vão NÃO está marcado: sem marcação
     * é o único fantasma do modo Frente; com marcação, some sobre os vãos já marcados (que ficam em azul).
     */
    atualizarHover(vao: VaoResolvido, vaos: readonly VaoResolvido[], marcados: readonly string[], grade: GradeMm | null, espessuraMm: number, baseY: number | null): void;
    /** Esconde o fantasma do vão sob o cursor (o cursor saiu dos vãos). */
    esconderHover(): void;
    /**
     * Atualiza realces e fantasma para `marcados` (ids na ordem da marcação). `grade` nula esconde o fantasma. `baseY` é
     * o plano da face da caixa em metros; sem ele, o fantasma usa o piso do primeiro vão marcado.
     */
    atualizar(vaos: readonly VaoResolvido[], marcados: readonly string[], grade: GradeMm | null, espessuraMm: number, baseY: number | null): void;
    /** Libera os materiais dos realces e do fantasma (chamado na destruição do overlay). */
    descartar(): void;
    private atualizarRealces;
}
export {};
