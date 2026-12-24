import * as THREE from 'three';
export interface RetanguloFachadaMm {
    x0: number;
    x1: number;
    z0: number;
    z1: number;
}
export interface GradeFachada {
    xs: readonly number[];
    zs: readonly number[];
    /** Posições (mm) dos cortes da fachada, destacados das faces das prateleiras e divisórias. */
    cortesX: readonly number[];
    cortesZ: readonly number[];
}
/** Ponto (mm) em que o raio cruza o plano da fachada y = `yM` (metros); `null` se o raio é paralelo ou aponta para longe. */
export declare function pontoNoPlanoDaFachada(raio: THREE.Ray, yM: number): {
    xMm: number;
    zMm: number;
} | null;
export declare class FachadaOverlay {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private readonly linhas;
    private readonly linhasCortes;
    private readonly matLinha;
    private readonly matCorte;
    private readonly fantasma;
    private readonly parteSel;
    private readonly guia;
    private grade;
    private gradeVisivel;
    private espessuraCorpoM;
    constructor(geoCaixa: THREE.BufferGeometry, geoArestas: THREE.EdgesGeometry);
    /** Espessura do corpo (mm): define quanto as placas ficam à frente da porta (que ocupa y de −esp a 0). */
    definirEspessura(mm: number): void;
    private get y();
    /** Mostra ou esconde as linhas da grade (só nas ferramentas da fachada). */
    definirGradeVisivel(visivel: boolean): void;
    definirGrade(grade: GradeFachada | null): void;
    private reconstruirLinhas;
    private placa;
    /** Retângulo que o usuário está desenhando; verde quando vale, vermelho quando não. `null` esconde. */
    definirFantasma(r: RetanguloFachadaMm | null, valido?: boolean): void;
    /** Realce da parte da fachada selecionada. */
    definirParteSelecionada(r: RetanguloFachadaMm | null): void;
    /** Guia do corte sob o mouse: linha vertical (`x`) ou horizontal (`z`) em `posMm` ao longo da frente. */
    definirGuia(eixo: 'x' | 'z' | null, posMm: number | null): void;
    destruir(): void;
}
