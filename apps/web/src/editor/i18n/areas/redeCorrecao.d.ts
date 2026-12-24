export declare const PT_CORRECAO: {
    readonly rede_corrigir: "Corrigir";
    readonly rede_corrigir_aria: "Corrigir: {msg}";
    readonly rede_tracar: "Traçar eletroduto daqui";
    readonly rede_corrigir_tudo: "Corrigir tudo que for seguro";
    readonly rede_corrigido: "Corrigido: {desc}";
    readonly rede_corrigir_recusa: "Não corrigido: {motivo}";
    readonly rede_corrigir_resumo: "{n} corrigido(s), {m} sem correção automática";
    readonly rede_corrigir_parou: "Parou: a próxima correção aumentaria o número de avisos.";
    readonly rede_corrigir_nada: "Nada a corrigir automaticamente.";
};
type D = Record<keyof typeof PT_CORRECAO, string>;
export declare const EN_CORRECAO: D;
export declare const ES_CORRECAO: D;
export declare const DE_CORRECAO: D;
export declare const FR_CORRECAO: D;
export declare const IT_CORRECAO: D;
export declare const PL_CORRECAO: D;
export {};
