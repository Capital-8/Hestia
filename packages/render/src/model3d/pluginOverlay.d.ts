import * as THREE from 'three';
import type { Project } from '@hestia/model';
/**
 * Camada 3D das sobreposições efêmeras de resultado de plugins (`view.overlay`, docs/plugins/11).
 *
 * Tudo fica num `THREE.Group` próprio, fora do grupo do modelo (`ModelScene.model`), marcado com
 * `userData.semPick = true` (picking por raio/BVH ignora) e sem `userData.ranges` (picking por faixas/ID buffer
 * ignora). Não altera materiais, malhas nem o projeto: só desenha por cima, com profundidade sem escrita e
 * `renderOrder` próprio (antes do realce de seleção/hover). As geometrias e materiais criados aqui são liberados
 * em `limpar`/`dispose` e a cada `atualizar`.
 *
 * Formatos estruturais equivalentes aos de `packages/plugin-api/src/overlay.ts` (o pacote render não depende de
 * plugin-api): `elements` por elemento, `faces` paramétricas (parede/piso/laje via `faceHighlightMesh`), `mesh`,
 * `lines` e `points` em coordenadas de mundo. `faces` de outros tipos/faces desconhecidas degradam em silêncio
 * (contadas em `facesIgnoradas`); a legenda não é desenhada no 3D (fica no contrato/store para a UI).
 */
export declare const ORDEM_SOBREPOSICAO_PLUGIN = 9;
export declare const COR_PADRAO_SOBREPOSICAO = "#f59e0b";
export declare const OPACIDADE_PADRAO_SOBREPOSICAO = 0.55;
export declare const OPACIDADE_PADRAO_FACE = 0.45;
export declare const TAMANHO_PADRAO_PONTO = 6;
/** Teto de triângulos extraídos de `elements` por atualização (proteção de memória/tempo em modelos enormes). */
export declare const MAX_TRIANGULOS_ELEMENTOS = 400000;
export interface SobreposicaoElementoEstilo {
    color?: string;
    opacity?: number;
}
export type SobreposicaoElementoCor = string | SobreposicaoElementoEstilo;
export interface CamadaSobreposicaoElementos {
    kind: 'elements';
    colors: Record<string, SobreposicaoElementoCor>;
}
export interface FaceSobreposicao {
    elementId: string;
    face: string;
    color: string;
    opacity?: number;
}
export interface CamadaSobreposicaoFaces {
    kind: 'faces';
    faces: FaceSobreposicao[];
}
export interface CamadaSobreposicaoMalha {
    kind: 'mesh';
    positions: number[];
    indices?: number[];
    color?: string;
    opacity?: number;
}
export interface CamadaSobreposicaoLinhas {
    kind: 'lines';
    segments: Array<[[number, number, number], [number, number, number]]>;
    color?: string;
    width?: number;
    opacity?: number;
}
export interface CamadaSobreposicaoPontos {
    kind: 'points';
    points: Array<[number, number, number]>;
    color?: string;
    size?: number;
    opacity?: number;
}
export type CamadaSobreposicao = CamadaSobreposicaoElementos | CamadaSobreposicaoFaces | CamadaSobreposicaoMalha | CamadaSobreposicaoLinhas | CamadaSobreposicaoPontos;
export interface LegendaSobreposicao {
    title?: string;
    items: Array<{
        color: string;
        label: string;
        value?: string | number;
    }>;
}
export interface SobreposicaoPlugin {
    layers: CamadaSobreposicao[];
    legend?: LegendaSobreposicao;
}
export interface EntradaSobreposicaoPlugin {
    pluginId: string;
    overlay: SobreposicaoPlugin;
    rev?: number;
}
/** Fontes aceitas por `ModelScene.setPluginOverlays`: entradas, mapa pluginId→overlay ou registro por chave. */
export type FonteSobreposicoesPlugin = ReadonlyMap<string, SobreposicaoPlugin> | readonly EntradaSobreposicaoPlugin[] | Readonly<Record<string, SobreposicaoPlugin>>;
/** Camada que o `ModelScene` mantém na cena (fora do modelo e do picking). */
export declare class CamadaSobreposicoesPlugin {
    /** Grupo a acrescentar à cena (`scene.add(camada.grupo)`), irmão do grupo do modelo. */
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private ultimaFonte;
    private ultimoProjeto;
    private ultimaRaiz;
    /** Diagnóstico: objetos de overlay no ar, triângulos de elementos extraídos e faces ignoradas. */
    quantidadeObjetos: number;
    triangulosElementos: number;
    facesIgnoradas: number;
    truncado: boolean;
    constructor();
    /**
     * Refaz a camada a partir das sobreposições dos plugins. `project` é necessário só para `faces` (sem ele as faces
     * são ignoradas e contadas em `facesIgnoradas`); `raiz` é de onde saem as malhas dos `elements` (normalmente a cena).
     */
    atualizar(fonte: FonteSobreposicoesPlugin | null | undefined, project?: Project | null, raiz?: THREE.Object3D | null, opcoes?: {
        forcar?: boolean;
    }): void;
    /** Tira e libera todos os objetos/geometrias/materiais da camada (mantém o grupo vazio na cena). */
    limpar(): void;
    /** Libera tudo e tira o grupo da cena (fim do `ModelScene`). */
    dispose(): void;
}
