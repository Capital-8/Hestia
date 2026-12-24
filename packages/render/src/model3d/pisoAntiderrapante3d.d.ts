import * as THREE from 'three';
import { type GraphicsCategory, type Id, type Project } from '@hestia/model';
/** Camada própria do piso antiderrapante na cena 3D, com malha reaproveitada por elemento inalterado. */
export declare class PisoAntiderrapante3d {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private readonly material;
    private readonly entradas;
    private criadas;
    constructor();
    /** Contadores para testes e diagnóstico: geometrias construídas e elementos visíveis na camada. */
    estatisticas(): {
        geometriasCriadas: number;
        elementos: number;
    };
    /** Geometria em cache de um elemento (diagnóstico e testes de reaproveitamento). */
    geometriaDoElemento(id: Id): object | undefined;
    /** Atualiza a película: só o elemento novo ou alterado tem a malha refeita; o resto continua o mesmo objeto. */
    atualizar(p: Project, levelIds: ReadonlySet<Id>, ocultos: ReadonlySet<Id>, visivel: (categoria: GraphicsCategory) => boolean): void;
    dispose(): void;
}
