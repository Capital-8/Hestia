/**
 * Shard de dicionário: seção "Instalações e estrutura" do orçamento do projeto (ficha I2). Prefixo `mov_mep_` e
 * `mov_orc_instalacoes`. Espalhado por `moveis.ts` (uma linha por idioma). Paridade PT/EN/ES/DE/FR/IT/PL pelo tipo
 * `Record<keyof typeof PT_MOVEIS_MEP, string>`.
 */
export declare const PT_MOVEIS_MEP: {
    readonly mov_orc_instalacoes: "Instalações e estrutura";
    readonly mov_mep_grp_tubulacao: "Tubulação";
    readonly mov_mep_grp_conexoes: "Conexões de tubo";
    readonly mov_mep_grp_reservatorios: "Reservatórios";
    readonly mov_mep_grp_perfis: "Perfis estruturais";
    readonly mov_mep_grp_eletrodutos: "Eletrodutos";
    readonly mov_mep_col_grupo: "Grupo";
    readonly mov_mep_col_item: "Item";
    readonly mov_mep_col_quantidade: "Quantidade";
    readonly mov_mep_col_medida: "Medida";
    readonly mov_mep_col_unidade: "Unidade";
    readonly mov_mep_sem_identificacao: "Sem DN ou bitola";
    readonly mov_mep_sem_itens: "Nenhuma instalação ou estrutura no projeto.";
    readonly mov_mep_nota: "Tubulação e eletrodutos em metros; perfis pela massa (kg, aço 7850 kg/m³); reservatórios pelo volume útil (L).";
    readonly mov_mep_baixar_csv: "Baixar CSV de instalações";
};
type D = Record<keyof typeof PT_MOVEIS_MEP, string>;
export declare const EN_MOVEIS_MEP: D;
export declare const ES_MOVEIS_MEP: D;
export declare const DE_MOVEIS_MEP: D;
export declare const FR_MOVEIS_MEP: D;
export declare const IT_MOVEIS_MEP: D;
export declare const PL_MOVEIS_MEP: D;
export {};
