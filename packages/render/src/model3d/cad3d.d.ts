import * as THREE from 'three';
import { type Id, type Project } from '@hestia/model';
/**
 * Linhas do desenho CAD importado na vista 3D. O desenho é um objeto do nível (como um bloco): cada traço vira segmentos
 * na cota do nível mais o `offsetZ` do desenho, com a cor ACI da entidade (ou da camada). Os textos do CAD não entram no
 * 3D por enquanto: só os traços, que é o que o modelo importado representa em planta.
 */
export interface CadLineData {
    /** x, y, z por vértice (m, no mundo); dois vértices por segmento. */
    positions: number[];
    /** RGB 0..1 por vértice, na mesma ordem de `positions`. */
    colors: number[];
}
/**
 * Cor ACI (1 a 255) em RGB 0..1. Ausente, 0 (pelo bloco) ou fora da tabela: cinza escuro. A tabela é a padrão do
 * AutoCAD: 1 a 9 básicas, 10 a 249 em 24 matizes de 10 tons e 250 a 255 em cinzas.
 */
export declare function corAci(aci: number | undefined): [number, number, number];
/**
 * Segmentos das linhas do CAD de um nível, em `z = elevation + (offsetZ ?? 0)`. Cada traço vira segmentos; o traço
 * fechado repete o primeiro ponto no fim. A cor é a da entidade; sem ela, a da camada; sem nenhuma, cinza escuro.
 * `null` quando o nível não tem desenho visível (ou nenhum traço com dois pontos).
 */
export declare function cadLineData(p: Project, levelId: Id, elevation: number): CadLineData | null;
/**
 * Linhas do CAD de um nível para a cena 3D, ou `null` sem desenho visível. `userData.elementIds` e `userData.cadIds`
 * guardam os desenhos do nível (picking futuro); `frustumCulled` falso porque a caixa do desenho não é recalculada quando
 * o nível se move. O material é compartilhado, com as cores por vértice.
 */
export declare function buildCadLines(p: Project, levelId: Id, elevation: number): THREE.LineSegments | null;
