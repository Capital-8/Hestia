/**
 * Shard de dicionário: packages-render (`rn_`). Paridade PT/EN garantida pelo tipo.
 *
 * Espelha `packages/render/src/i18n.ts`: o pacote não importa o i18n do app (boundary), então as mesmas chaves e os
 * mesmos textos vivem nos dois lados. Ao acrescentar uma chave aqui, acrescente também lá (e vice-versa).
 */
export declare const PT_PACKAGES_RENDER: {
    readonly rn_snap_endpoint: "Extremidade";
    readonly rn_snap_face: "Canto da face";
    readonly rn_snap_core: "Face do núcleo";
    readonly rn_snap_midpoint: "Ponto médio";
    readonly rn_snap_intersection: "Interseção";
    readonly rn_snap_perpendicular: "Perpendicular";
    readonly rn_snap_nearest: "Na parede";
    readonly rn_snap_alignment: "Alinhamento";
    readonly rn_snap_ortho: "Ortogonal";
    readonly rn_snap_polar: "Polar";
    readonly rn_snap_center: "Centro";
    readonly rn_snap_tangent: "Tangente ao arco";
    readonly rn_snap_host_wall: "parede";
    readonly rn_snap_host_wall_mark: "parede {mark}";
    readonly rn_stair_up: "SOBE";
    readonly rn_sheet_no_scale: "Sem escala";
    readonly rn_sheet_view_missing: "Vista inexistente";
    readonly rn_sheet_view_removed: "Vista removida";
    readonly rn_sheet_area_table: "Quadro geral de áreas";
    readonly rn_sheet_tb_project: "Projeto: {value}";
    readonly rn_sheet_tb_client: "Cliente: {value}";
    readonly rn_sheet_tb_author: "Autor: {value}";
    readonly rn_sheet_tb_date: "Data: {value}";
    readonly rn_sheet_tb_revision: "Revisão: {value}";
    readonly rn_sheet_tb_scale: "Escala: {value}";
    readonly rn_sheet_tb_rev: "Rev. {tag}";
    readonly rn_col_no: "Nº";
    readonly rn_col_room: "AMBIENTE";
    readonly rn_col_level: "NÍVEL";
    readonly rn_col_area: "ÁREA";
    readonly rn_col_category: "CATEGORIA";
    readonly rn_col_perimeter: "PERÍM.";
    readonly rn_col_volume: "VOLUME";
    readonly rn_col_percent: "%";
    readonly rn_room_default_name: "Ambiente";
    readonly rn_room_default_name_numbered: "Ambiente {number}";
    readonly rn_canvas_aria: "Área de desenho";
    readonly rn_gpu_recreating_webgpu: "Recriando WebGPU (tentativa {n}).";
    readonly rn_gpu_switch_webgl2: "Trocando para WebGL2.";
    readonly rn_gpu_restart_webgl2: "Reiniciando WebGL2.";
    readonly rn_gpu_switch_cpu: "Trocando para CPU.";
    readonly rn_gpu_restarted: "GPU reiniciada ({reason}). {note}";
    readonly rn_gpu_context_restored: "Contexto WebGL2 restaurado.";
    readonly rn_gpu_draw_failed: "Falha ao desenhar em WebGPU. Trocando para WebGL2.";
    readonly rn_gpu_webgpu_unavailable: "WebGPURenderer indisponível: {message}";
    readonly rn_gpu_timestamp_unavailable: "WebGPU: timestamp-query indisponível";
    readonly rn_gpu_ext_unavailable: "WebGL2: EXT_disjoint_timer_query_webgl2 indisponível neste navegador/GPU";
    readonly rn_gpu_queue_not_exposed: "WebGPU: queue.writeBuffer não exposto; uploads não contados";
    readonly rn_gpu_queue_intercept_failed: "WebGPU: não foi possível interceptar queue.writeBuffer";
};
export declare const EN_PACKAGES_RENDER: Record<keyof typeof PT_PACKAGES_RENDER, string>;
export declare const ES_PACKAGES_RENDER: Record<keyof typeof PT_PACKAGES_RENDER, string>;
export declare const DE_PACKAGES_RENDER: Record<keyof typeof PT_PACKAGES_RENDER, string>;
export declare const FR_PACKAGES_RENDER: Record<keyof typeof PT_PACKAGES_RENDER, string>;
export declare const IT_PACKAGES_RENDER: Record<keyof typeof PT_PACKAGES_RENDER, string>;
export declare const PL_PACKAGES_RENDER: Record<keyof typeof PT_PACKAGES_RENDER, string>;
