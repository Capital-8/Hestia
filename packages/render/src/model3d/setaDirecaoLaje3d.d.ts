import * as THREE from 'three';
import { type Id, type Project } from '@hestia/model';
/** Comprimento da seta da direção da armadura no 3D (m): um quarto da diagonal da laje, entre 0,5 m e 3 m. */
export declare function comprimentoSetaDirecaoLaje(boundary: readonly {
    x: number;
    y: number;
}[]): number;
/** Centro da laje (centroide do contorno; média dos vértices se a área for zero). */
export declare function centroDaLaje(boundary: readonly {
    x: number;
    y: number;
}[]): {
    x: number;
    y: number;
};
interface Seta {
    id: Id;
    x: number;
    y: number;
    z: number;
    graus: number;
    comprimento: number;
}
/**
 * Setas de direção da armadura das lajes selecionadas na vista 3D. Ficam numa camada própria fora do modelo e do
 * picking; só a geometria da seta é refeita quando a seleção, a direção ou a posição das lajes mudam (nada do projeto é
 * recalculado).
 */
export declare class SetasDirecaoLaje3d {
    readonly camada: THREE.Group<THREE.Object3DEventMap>;
    private malha;
    private material;
    private chave;
    private cor;
    private itens;
    constructor(raiz: THREE.Object3D);
    /** Quantidade de setas desenhadas (diagnóstico e testes). */
    quantidade(): number;
    /** Itens da última atualização, com o id da laje e o ângulo resolvido. */
    itensAtuais(): readonly Readonly<Seta>[];
    /** Atualiza as setas da seleção; a cor vem do tema e `ocultos` exclui lajes ocultas na vista. */
    atualizar(project: Project | null, selection: readonly Id[], cor: string, ocultos?: ReadonlySet<Id>): void;
    private removerMalha;
    /** Tira a seta atual (o projeto foi trocado ou a cena vai ser descartada). */
    limpar(): void;
    dispose(): void;
}
export {};
