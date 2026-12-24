import * as THREE from 'three';
import type { Ring } from '@hestia/geom';
/**
 * Caixas parametrizadas (desempenho 3D): paredes retas e peças de esquadria são prismas retangulares, e um prisma retangular é a
 * caixa unitária centrada na origem levada ao mundo por uma matriz (centro, giro em z e dimensões). A GPU desenha todas as
 * caixas de um material numa chamada só (`InstancedMesh`), cada uma com a sua matriz; a CPU não gera vértice nenhum.
 * Aqui ficam as contas puras: matriz, retângulo de um anel, separação entre duas caixas, arestas e geometria de picking.
 */
/** Matriz 4×4 em colunas (a ordem do `THREE.Matrix4.elements`): 16 números. */
export type MatrizCaixa = ArrayLike<number>;
/** Tolerância (m) para os lados de um anel formarem um retângulo, e para duas caixas se tocarem. */
export declare const TOLERANCIA_CAIXA = 0.000001;
/** Dimensão mínima (m) de uma caixa de parede: abaixo disso a peça é fina demais para ser instância (fica na geometria). */
export declare const DIMENSAO_MINIMA = 0.0001;
/** Matriz de uma caixa: centro `(cx, cy, cz)`, giro `ang` em torno de z, dimensões `w` (eixo u), `d` (eixo v) e `h` (vertical). */
export declare function matrizDaCaixa(cx: number, cy: number, cz: number, ang: number, w: number, d: number, h: number): number[];
/** Retângulo de planta: centro, giro do eixo do lado `w`, e os dois lados. */
export interface Retangulo {
    cx: number;
    cy: number;
    ang: number;
    w: number;
    d: number;
}
/**
 * O anel como retângulo, ou null se não for um (mais ou menos de 4 cantos, lados que não fecham, ângulo que não é reto, lado
 * mais curto que `DIMENSAO_MINIMA`). Qualquer giro e qualquer sentido (horário ou anti-horário) valem.
 */
export declare function retanguloDoAnel(ring: Ring): Retangulo | null;
/** Caixa de parede: retângulo de planta mais a cota de base e a altura. */
export interface CaixaPlanta extends Retangulo {
    z0: number;
    h: number;
}
/**
 * Folga entre duas caixas: o maior intervalo livre entre as projeções nos eixos das duas e em z. Positiva = separadas por esse
 * tanto; perto de zero = encostadas; negativa = uma entra na outra (a profundidade da penetração).
 */
export declare function folgaEntreCaixas(a: CaixaPlanta, b: CaixaPlanta): number;
/** Acrescenta a `saida` as 12 arestas (pares de pontos) de cada caixa de `matrizes` (16 números por caixa). */
export declare function arestasDasCaixas(matrizes: MatrizCaixa, saida: number[]): void;
/** Geometria de picking e realce de um conjunto de caixas: os triângulos de cada uma levados ao mundo (36 índices por caixa). */
export declare function geometriaDeCaixas(matrizes: MatrizCaixa): THREE.BufferGeometry;
/** Índices por caixa na geometria de picking (`geometriaDeCaixas`). */
export declare const INDICES_POR_CAIXA = 36;
/** A caixa unitária que a cena instancia: centrada na origem, lado 1. */
export declare function criarCaixaUnitaria(): THREE.BoxGeometry;
