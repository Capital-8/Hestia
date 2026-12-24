import { type FurnitureQuality, type Id, type Project } from '@hestia/model';
/** Acima disto (triângulos desenhados dos móveis) a interface avisa que a vista pode ficar pesada. */
export declare const AVISO_TRIANGULOS_MOVEIS = 2000000;
export interface OrcamentoDeMoveis {
    /** Instâncias de móvel contadas. */
    instancias: number;
    /** Assets distintos usados. */
    assets: number;
    /** Definições de malha distintas desenhadas (cada uma é geometria compartilhada). */
    definicoes: number;
    /** Triângulos desenhados na vista (soma de instâncias × peças × triângulos da qualidade escolhida). */
    triangulos: number;
    /** Chamadas de desenho estimadas: uma por (definição, grupo de material, qualidade, espelhada). */
    chamadas: number;
    /** Triângulos que a vista desenharia se tudo fosse completo (para a interface mostrar o ganho). */
    triangulosCompletos: number;
    /** `triangulos` passou do limite de aviso. */
    excede: boolean;
}
export interface OpcoesOrcamento {
    /** Qualidade das instâncias sem `quality` (padrão do projeto). Padrão 'leve'. */
    qualidadePadrao?: FurnitureQuality;
    /** Meta da versão leve por bloco (padrão `META_TRIANGULOS_LEVE`). */
    metaLeve?: number;
    /** Só um nível. */
    nivel?: Id;
    /** Elementos ocultos na vista. */
    ocultos?: ReadonlySet<Id>;
    /** Limite do aviso (padrão `AVISO_TRIANGULOS_MOVEIS`). */
    limite?: number;
}
/**
 * Orçamento da vista 3D para os móveis do projeto, sem montar nenhuma malha (usa só contagens do asset): a interface o
 * chama para mostrar o aviso de peso. A versão leve é estimada pela meta (a simplificação real fica até ~10% acima).
 */
export declare function furnitureViewBudget(p: Project, opt?: OpcoesOrcamento): OrcamentoDeMoveis;
