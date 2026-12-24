import * as THREE from 'three';
import type { Id } from '@hestia/model';
import { type HighlightStyle } from './highlight3d.ts';
/** Ranhuras do realce: a seleção (`sel`), o elemento sob o cursor (`hov`) e o aviso de conflito (`aviso`, decisão 0044). */
export type RanhuraDoRealce = 'sel' | 'hov' | 'aviso';
/** Até esta quantidade de elementos o realce leva também as arestas (montadas na CPU, em cache); acima, só preenchimento. */
export declare const LIMITE_DE_ARESTAS_DO_REALCE = 48;
/**
 * Realces da cena (decisão 0016 §4): um realce por ranhura, num objeto à parte (`camada`), fora do modelo, para não entrar
 * nas malhas do modelo nem no picking por faixas. Só refaz o realce cuja chave mudou.
 *
 * O preenchimento é feito na GPU (`realceGpu3d.ts`): uma sobreposição por malha do modelo, com a máscara da ranhura numa
 * textura. Mudar a seleção escreve 1 byte por elemento e acha as malhas pelo índice id → malhas (montado uma vez por
 * modelo), sem varrer a cena nem montar um objeto por elemento. As arestas (EdgesGeometry em cache por intervalo) só vão
 * junto quando há poucos elementos.
 *
 * A comparação é feita sem montar string: a seleção chega com a mesma referência de array enquanto não muda (o estado do
 * app troca o array, nunca o altera no lugar), e o cursor chega como um array de um elemento novo a cada quadro —
 * comparar 1 id custa menos que juntar todos os ids em texto a 60 quadros por segundo.
 */
export declare class RealcesDaCena {
    private readonly raiz;
    /** Onde as sobreposições ficam; a cena a põe como filha. */
    readonly camada: THREE.Object3D<THREE.Object3DEventMap>;
    private slots;
    private gpu;
    private tabela;
    /** id → malhas do modelo com faixas dele. Montado na primeira necessidade; descartado quando o modelo é refeito. */
    private malhasDoId;
    /** `raiz` é de onde as sobreposições leem as malhas (a cena inteira). */
    constructor(raiz: THREE.Object3D);
    /** Troca o realce da ranhura pelos elementos `ids`, se a cor ou os ids mudaram. */
    definir(slot: RanhuraDoRealce, ids: readonly Id[], style: HighlightStyle): void;
    soltar(slot: RanhuraDoRealce): void;
    /** Tira as três ranhuras (o modelo foi refeito, ou a cena será descartada). */
    soltarTodos(): void;
    /** Sobreposições de GPU hoje na camada (diagnóstico e teste). */
    sobreposicoesNoAr(slot: RanhuraDoRealce): THREE.Mesh[];
    private soltarArestas;
    /** Esvazia a máscara e tira as sobreposições da camada (mantém o cache delas para o próximo realce). */
    private limparGpu;
    private atualizarGpu;
    /** id → malhas do modelo com faixas dele (todas as malhas com `userData.ranges`, inclusive as de picking). */
    private indiceDeMalhas;
    private mesmo;
}
