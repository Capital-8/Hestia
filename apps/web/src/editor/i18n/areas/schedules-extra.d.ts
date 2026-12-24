/**
 * Shard de dicionário: tabelas de quantitativos — nomes de arquivo do CSV, subtítulo com plural, rótulos de
 * coluna sem unidade fixa e vazio de ambientes. Prefixo `scx_`; `sched_*`/`col_*` existentes ficam no dicionário
 * central. Paridade PT/EN garantida pelo tipo.
 */
export declare const PT_SCHEDULES_EXTRA: {
    readonly scx_csv_default_project: "projeto";
    readonly scx_csv_file_wall: "paredes";
    readonly scx_csv_file_floor: "pisos";
    readonly scx_csv_file_slab: "lajes";
    readonly scx_csv_file_ceiling: "forros";
    readonly scx_csv_file_roof: "telhados";
    readonly scx_csv_file_stair: "escadas";
    readonly scx_csv_file_ramp: "rampas";
    readonly scx_csv_file_room: "ambientes";
    readonly scx_csv_file_opening: "portas-e-janelas";
    readonly scx_csv_file_column: "pilares";
    readonly scx_csv_file_beam: "vigas";
    readonly scx_csv_file_footing: "sapatas";
    readonly scx_sub_wall_one: "{shown} de {total} parede";
    readonly scx_sub_wall_many: "{shown} de {total} paredes";
    readonly scx_sub_floor_one: "{shown} de {total} piso";
    readonly scx_sub_floor_many: "{shown} de {total} pisos";
    readonly scx_sub_slab_one: "{shown} de {total} laje";
    readonly scx_sub_slab_many: "{shown} de {total} lajes";
    readonly scx_sub_ceiling_one: "{shown} de {total} forro";
    readonly scx_sub_ceiling_many: "{shown} de {total} forros";
    readonly scx_sub_roof_one: "{shown} de {total} telhado";
    readonly scx_sub_roof_many: "{shown} de {total} telhados";
    readonly scx_sub_stair_one: "{shown} de {total} escada";
    readonly scx_sub_stair_many: "{shown} de {total} escadas";
    readonly scx_sub_ramp_one: "{shown} de {total} rampa";
    readonly scx_sub_ramp_many: "{shown} de {total} rampas";
    readonly scx_sub_room_one: "{shown} de {total} ambiente";
    readonly scx_sub_room_many: "{shown} de {total} ambientes";
    readonly scx_sub_opening_one: "{shown} de {total} tipo";
    readonly scx_sub_opening_many: "{shown} de {total} tipos";
    readonly scx_sub_column_one: "{shown} de {total} pilar";
    readonly scx_sub_column_many: "{shown} de {total} pilares";
    readonly scx_sub_beam_one: "{shown} de {total} viga";
    readonly scx_sub_beam_many: "{shown} de {total} vigas";
    readonly scx_sub_footing_one: "{shown} de {total} sapata";
    readonly scx_sub_footing_many: "{shown} de {total} sapatas";
    readonly scx_total_opening_one: "abertura";
    readonly scx_total_opening_many: "aberturas";
    readonly scx_col_layers: "Camadas";
    readonly scx_col_rise: "Desnível";
    readonly scx_col_path_length: "Comprimento";
    readonly scx_col_riser_height: "Altura do espelho";
    readonly scx_col_tread: "Piso médio";
    readonly scx_empty_room: "Não há ambientes neste projeto. Use a ferramenta Ambiente{key} para criá-los.";
};
export declare const EN_SCHEDULES_EXTRA: Record<keyof typeof PT_SCHEDULES_EXTRA, string>;
export declare const ES_SCHEDULES_EXTRA: Record<keyof typeof PT_SCHEDULES_EXTRA, string>;
export declare const DE_SCHEDULES_EXTRA: Record<keyof typeof PT_SCHEDULES_EXTRA, string>;
export declare const FR_SCHEDULES_EXTRA: Record<keyof typeof PT_SCHEDULES_EXTRA, string>;
export declare const IT_SCHEDULES_EXTRA: Record<keyof typeof PT_SCHEDULES_EXTRA, string>;
export declare const PL_SCHEDULES_EXTRA: Record<keyof typeof PT_SCHEDULES_EXTRA, string>;
