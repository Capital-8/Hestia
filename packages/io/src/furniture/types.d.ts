export type Mat4 = number[];
export type ImportCategory = 'wood' | 'metal' | 'glass' | 'ceramic' | 'concrete' | 'plaster' | 'paint' | 'brick' | 'stone' | 'roof_tile' | 'fabric' | 'leather' | 'grass' | 'soil' | 'asphalt' | 'plastic' | 'other';
export interface ImportedMeshGroup {
    /** Primeiro indice (multiplo de 3) e quantidade de indices deste grupo. */
    start: number;
    count: number;
    /** Indice em `ImportedModel.materials`. */
    materialIndex: number;
    /**
     * Os dois lados das faces do grupo devem aparecer (sem descarte de faces traseiras). Vem do arquivo quando ele diz
     * (skp: frente e verso do mesmo material; glTF: `doubleSided`) ou da analise da malha (obj, dae, fbx: so as malhas
     * fechadas e voltadas para fora ficam de um lado). Ausente = um lado.
     */
    doubleSided?: boolean;
}
export interface ImportedMeshDef {
    id: string;
    name: string;
    /** XYZ em metros, espaco local da definicao, Z para cima. */
    positions: Float32Array;
    /** Normais unitarias por vertice (recalculadas quando o arquivo nao traz). */
    normals: Float32Array;
    /**
     * UV por vertice, em REPETICOES da textura do material (1.0 = uma imagem inteira). Vazio se nao houver.
     * Convencao unica do asset (a mesma do contrato do render): origem no canto superior esquerdo da imagem, V para
     * baixo. Cada leitor normaliza o V do seu formato (gltf/skp ja vem assim; obj/dae invertem). Ver
     * `docs/render/UV-CONVENCAO.md`.
     */
    uvs: Float32Array;
    indices: Uint32Array;
    groups: ImportedMeshGroup[];
}
export interface ImportedInstance {
    defId: string;
    name?: string;
    transform: Mat4;
}
export interface ImportedMaterial {
    name: string;
    /** RGB 0..1 (cor media da textura difusa quando ha imagem). */
    color: [number, number, number];
    /** 1 = opaco. alpha 0 vindo do .skp com textura NAO e transparencia real: use 1. */
    opacity: number;
    textureIndex?: number;
    /** Tamanho fisico de uma repeticao da textura, em metros (skp: polegadas x 0,0254; glb/obj: nominal). */
    sizeM?: [number, number];
    /** Categoria sugerida pelo nome/dados; o usuario pode mudar. */
    category?: ImportCategory;
    metallic?: number;
    roughness?: number;
    transmission?: number;
    /**
     * Mapas adicionais do arquivo (indices em `ImportedModel.textures`). Num ORM combinado (glTF) o MESMO indice vai em
     * `roughness` (canal G) e `metal` (canal B); `ao` e o mapa de oclusao (canal R quando e o mesmo ORM).
     */
    maps?: Partial<Record<'roughness' | 'metal' | 'ao', number>>;
    /** Emissivo do arquivo, ja no formato do contrato: cor sRGB `#rrggbb` e intensidade (0 desliga). */
    emissive?: {
        color: string;
        intensity: number;
    };
}
export interface ImportedTexture {
    /** So o nome do arquivo, nunca caminho do computador do usuario. */
    fileName: string;
    mime: 'image/png' | 'image/jpeg';
    bytes: Uint8Array;
    width?: number;
    height?: number;
}
export interface ImportStats {
    vertices: number;
    triangles: number;
    definitions: number;
    instances: number;
    textures: number;
    sourceBytes: number;
    ms: number;
}
export interface ImportedModel {
    name: string;
    /** Somente o nome do arquivo de origem. */
    sourceFileName: string;
    sourceFormat: 'skp' | 'gltf' | 'glb' | 'obj' | 'dae' | 'fbx' | 'zip';
    defs: ImportedMeshDef[];
    instances: ImportedInstance[];
    materials: ImportedMaterial[];
    textures: ImportedTexture[];
    /** Avisos para mostrar ao usuario (ex.: formato de textura ignorado, escala presumida). */
    warnings: string[];
    stats: ImportStats;
}
/** Limites do importador (aceitos pelo renderizador; ver docs do contrato 1.4). */
export declare const IMPORT_LIMITS: {
    readonly warnVerticesPerBlock: 300000;
    readonly refuseVerticesPerBlock: 600000;
    /** Aviso (não bloqueia) acima deste tamanho de arquivo: pode demorar e usar muita memória. */
    readonly warnFileBytes: number;
    readonly refuseFileBytes: number;
};
export interface ImportOptions {
    /** Progresso 0..1 e texto curto. */
    onProgress?: (fraction: number, label: string) => void;
    signal?: AbortSignal;
    /** Escala extra do usuario (padrao 1). */
    scale?: number;
}
export type ImportFn = (file: {
    name: string;
    bytes: Uint8Array;
}, opts?: ImportOptions) => Promise<ImportedModel>;
