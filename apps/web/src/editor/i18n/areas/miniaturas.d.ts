/**
 * Shard de dicionário das miniaturas grandes, das informações por tipo e do cartão de detalhes.
 * Prefixo `thb_`. A paridade PT/EN/ES/DE/FR/IT/PL é garantida pelo tipo `Record<Chaves, string>`.
 */
export declare const PT_MINIATURAS: {
    readonly thb_info_size: "L×A";
    readonly thb_info_material: "Material";
    readonly thb_info_opening: "Abertura";
    readonly thb_info_leaves: "Folhas";
    readonly thb_info_sill: "Peitoril";
    readonly thb_info_glass: "Vidro";
    readonly thb_info_thickness: "Espessura total";
    readonly thb_info_layers: "Camadas";
    readonly thb_info_riser: "Espelho máx.";
    readonly thb_info_tread: "Piso mín.";
    readonly thb_info_width_min: "Largura mín.";
    readonly thb_info_width_std: "Largura";
    readonly thb_info_slope: "Inclinação";
    readonly thb_info_section: "Seção";
    readonly thb_info_height: "Altura";
    readonly thb_info_dn: "DN";
    readonly thb_info_connections: "Ligações";
    readonly thb_info_lpa: "L×P×A";
    readonly thb_card_aria: "Detalhes do tipo";
    readonly thb_card_no_desc: "Sem descrição.";
};
type Chaves = keyof typeof PT_MINIATURAS;
export declare const EN_MINIATURAS: Record<Chaves, string>;
export declare const ES_MINIATURAS: Record<Chaves, string>;
export declare const DE_MINIATURAS: Record<Chaves, string>;
export declare const FR_MINIATURAS: Record<Chaves, string>;
export declare const IT_MINIATURAS: Record<Chaves, string>;
export declare const PL_MINIATURAS: Record<Chaves, string>;
export {};
