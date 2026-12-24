import type { PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import type { FaceExternaCaixa, ModoInteracao3DFamilia, VaoResolvido } from './tiposVisualizador.ts';
export interface CaixaLimites {
    min: [number, number, number];
    max: [number, number, number];
}
export interface HitVao {
    vao: VaoResolvido;
    hit: THREE.Intersection;
    volume: number;
}
export interface BlocoVisual {
    grupo: THREE.Group;
    mesh: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
    arestas: THREE.LineSegments;
    materialArestas: THREE.LineBasicMaterial;
}
export interface FaceExternaVisual {
    face: FaceExternaCaixa;
    mesh: THREE.Mesh;
    arestas: THREE.LineSegments;
}
export declare const FACES_EXTERNAS: readonly FaceExternaCaixa[];
export declare const COR_HOVER_VAO = 43263;
export declare const COR_SEL_VAO = 30932;
export declare const COR_FANTASMA = 1096065;
export declare const COR_FANTASMA_ARESTA = 366185;
export declare const COR_FANTASMA_IMA = 440020;
export declare const COR_FANTASMA_IMA_ARESTA = 947344;
export declare const COR_FANTASMA_FRENTE = 9741240;
export declare const COR_FANTASMA_FRENTE_ARESTA = 6583435;
export declare const COR_FACE_HOVER = 30932;
export declare const COR_SETA_FRENTE = 6583435;
export declare function modoUsaFaceExterna(modo: ModoInteracao3DFamilia): boolean;
/** Ferramentas da fachada: o 3D mostra a grade da frente e o picking de espaços fica desligado. */
export declare function modoFachada(modo: ModoInteracao3DFamilia): boolean;
export declare function modoUsaChapaFantasma(modo: ModoInteracao3DFamilia): boolean;
export declare function eixoDoModo(modo: ModoInteracao3DFamilia): 'x' | 'z';
export declare function volumeVao(vao: VaoResolvido): number;
export declare function pertoDaBordaDoVao(ponto: THREE.Vector3, vao: VaoResolvido): boolean;
/** Calcula os limites [min, max] das peças sólidas (ou todas se só houver vazias). */
export declare function limitesDasPecas(pecas: readonly PecaResolvida[]): CaixaLimites | null;
/** Calcula a união [min, max] dos vãos quando ainda não há peças. */
export declare function limitesDosVaos(vaos: readonly VaoResolvido[]): CaixaLimites | null;
/** Ponto médio do segmento do raio dentro da AABB do vão (fallback para incidência perpendicular ao eixo). */
export declare function pontoMedioRaioNaCaixa(raio: THREE.Ray, min: readonly [number, number, number], max: readonly [number, number, number]): THREE.Vector3 | null;
/** Passo (mm) em que a cota do clique é arredondada ao criar prateleira ou divisória. */
export declare const PASSO_COTA_CLIQUE_MM = 10;
/**
 * Calcula a posição normalizada e as distâncias em mm até início/fim internos do vão. O imã do meio (0,5 ± 3%) vence;
 * fora dele a cota do início arredonda a múltiplo de `PASSO_COTA_CLIQUE_MM` (a chapa fantasma anda em passos de 10 mm
 * e a posição devolvida já corresponde à cota arredondada). Início + chapa + fim = extensão do vão.
 */
export declare function calcularPosicaoNoVao(vao: VaoResolvido, pontoLocal: THREE.Vector3, eixo: 'x' | 'z', espessuraPadraoMm: number, passoMm?: number): {
    posicaoNormalizada: number;
    medidaInicioMm: number;
    medidaFimMm: number;
};
/** Seta discreta no plano XY apontando para -Y (frente do móvel). */
export declare function criarGeometriaSetaFrente(): THREE.ShapeGeometry;
/** Calcula centro e dimensões da placa externa correspondente à face. */
export declare function geometriaFaceExterna(face: FaceExternaCaixa, limites: CaixaLimites): {
    centro: [number, number, number];
    escala: [number, number, number];
};
export declare function criarBlocoVisual(geoCaixa: THREE.BufferGeometry, geoArestas: THREE.EdgesGeometry, nome: string, cor: number, opacidade: number, corArestas: number, opacidadeArestas: number): BlocoVisual;
export declare function descartarBlocoVisual(bloco: BlocoVisual): void;
export declare function selecionarCandidatoVao(candidatos: HitVao[], modo: ModoInteracao3DFamilia, grupo: THREE.Object3D, alvoPorta?: 'inteiro' | 'vao'): HitVao;
export declare function calcularPontoLocalNoVao(grupo: THREE.Object3D, raycaster: THREE.Raycaster, escolhido: HitVao, modo: ModoInteracao3DFamilia): THREE.Vector3;
export declare function atualizarBlocoChapaFantasma(chapaFantasma: BlocoVisual, vao: VaoResolvido, eixo: 'x' | 'z', posicaoNormalizada: number, espessuraPadraoMm: number): void;
