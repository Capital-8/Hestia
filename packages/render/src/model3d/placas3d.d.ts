import * as THREE from 'three';
import { type GraphicsCategory, type Id, type Material, type Project, type View3DSettings } from '@hestia/model';
import type { Materiais3D } from './materiais3d.ts';
import type { PickSource } from './cacheMalhas3d.ts';
export interface AmbientePlacas {
    view: View3DSettings;
    levels: readonly {
        levelId: Id;
    }[];
    ocultos: ReadonlySet<Id>;
    revelados: ReadonlySet<Id>;
    halftoneCats: ReadonlySet<GraphicsCategory>;
    chaveFrame: string;
    edges: boolean;
    shadows: boolean;
    wireframe: boolean;
    mats: Materiais3D;
    materialOf: (id: Id) => Material | undefined;
}
/** Camada das placas na cena 3D: geometrias compartilhadas e atualização só das instâncias alteradas. */
export declare class PlacasDaCena {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    /** Fontes de picking só no estilo arame (fora do modelo, ver `ModelScene.buildPickLayer`). */
    picks: PickSource[];
    private readonly entradas;
    private readonly conjuntos;
    private readonly geoms;
    private readonly geometrias;
    private construcoes;
    constructor();
    /** Contadores para testes e diagnóstico: geometrias construídas e georreferências reaproveitadas. */
    estatisticas(): {
        geometrias: number;
        construcoes: number;
        instancias: number;
    };
    private conjuntoDe;
    private geometriaDe;
    private arestasDe;
    private montarFilhos;
    /** Atualiza as placas visíveis: reusa instâncias inalteradas, atualiza matriz das movidas e só cria malhas novas quando muda a geometria. */
    atualizar(p: Project, ambiente: AmbientePlacas): void;
    private coletarPicks;
    /** Libera as geometrias compartilhadas desta cena (chamado no `dispose`). */
    dispose(): void;
}
