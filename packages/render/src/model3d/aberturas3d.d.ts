import * as THREE from 'three';
import { frameOfWall, type OpeningGeometry, type OpeningModel } from '@hestia/engine';
import { type GraphicsCategory, type Id, type Material, type Opening, type Project, type View3DSettings } from '@hestia/model';
import { type LoteDeGeometria } from './lotesMalha3d.ts';
import type { ElementRange } from './solids.ts';
/** Desenha uma peça articulada (folha aberta) num pai: a geometria, o material, a categoria, as arestas e as faixas. */
export type DesenhoPeca = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: Material | undefined, cat: GraphicsCategory, edges: boolean, ranges: ElementRange[]) => void;
/**
 * Uma esquadria montada: o grupo do vão (com a transformação do vão, e as folhas abertas nas dobradiças) e os lotes das
 * peças fixas, em coordenadas do vão. Quem monta desenha os lotes dentro do grupo (ver `scene3d.ts`, `desenharLotes`).
 */
export interface AberturaMontada {
    grupo: THREE.Group;
    lotes: LoteDeGeometria[];
    /** Silhueta dos grupos físicos (alizar): arestas já sem as juntas internas, em coordenadas do vão. */
    arestasGrupos: number[];
}
/**
 * Esquadria no vão (decisão 0015 §2.4). As peças fixas viram lotes em coordenadas do vão (a transformação fica no grupo),
 * juntados por material dentro da esquadria, para caber numa malha por material e não por peça (ver `lotesMalha3d.ts`).
 * A folha aberta, que gira na dobradiça, fica num pivô próprio (`desenhar`). Categoria oculta ou vão livre de porta: null.
 */
export declare function montarAbertura(p: Project, o: Opening, f: NonNullable<ReturnType<typeof frameOfWall>>, baseZ: number, H: number, view: View3DSettings, linhas: boolean, desenhar: DesenhoPeca): AberturaMontada | null;
/**
 * Monta o vão a partir do modelo já calculado (o mesmo `buildOpeningModel`). `montarAbertura` é o atalho do projeto;
 * esta forma é o que permite validar o batente em L por fixture enquanto o motor de FR1 não está integrado.
 */
export declare function montarAberturaDoModelo(p: Project, o: Opening, g: OpeningGeometry, baseZ: number, model: OpeningModel, view: View3DSettings, linhas: boolean, desenhar: DesenhoPeca): AberturaMontada | null;
/** Uma peça de esquadria como caixa: o material e a matriz que leva a caixa unitária ao mundo. */
export interface CaixaDeAbertura {
    materialId: Id;
    matriz: number[];
    /** Peças do mesmo grupo formam uma peça física (alizar): as arestas internas do grupo não entram. */
    group?: string;
}
/** Peça com seção (batente em L) no caminho instanciado: não é caixa, então vai como prisma à parte. */
export interface PrismaDeAbertura {
    materialId: Id;
    /** Geometria já no mundo, no referencial do vão e com a dobradiça/deslocamento aplicados. */
    geometry: THREE.BufferGeometry;
}
/** Saída do caminho instanciado: caixas unitárias e os prismas que não cabem em instância. */
export interface AberturaEmCaixas {
    caixas: CaixaDeAbertura[];
    prismas: PrismaDeAbertura[];
}
/**
 * Esquadria em caixas (desempenho 3D): cada peça, fixa ou articulada, é uma caixa unitária levada ao mundo por
 * `vão · dobradiça · caixa`, a mesma cadeia de transformações de `montarAbertura` (grupo do vão, pivô da dobradiça, caixa
 * deslocada), só que numa matriz. Mesmas saídas nulas: categoria oculta ou vão livre de porta.
 */
export declare function caixasDaAbertura(p: Project, o: Opening, f: NonNullable<ReturnType<typeof frameOfWall>>, baseZ: number, H: number, view: View3DSettings): CaixaDeAbertura[] | null;
/**
 * Caminho instanciado completo: as peças em caixa viram matrizes de caixa unitária e as peças com `profile` viram
 * prismas com a geometria já no mundo. As duas saídas desenham juntas; a cena agrupa as caixas por material e desenha os
 * prismas nos lotes de geometria. Mesmas saídas nulas de `montarAbertura`.
 */
export declare function caixasEPrismasDaAbertura(p: Project, o: Opening, f: NonNullable<ReturnType<typeof frameOfWall>>, baseZ: number, H: number, view: View3DSettings): AberturaEmCaixas | null;
/** Caminho instanciado a partir do modelo já calculado (ver `montarAberturaDoModelo`). */
export declare function caixasEPrismasDoModelo(p: Project, o: Opening, g: OpeningGeometry, baseZ: number, model: OpeningModel, view: View3DSettings): AberturaEmCaixas | null;
