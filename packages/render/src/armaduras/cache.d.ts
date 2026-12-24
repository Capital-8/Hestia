import { type ArmaduraBarra, type ArmaduraDef, type ArmaduraGerada, type ArmaduraTipo, type Element, type Id, type Project } from '@hestia/model';
/**
 * Adaptador único sobre o cache por elemento de `gerarArmaduraEstrutural` (modelo).
 *
 * O modelo já guarda cada geração validada contra as dependências reais do elemento (tipo, regras efetivas, recobrimento,
 * prefixo, cotas, aberturas, estacas e pilar vinculado). Manter outro cache aqui duplicava a checagem e, pior, podia
 * reaproveitar um resultado velho quando uma dependência mudava. Este módulo só expõe a API e os contadores de fluidez
 * usados pelo desenho 3D, pela projeção 2D e pela planta, sem guardar uma segunda geração.
 */
/** Contador opcional de gerações ([fluidez] e testes de CPU). */
export declare const contagemGeracoesArmadura: {
    total: number;
    porElemento: Map<string, number>;
};
/** Gera a armadura do elemento com o cache único do modelo; devolve o mesmo resultado enquanto nada nele mudar. */
export declare function gerarArmaduraComCache(project: Project, element: Element, tipo: ArmaduraTipo): ArmaduraGerada;
/** Vista da geração para o desenho (barras + regras efetivas + tipo), reutilizada pelo objeto gerado do cache único. */
export interface ArmaduraGeradaElemento {
    readonly barras: readonly ArmaduraBarra[];
    readonly avisos: readonly string[];
    readonly regras: readonly ArmaduraDef[];
    readonly tipo: ArmaduraTipo | undefined;
}
export interface EstatisticasGeracaoArmadura {
    /** Chamadas efetivas a `gerarArmaduraEstrutural`. */
    geracoes: number;
    /** Chamadas resolvidas pelo cache sem regenerar. */
    reusos: number;
}
/** Zera os contadores de geração/reuso (usado pelos testes de fluidez). */
export declare function zerarEstatisticasGeracaoArmadura(): void;
/** Contadores acumulados desde o último `zerarEstatisticasGeracaoArmadura`. */
export declare function estatisticasGeracaoArmadura(): EstatisticasGeracaoArmadura;
/** Regras efetivas (próprias da instância ou do tipo) sem normalizar — para chamadas e conferência de UI. */
export declare function regrasEfetivasDoElemento(project: Project, element: Element): ArmaduraDef[];
/**
 * Gera (ou reaproveita do cache único) a armadura de um elemento estrutural. Nunca lança; devolve as regras efetivas e o
 * tipo resolvido junto das barras para o desenho poder montar chamadas e conferir cobrimento.
 */
export declare function armaduraDoElementoCache(project: Project, element: Element): ArmaduraGeradaElemento;
/** Apenas as barras geradas (API curta para a projeção de planta). */
export declare function barrasDoElementoCache(project: Project, element: Element): readonly ArmaduraBarra[];
/** Helper de teste: identifica os ids de elementos com armadura efetiva no nível. */
export declare function idsComArmaduraNoNivel(project: Project, levelId: Id): Id[];
