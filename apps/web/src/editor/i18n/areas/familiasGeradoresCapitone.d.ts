/**
 * Textos do capitonê do gerador de estofado inflado (0.3.0). Paridade nos sete idiomas pelo tipo do dicionário de
 * `familiasGeradores.ts`.
 */
export declare const PT_CAPITONE_GERADORES: {
    fam_est_capitone: string;
    fam_est_capitone_dica: string;
    fam_est_capitone_face: string;
    fam_est_capitone_topo: string;
    fam_est_capitone_frente: string;
    fam_est_capitone_padrao: string;
    fam_est_capitone_alinhado: string;
    fam_est_capitone_losango: string;
    fam_est_capitone_linhas: string;
    fam_est_capitone_colunas: string;
    fam_est_capitone_margem: string;
    fam_est_capitone_puxao: string;
    fam_est_capitone_raio: string;
    fam_est_capitone_botoes: string;
    fam_est_capitone_botoes_dica: string;
    fam_est_capitone_botao_material: string;
};
type DCapitone = Record<keyof typeof PT_CAPITONE_GERADORES, string>;
export declare const EN_CAPITONE_GERADORES: DCapitone;
export declare const ES_CAPITONE_GERADORES: DCapitone;
export declare const DE_CAPITONE_GERADORES: DCapitone;
export declare const FR_CAPITONE_GERADORES: DCapitone;
export declare const IT_CAPITONE_GERADORES: DCapitone;
export declare const PL_CAPITONE_GERADORES: DCapitone;
export {};
