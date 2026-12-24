import * as THREE from 'three';
import { type FurnitureAsset, type FurnitureMeshDef, type FurnitureQuality, type Id, type Project } from '@hestia/model';
import type { SolidBatch } from './solids.ts';
/**
 * Móveis importados na vista 3D. Instâncias do mesmo asset COMPARTILHAM a geometria: há uma `THREE.InstancedMesh` por
 * (definição, grupo de material, qualidade, espelhada) e cada instância do móvel, vezes cada peça do bloco, é uma matriz.
 * Os arrays de vértices vêm do cache (`furnitureLod.ts`, e o decodificador do modelo) e são os mesmos para todas as
 * instâncias e níveis; o número de `BufferGeometry` não depende do número de instâncias.
 *
 * O picking, o realce e a seleção usam uma malha de caixas (12 triângulos por instância, no mundo) com as faixas de
 * elemento no padrão do repositório; as `InstancedMesh` levam `userData.semPick` e `userData.furnitureIds` (instanceId → id).
 */
/** O que desenhar de uma definição: a versão leve, a completa ou (enquanto a leve é gerada) a caixa dela. */
export type QualidadeDesenhada = 'leve' | 'completo' | 'caixa';
export interface OpcoesMoveis {
    /** Qualidade das instâncias sem `quality` (padrão do projeto). Padrão 'leve'. */
    qualidadePadrao?: FurnitureQuality;
    /** Meta de triângulos desenhados por bloco na versão leve. */
    metaLeve?: number;
    /** Gera a versão leve já, na hora (sem fila): render offscreen e testes. Padrão falso (fila em fatias + caixa). */
    sincrono?: boolean;
    /** Elementos ocultos na vista. */
    ocultos?: ReadonlySet<Id>;
}
/** Instâncias de uma definição com a mesma qualidade e orientação: viram uma `InstancedMesh` (por grupo de material). */
export interface GrupoDeInstancias {
    chave: string;
    asset: FurnitureAsset;
    def: FurnitureMeshDef;
    qualidade: QualidadeDesenhada;
    /** Meta de triângulos da versão leve desta definição. */
    alvo: number;
    espelhada: boolean;
    /** 16 números por instância (mundo, colunas). */
    matrizes: number[];
    /** Id do móvel de cada instância (na ordem das matrizes). */
    ids: Id[];
}
/** Caixa de picking de uma instância: 8 cantos no mundo (24 números) e se a transformação espelha. */
export interface CaixaDeInstancia {
    id: Id;
    cantos: number[];
    espelhada: boolean;
}
export interface PlanoDeMoveis {
    grupos: GrupoDeInstancias[];
    caixas: CaixaDeInstancia[];
    /** Assets com versão leve ainda por gerar (estão na fila). */
    pendentes: FurnitureAsset[];
}
/** Quais instâncias de móvel e quais malhas: o plano é puro (sem three), a montagem vem depois. */
export declare function planFurniture(p: Project, levelId: Id, opt?: OpcoesMoveis): PlanoDeMoveis;
/**
 * Assinatura de qualidade pronta dos móveis de um nível, para a chave do cache de malhas: muda quando uma versão leve
 * fica pronta (o nível é remontado com a malha leve no lugar da caixa). Vazia se o nível não tem móveis.
 */
export declare function assinaturaDeMoveis(p: Project, levelId: Id, opt?: OpcoesMoveis): string;
export interface ContextoMoveis {
    /** Material do grupo de material `materialIndex` do asset, na qualidade desenhada. */
    material(asset: FurnitureAsset, materialIndex: number, qualidade: QualidadeDesenhada, doubleSided?: boolean): THREE.Material;
    /** Material invisível das caixas de picking. */
    pick: THREE.Material;
    /** Material das linhas (wireframe). */
    linha?: THREE.Material;
    /** Wireframe: não desenha as malhas, só as caixas em linhas (e o picking). */
    wireframe?: boolean;
    sombras?: boolean;
}
export interface EstatisticaDeMoveis {
    instancias: number;
    /** Triângulos desenhados (instâncias × peças × triângulos da malha escolhida). */
    triangulos: number;
    /** Chamadas de desenho (uma por `InstancedMesh`). */
    chamadas: number;
    /** `BufferGeometry` criadas (independe do número de instâncias). */
    geometrias: number;
    caixas: number;
}
export interface MoveisDoNivel {
    grupo: THREE.Group;
    stats: EstatisticaDeMoveis;
    plano: PlanoDeMoveis;
}
/** Id do móvel dono de uma instância de uma `InstancedMesh` de móveis (o `instanceId` do raycast). */
export declare function moveisIdDaInstancia(mesh: THREE.Object3D, instanceId: number): Id | undefined;
/** Monta o grupo three dos móveis do nível. Devolve null se o nível não tem móveis desenháveis. */
export declare function buildFurnitureLevel(p: Project, levelId: Id, ctx: ContextoMoveis, opt?: OpcoesMoveis): MoveisDoNivel | null;
/**
 * Lotes (caixas com a faixa do móvel) para o fantasma do móvel sendo inserido ou movido: barato (12 triângulos por
 * instância), no mesmo formato dos genéricos.
 */
export declare function buildFurnitureGhostBatches(p: Project, levelId: Id): SolidBatch[];
