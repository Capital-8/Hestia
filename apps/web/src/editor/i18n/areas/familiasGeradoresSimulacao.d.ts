/**
 * Textos da simulação de travesseiro e colcha do gerador de estofado (0.3.0). Paridade nos sete idiomas pelo tipo do
 * dicionário de `familiasGeradores.ts`.
 */
export declare const PT_SIMULACAO_GERADORES: {
    fam_est_preset_travesseiro_macio: string;
    fam_est_preset_travesseiro_firme: string;
    fam_est_preset_colcha_lisa: string;
    fam_est_preset_colcha_dobrada: string;
    fam_est_simulacao: string;
    fam_est_simulacao_dica: string;
    fam_est_semente: string;
    fam_est_limite_triangulos: string;
    fam_est_queda: string;
    fam_est_dobra_cabeca: string;
    fam_est_altura_colchao: string;
    fam_est_vincos: string;
    fam_est_um_vinco: string;
    fam_est_dois_vincos: string;
};
type DSimulacao = Record<keyof typeof PT_SIMULACAO_GERADORES, string>;
export declare const EN_SIMULACAO_GERADORES: DSimulacao;
export declare const ES_SIMULACAO_GERADORES: DSimulacao;
export declare const DE_SIMULACAO_GERADORES: DSimulacao;
export declare const FR_SIMULACAO_GERADORES: DSimulacao;
export declare const IT_SIMULACAO_GERADORES: DSimulacao;
export declare const PL_SIMULACAO_GERADORES: DSimulacao;
export {};
