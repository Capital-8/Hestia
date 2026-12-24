import * as THREE from 'three';
export interface DadosEditorMalha {
    /** x,y,z de cada vértice de controle (m, família). */
    pontos: readonly number[];
    faces: readonly (readonly number[])[];
    modo: 'vertice' | 'aresta' | 'face';
    /** Vértices, arestas ("a-b") e faces selecionados, já como texto. */
    selecionados: readonly string[];
    /** Elemento sob o ponteiro (mesmo formato), realçado antes do clique. */
    realce?: string | null;
}
/** Opacidade do véu da face selecionada: baixa, para não mudar a cor aparente do material. */
export declare const OPACIDADE_VEU = 0.12;
export declare class EditorMalhaNaCena {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private readonly agendar;
    private objetos;
    constructor(agendar: () => void);
    /** Mostra a gaiola (ou esconde, com `null`). Recria os objetos: a malha de controle é pequena. */
    definir(dados: DadosEditorMalha | null): void;
    private adicionar;
    private montar;
    private limpar;
    destruir(): void;
}
