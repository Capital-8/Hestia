import * as THREE from 'three';
import { type Id, type Project } from '@hestia/model';
/** Violeta do realce de prévia (`--preview` do tema). */
export declare const COR_DO_FANTASMA = 11032055;
/** Opacidade dos fantasmas: translúcidos, mas ainda legíveis sobre o modelo. */
export declare const OPACIDADE_DO_FANTASMA = 0.28;
/** Arestas claras: dão a leitura da geometria quando há muita coisa sobreposta. */
export declare const COR_DAS_ARESTAS = 16118783;
/** Opções da camada de fantasmas. */
export interface OpcoesFantasmas {
    /** Cor das faces e das linhas (padrão `COR_DO_FANTASMA`). */
    cor?: THREE.ColorRepresentation;
    /** Opacidade 0..1 (padrão `OPACIDADE_DO_FANTASMA`). */
    opacidade?: number;
    /** Níveis a considerar; sem eles, todos os níveis em que houver elemento novo. */
    niveis?: readonly Id[];
}
/**
 * Camada de fantasmas do Colar alinhado: os elementos do rascunho que ainda não existem no projeto real,
 * desenhados em violeta translúcido sobre a cena. As malhas levam `userData.ghost` e `userData.semPick`: ficam
 * fora do picking, do realce e do zoom que não atravessa paredes (o realce usa `userData.ranges`, que a camada
 * não tem, e o raio do 3D ignora tudo o que é `semPick`).
 *
 * O grupo não pertence ao modelo da cena (`ModelScene.model`): fica na cena, ao lado dele. Assim não entra no
 * enquadramento padrão, na exportação da prancha nem no cache de malhas por nível.
 */
export declare class CamadaFantasmas {
    /** Grupo a acrescentar à cena (`scene.add(camada.grupo)`). */
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private readonly material;
    private readonly linhas;
    private readonly arestas;
    private caixaInterna;
    private ultimaPrevia;
    private ultimaBase;
    private ultimaAssinatura;
    private ultimosElementos;
    constructor(opcoes?: OpcoesFantasmas);
    /** Quantos elementos do rascunho a camada desenhou na última atualização. */
    get quantidade(): number;
    /** Caixa (mundo) dos fantasmas; vazia quando não há nada novo. */
    get caixa(): THREE.Box3;
    /**
     * Refaz a camada a partir do rascunho (`previa`) e do projeto real (`base`): só o que não existe em `base`
     * vira fantasma. Repetir a mesma prévia não refaz nada. Devolve a caixa dos fantasmas.
     */
    atualizar(previa: Project, base?: Project | null, opcoes?: OpcoesFantasmas): THREE.Box3;
    /** Arestas de leitura da malha fantasma (claras, sem profundidade gravada). */
    private comArestas;
    /** Tira os fantasmas do grupo e libera as geometrias; o material é reaproveitado. */
    limpar(): void;
    /** Limpa e libera também os materiais (a camada não é mais usada). */
    dispose(): void;
}
