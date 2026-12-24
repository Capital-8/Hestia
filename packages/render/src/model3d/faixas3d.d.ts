import * as THREE from 'three';
import type { Id } from '@hestia/model';
import { GestorRecursosGpu, type OpcoesAtualizacao, type OpcoesGestor, type ResultadoGestor } from '../gpu/gestorRecursos.ts';
import type { EntradaNivel } from './cacheMalhas3d.ts';
/**
 * Faixas verticais de níveis (culling por frustum, Fase 2.3). O gestor do R1 junta os níveis em lotes globais por
 * categoria e material; um lote global atravessa o prédio inteiro, então o culling do three nunca descarta nada: o objeto
 * é sempre intersectado pelo frustum, mesmo que só um pavimento apareça.
 *
 * Aqui os níveis são divididos em faixas (pavimentos vizinhos, por ordem do projeto) e cada faixa tem o seu próprio
 * `GestorRecursosGpu`. O resultado são lotes por faixa: um objeto por categoria/material dentro da faixa, com caixa
 * própria — o culling do three (no passe de cor **e** no passe de sombra) passa a descartar faixas fora do frustum. O teto
 * de VRAM é um só para a cena, com o contador de cada faixa somado.
 *
 * Custo: as draw calls de uma vista que mostra o prédio inteiro passam de ~14 para ~14 por faixa (5 faixas em 60
 * pavimentos = ~62, muito abaixo do teto de 500); ao aproximar, só as faixas visíveis desenham. Nenhum buffer é copiado
 * nem duplicado: cada nível vive na faixa dele, como vivia no lote global.
 */
/** Níveis por faixa (padrão): 60 pavimentos viram 5 faixas de 12; 20 pavimentos, 2 faixas. */
export declare const NIVEIS_POR_FAIXA = 12;
/** Teto de faixas: um prédio muito alto não multiplica draw calls sem limite. */
export declare const FAIXAS_MAX = 12;
/** Uma faixa: os níveis que ela contém, o gestor próprio e o que a cena precisa para anexar e orçar a sombra. */
export interface Faixa3D {
    readonly indice: number;
    readonly niveis: Id[];
    readonly gestor: GestorRecursosGpu;
    /** Caixa (mundo) das malhas da faixa; vazia enquanto não há geometria. */
    caixa: THREE.Box3;
    /** Triângulos das malhas de face da faixa (o que o passe de sombra desenharia). */
    triangulos: number;
    solidas: THREE.Mesh[];
    instanciadas: THREE.InstancedMesh[];
    arestas: THREE.LineSegments | null;
}
/** O que a cena anexa ao modelo depois de uma atualização. */
export interface ResultadoFaixas {
    solidas: THREE.Mesh[];
    instanciadas: THREE.InstancedMesh[];
    arestas: THREE.LineSegments[];
    faixas: readonly Faixa3D[];
}
export interface OpcoesFaixas extends OpcoesGestor {
    /** Níveis por faixa (padrão `NIVEIS_POR_FAIXA`). */
    niveisPorFaixa?: number;
    /** Teto de faixas (padrão `FAIXAS_MAX`). */
    faixasMax?: number;
}
/**
 * Faixa de cada nível: blocos de `niveisPorFaixa` na ordem do projeto (que é a ordem de cota), de modo que incluir ou
 * remover um pavimento só mexe na faixa dele (edição incremental). Acima do teto de faixas a divisão fica equilibrada
 * (senão a última faixa absorveria o prédio inteiro). Com 1 faixa o resultado é o do R1 (lote global). Índice fora da
 * lista: -1.
 */
export declare function indiceDaFaixa(i: number, total: number, niveisPorFaixa?: number, faixasMax?: number): number;
/** Quantidade de faixas para `total` níveis. */
export declare function contarFaixas(total: number, niveisPorFaixa?: number, faixasMax?: number): number;
/** Índices desenhados de uma malha (respeita o `drawRange`, como o picking e a contagem de triângulos do S1). */
export declare function indicesDesenhados(geo: THREE.BufferGeometry): number;
/** Triângulos que uma malha desenha (instâncias multiplicam). */
export declare function triangulosDaMalha(malha: THREE.Mesh | THREE.InstancedMesh): number;
/** Caixa (mundo) de um resultado do gestor: os limites que as malhas já calcularam (geometria e instâncias). */
export declare function caixaDoResultado(r: ResultadoGestor): THREE.Box3;
/** Triângulos de face de um resultado do gestor (o que o passe de sombra rasteriza). */
export declare function triangulosDoResultado(r: ResultadoGestor): number;
/**
 * Lotes por faixa: um `GestorRecursosGpu` por faixa vertical. O orçamento de VRAM é um só para a cena: cada faixa tem o
 * seu contador interno (as chaves do R1 são `categoria|material` e se repetiriam entre faixas) e o total é somado aqui,
 * contra um único teto.
 */
export declare class LotesPorFaixa {
    private readonly op;
    readonly niveisPorFaixa: number;
    readonly faixasMax: number;
    /** Teto de VRAM da cena inteira (todas as faixas). */
    readonly teto: number;
    private _faixas;
    /** Total de faixas criadas (o índice estável de cada nível é o da lista de níveis da atualização). */
    private ultimaDistribuicao;
    constructor(op: OpcoesFaixas);
    get faixas(): readonly Faixa3D[];
    /** Bytes contabilizados nas faixas (soma de todas). */
    get bytes(): number;
    /** Orçamento de VRAM da cena (um teto, o usado somado das faixas). */
    get orcamento(): {
        usado: number;
        teto: number;
        livre: number;
        excedido: boolean;
    };
    get quantidade(): number;
    /**
     * Sincroniza as faixas com os níveis dados. `fecharMontagem` vale para cada faixa que já tem todos os níveis dela
     * (o fecho do R1 reordena os segmentos e corta a capacidade, faixa por faixa).
     */
    atualizar(niveis: readonly EntradaNivel[], op: OpcoesAtualizacao, fecharMontagem?: boolean): ResultadoFaixas;
    /** Níveis já aplicados em cada faixa (para testes e diagnóstico). */
    get distribuicao(): readonly (readonly Id[])[];
    dispose(): void;
    /** Agrupa os níveis por faixa, preservando a ordem do projeto dentro de cada uma. */
    private distribuir;
    /** Faixa do índice, criando o gestor na primeira vez. */
    private faixa;
}
