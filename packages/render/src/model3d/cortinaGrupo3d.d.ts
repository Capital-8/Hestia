import * as THREE from 'three';
import type { Id, Material, Project, View3DSettings } from '@hestia/model';
import { type MalhaCortinaProjeto } from '@hestia/engine';
import type { Materiais3D } from './materiais3d.ts';
import type { PickSource } from './cacheMalhas3d.ts';
import type { GrupoDeRealceCortina } from './realceCortina3d.ts';
/** Ordem de desenho do vidro: depois dos opacos (ADR 0056 §9). */
export declare const ORDEM_VIDRO = 4;
/** O que a cena guarda de um nível com cortina. */
export interface GrupoCortina {
    grupo: THREE.Group;
    picks: PickSource[];
    /** Caixa (mundo) de cada cortina, para o "Ir para" e o enquadramento da seleção. */
    caixas: Map<Id, THREE.Box3>;
    mats: string[];
    /** Quantos desenhos o nível tem: um InstancedMesh por (protótipo, material, transparência) e uma malha por peça avulsa. */
    desenhos: number;
    /** Quantas instâncias no total. */
    instancias: number;
    /** O que o realce de seleção/cursor precisa deste nível (desenhos e ângulo das arestas); ver `realceCortina3d.ts`. */
    realce: GrupoDeRealceCortina;
}
export interface OpcoesGrupoCortina {
    view: View3DSettings;
    edges: boolean;
    shadows: boolean;
    anguloAresta: number;
    mats: Materiais3D;
    material: (id: Id) => Material | undefined;
    visivel: (wallId: Id) => boolean;
    revelado: (wallId: Id) => boolean;
    materialReveal: () => THREE.Material;
}
/**
 * Monta o grupo 3D das cortinas de UM nível a partir da malha do kernel: um `InstancedMesh` por (protótipo, material, transparência), de modo que uma
 * cortina de 60 células custa ~4 desenhos e não 250. Montantes e painéis sólidos são opacos; o vidro vai em lote próprio (`renderOrder` maior, sem
 * escrita de profundidade, sem sombra). A peça de picking são as caixas da parede (células menos o vão das esquadrias, montantes e avulsos; ver
 * `pecasDePickDaCortina`): o InstancedMesh não entra no raio (`semPick`), e o vão da porta fica sem superfície de cortina.
 */
export declare function montarGrupoCortina(p: Project, malha: MalhaCortinaProjeto, donos: ReadonlySet<Id>, o: OpcoesGrupoCortina): GrupoCortina | null;
/** O que a cena desenha de uma cortina sem kernel: só o eixo (linha na altura média da parede). */
export declare function grupoSoEixos(eixos: ReadonlyArray<{
    a: {
        x: number;
        y: number;
    };
    b: {
        x: number;
        y: number;
    };
    z: number;
}>, mats: Materiais3D): THREE.Group | null;
