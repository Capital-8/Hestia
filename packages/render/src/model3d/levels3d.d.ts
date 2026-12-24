import * as THREE from 'three';
import { type Id, type Project } from '@hestia/model';
import { type LevelBox, type LevelDatum } from './levelsData.ts';
/**
 * Datum de nível no 3D (revisão 2): **duas linhas** por nível — a da esquerda (com a bolha e o texto) e a de trás,
 * formando um L no canto que está atrás/à esquerda da câmera. O texto é um billboard rotacionado no plano da tela para
 * ficar na mesma direção da linha da esquerda. A cota real fica no eixo das bolhas; o plano do nível é o retângulo
 * entre as duas linhas (a caixa da obra expandida até elas).
 */
/** Lado da caixa da obra. */
export type LevelSide = 'S' | 'N' | 'W' | 'E';
/** Canto da caixa: o L do datum é montado em um deles (os 4 alinhamentos). */
export type LevelCorner = 'SW' | 'SE' | 'NW' | 'NE';
/** Intervalo da cota: do nível selecionado para o de baixo ou para o de cima. */
export type DimensionSide = 'below' | 'above';
/** Dados de uma cota clicável no 3D. */
export interface DimensionInfo {
    levelId: Id;
    neighborId: Id;
    side: DimensionSide;
    /** Δ em metros (positivo). */
    value: number;
}
/** Objetos de um nível: linha da esquerda, linha de trás, bolha e texto. */
export interface LevelView {
    datum: LevelDatum;
    line: THREE.Line;
    lineBack: THREE.Line;
    bubble: THREE.Sprite;
    text: THREE.Sprite;
}
/** Objetos de uma cota entre dois níveis. */
export interface DimensionView {
    info: DimensionInfo;
    line: THREE.Line;
    extensions: THREE.LineSegments;
    ticks: THREE.LineSegments;
    label: THREE.Sprite;
}
/** Estado guardado no grupo: objetos, caixa e o último canto/lado/ponta (histerese). */
export interface LevelsGroupData {
    levels: true;
    views: LevelView[];
    dimensions: DimensionView[];
    data: LevelDatum[];
    box: LevelBox;
    layout: {
        corner: LevelCorner | null;
        leftSide: LevelSide | null;
        bubbleEnd: 'a' | 'b' | null;
    };
}
/** Cores do datum de níveis: linha, seleção, texto, bolha, cota e plano. */
export interface LevelPalette {
    /** Linha de datum dos níveis não selecionados. */
    line: number;
    /** Azul do nível selecionado: linha, bolha, cota e plano. */
    selected: number;
    /** Texto do nome e da cota do nível. */
    text: number;
    /** Fundo da bolha. */
    bubble: number;
    /** Borda e quadrantes da bolha. */
    bubbleBorder: number;
    /** Fundo da etiqueta da cota. */
    dimension: number;
    /** Borda da etiqueta e texto da cota. */
    dimensionBorder: number;
    /** Texto da etiqueta da cota. */
    dimensionText: number;
    /** Plano do nível selecionado. */
    plane: number;
}
/** Paleta do datum de níveis; `dark` acompanha o tema do editor. Devolve uma cópia para não ser mutada. */
export declare function levelPalette(dark: boolean): LevelPalette;
/** Grupo do datum: duas linhas, bolha e texto por nível, o plano do selecionado e as cotas dos vizinhos. */
export declare function buildLevels(p: Project, selected: Id | null, dark?: boolean): THREE.Group;
/**
 * Recalcula o L do datum para a câmera: escolhe o canto atrás/à esquerda (4 alinhamentos), a linha da esquerda e a de
 * trás, a ponta da bolha (sempre a mais à esquerda) e move linhas, bolha, texto e cota. A escolha tem histerese; as
 * posições são contínuas, então durante a órbita o conjunto acompanha a câmera sem tremer.
 */
export declare function layoutLevels(group: THREE.Group, camera: THREE.Camera, forward: THREE.Vector3): void;
/** Libera geometrias, materiais e texturas (inclusive as de canvas) do grupo de níveis, sem liberar duas vezes. */
export declare function disposeLevels(group: THREE.Group): void;
