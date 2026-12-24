import * as THREE from 'three';
import type { GraphicsCategory, Id } from '@hestia/model';
import { type MatrizCaixa } from './caixas3d.ts';
import type { ElementRange } from './solids.ts';
/**
 * Caixas de um nível agrupadas por categoria e material. O nível guarda as matrizes (`ColecaoCaixas`), e a cena as junta com as
 * dos outros níveis numa `InstancedMesh` por grupo (`gpu/instanciasGpu.ts`). O que o picking, o realce e a seleção leem
 * não vem da malha instanciada: vem de uma malha de picking por grupo, com os triângulos das caixas no mundo e as faixas de
 * elemento (decisão 0016), invisível e dentro do grupo do nível.
 */
/** Caixas de um grupo (categoria e material) de um nível: 16 números por caixa. */
export interface ColecaoCaixas {
    readonly categoria: GraphicsCategory;
    readonly materialId: Id;
    readonly matrizes: Float32Array;
    /** Id do elemento de cada caixa (na ordem das matrizes), para trocar só as caixas de alguns elementos. */
    readonly ids?: readonly Id[];
}
/** Chave do grupo: a categoria (visibilidade e substituição, decisão 0015) e o material, como em `lotesMalha3d.ts`. */
export declare const chaveDaColecao: (categoria: GraphicsCategory, materialId: Id) => string;
/** Acumulador das caixas de um nível durante a montagem. */
export declare class CaixasDoNivel {
    private grupos;
    private arestas;
    /** Acrescenta uma caixa do elemento `id`. Com `comArestas`, suas 12 arestas entram na linha do nível. */
    adicionar(categoria: GraphicsCategory, materialId: Id, id: Id, matriz: MatrizCaixa, comArestas: boolean): void;
    /** Acrescenta arestas já calculadas (pares de pontos), como as da união das caixas de uma camada. */
    adicionarArestas(posicoes: readonly number[]): void;
    /** As coleções acumuladas (sem criar as malhas de picking), com o id de cada caixa. */
    colecoes(): ColecaoCaixas[];
    get vazio(): boolean;
    /**
     * Põe no grupo do nível as malhas de picking (uma por categoria e material, invisíveis, com as faixas de elemento).
     * Devolve as coleções que a cena instancia e as arestas das caixas (a cena junta as de todos os níveis numa linha só).
     */
    montar(grupo: THREE.Object3D, materialPicking: THREE.Material): CaixasMontadas;
}
/** O que um nível entrega à cena: as coleções de caixas e as arestas delas (pares de pontos). */
export interface CaixasMontadas {
    colecoes: ColecaoCaixas[];
    arestas: Float32Array;
}
/** Faixas de elemento de uma lista de caixas (36 índices por caixa); caixas seguidas do mesmo elemento viram uma faixa só. */
export declare function faixasDosIds(ids: readonly Id[]): ElementRange[];
