import * as THREE from 'three';
import { type Id, type Project } from '@hestia/model';
import type { TexturasProvedor3D } from './texturas3d.ts';
/** Assinatura barata da vegetação do projeto: muda só com plantas, espalhamentos, trepadeiras, visibilidade ou o que as afeta. */
export declare function assinaturaVegetacao(p: Project, ocultos: ReadonlySet<Id>): string;
export declare class Vegetacao3d {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    /** Provedor de mapas do app (o mesmo da cena 3D); sem ele ou enquanto carrega, vale a cor média da textura. */
    texturas: TexturasProvedor3D | null;
    private assinatura;
    private baseAssinatura;
    private recursos;
    /** Contagem do último desenho: diagnóstico e testes. */
    instancias: number;
    trepadeiras: number;
    constructor();
    /** Reconstrói só se a vegetação mudou; quando só chegaram texturas novas, atualiza os mapas no lugar sem recriar malhas. */
    atualizar(p: Project, ocultos: ReadonlySet<Id>, visivel: boolean, versaoTexturas?: number): boolean;
    private aplicarTexturasNoLugar;
    private materialDoSlot;
    private limpar;
    private montarPlantas;
    private montarTrepadeiras;
    dispose(): void;
}
