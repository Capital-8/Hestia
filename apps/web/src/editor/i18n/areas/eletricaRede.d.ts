export declare const PT_ELREDE: {
    readonly rede_el_sem_quadro: "Circuito {circuito} sem quadro";
    readonly rede_el_ponto_sem_eletroduto: "Circuito {circuito}: ponto sem eletroduto ligado até o quadro";
    readonly rede_el_dispositivo_sem_eletroduto: "Caixa ou dispositivo elétrico sem eletroduto ligado";
    readonly rede_el_quadro_posicoes: "Quadro com {n} circuito(s) para {limite} posição(ões)";
    readonly rede_el_potencia_zero: "Circuito {circuito}: ponto com potência 0";
};
type D = Record<keyof typeof PT_ELREDE, string>;
export declare const EN_ELREDE: D;
export declare const ES_ELREDE: D;
export declare const DE_ELREDE: D;
export declare const FR_ELREDE: D;
export declare const IT_ELREDE: D;
export declare const PL_ELREDE: D;
export {};
