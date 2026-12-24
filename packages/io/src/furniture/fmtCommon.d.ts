/**
 * Base comum dos leitores de mobiliario (glTF, OBJ, COLLADA, FBX, ZIP): erros em portugues, matrizes 4x4 (colunas),
 * construtor de malha com deduplicacao de vertices, normais recalculadas, heuristica de categoria por nome e montagem do
 * `ImportedModel`. Versao local minima: sera unificada depois com `common.ts` do outro ramo.
 */
import { type ImportCategory, type ImportedInstance, type ImportedMaterial, type ImportedMeshDef, type ImportedModel, type ImportedTexture, type ImportOptions, type Mat4 } from './types.ts';
/** Erro de leitura com mensagem pronta para o usuario (portugues). */
export declare class ImportError extends Error {
    constructor(message: string);
}
/** Mapa de arquivos vizinhos (caminho normalizado com `/` -> bytes). Vazio quando o arquivo esta solto. */
export type FileMap = Map<string, Uint8Array>;
/** Contexto que o ZIP (ou o chamador) passa aos leitores: arquivos vizinhos e pasta do modelo principal. */
export interface ReaderContext {
    files: FileMap;
    /** Pasta (com `/` no fim ou vazia) do arquivo principal dentro do mapa. */
    baseDir: string;
}
export declare const emptyContext: () => ReaderContext;
export declare function checkAbort(opts?: ImportOptions): void;
export declare function progress(opts: ImportOptions | undefined, fraction: number, label: string): void;
/** Nome do arquivo sem pasta (aceita `/` e `\`). */
export declare function baseName(path: string): string;
/** Extensao em minusculas, sem o ponto ('' se nao houver). */
export declare function extensionOf(name: string): string;
/**
 * Normaliza um caminho relativo vindo de arquivo (glTF uri, mtllib, zip). Recusa caminhos absolutos, unidades de disco e
 * `..` (zip-slip). Devolve `null` quando o caminho e inseguro.
 */
export declare function normalizeRelPath(raw: string): string | null;
/** Procura um arquivo vizinho: caminho relativo a pasta do modelo, depois casamento sem caixa, depois pelo nome unico. */
export declare function lookupFile(ctx: ReaderContext, rel: string): Uint8Array | undefined;
/** Nome de arquivo seguro para textura: so o nome, sem caminho, sem caracteres problematicos. */
export declare function safeFileName(raw: string): string;
/** Detecta PNG/JPEG pelo cabecalho (nao confia no mime declarado). */
export declare function sniffImage(bytes: Uint8Array): 'image/png' | 'image/jpeg' | undefined;
/** Nome da imagem pelo tipo real (usado quando o arquivo nao traz nome). */
export declare function extForMime(mime: 'image/png' | 'image/jpeg'): string;
/** Sugere categoria a partir do nome (PT/EN, sem acento, sem caixa). `undefined` quando nao reconhece. */
export declare function guessCategory(name: string): ImportCategory | undefined;
/** Matrizes 4x4 em ordem de colunas (16 numeros), local -> mundo. */
export declare function mat4Identity(): Mat4;
export declare function mat4Mul(a: Mat4, b: Mat4): Mat4;
export declare function mat4Transpose(m: Mat4): Mat4;
/** Matriz 4x4 (colunas) a partir de uma 3x3 em linhas. */
export declare function mat4FromRows3(rows: number[]): Mat4;
/** Matriz de mudanca de eixo que leva o "up" de origem para Z: (x,y,z) -> linhas da 3x3. */
export declare const AXIS_Y_UP_TO_Z: number[];
export declare const AXIS_IDENTITY: number[];
/** COLLADA X_UP: (x,y,z) -> (y,z,x), para que o X antigo vire o Z novo. */
export declare const AXIS_X_UP_TO_Z: number[];
/** Aplica uma 3x3 (linhas) a um vetor. */
export declare function rot3(R: number[], x: number, y: number, z: number): [number, number, number];
/** Conjuga uma matriz de cena (local -> mundo) pela mudanca de eixo: R * M * R^T. */
export declare function changeAxisMat(m: Mat4, R: number[]): Mat4;
/** Multiplica a translacao pelo fator (unidade do arquivo -> metros). A parte linear fica igual. */
export declare function scaleTranslation(m: Mat4, u: number): Mat4;
/** Escala de usuario aplicada ao mundo: S * M (linhas 0..2). */
export declare function scaleWorld(m: Mat4, s: number): Mat4;
/** Matriz a partir de TRS (quaternion [x,y,z,w]) no formato glTF. */
export declare function mat4FromTRS(t: number[], q: number[], s: number[]): Mat4;
/** Matriz de rotacao em torno de um eixo (angulo em graus), colunas. */
export declare function mat4AxisAngle(ax: number, ay: number, az: number, deg: number): Mat4;
/** Normais unitarias por vertice (media das faces ponderada pela area). Vertices sem face ficam em +Z. */
export declare function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array;
/** Construtor de malha: deduplica vertices por chave, guarda triangulos por material e monta a definicao. */
export declare class MeshBuilder {
    private readonly pos;
    private readonly nor;
    private readonly uv;
    private readonly keyMap;
    private readonly tris;
    private missingNormal;
    private hasUv;
    get vertexCount(): number;
    get triangleCount(): number;
    /** Adiciona (ou reaproveita, com `key` nao nula) um vertice. Posicao, normal e UV ja convertidos. */
    vertex(key: string | null, p: ArrayLike<number>, n?: ArrayLike<number>, t?: ArrayLike<number>): number;
    /** Triangulo (indices absolutos de vertice) do material `mat` (indice em `ImportedModel.materials`). */
    triangle(mat: number, a: number, b: number, c: number): void;
    /** Monta a definicao; `undefined` se nao houver triangulos. Normais do arquivo sao normalizadas; faltando, recalcula. */
    build(id: string, name: string): ImportedMeshDef | undefined;
}
/** Material padrao usado quando a primitiva nao tem material. */
export declare function defaultMaterial(name?: string): ImportedMaterial;
export interface ModelParts {
    name: string;
    sourceFileName: string;
    sourceFormat: ImportedModel['sourceFormat'];
    defs: ImportedMeshDef[];
    instances: ImportedInstance[];
    materials: ImportedMaterial[];
    textures: ImportedTexture[];
    warnings: string[];
    startedAt: number;
    sourceBytes: number;
    /** Escala extra do usuario (opts.scale). */
    scale?: number;
}
/** Monta o `ImportedModel`: aplica escala do usuario, confere limites e preenche estatisticas. */
export declare function buildModel(p: ModelParts): ImportedModel;
/** Converte coeficiente de brilho (Phong/OBJ Ns) em rugosidade aproximada. */
export declare function roughnessFromShininess(ns: number): number;
/** Decodifica base64 (funciona em Node e no navegador). */
export declare function base64ToBytes(b64: string): Uint8Array;
/** Texto UTF-8 de bytes (sem BOM). */
export declare function decodeText(bytes: Uint8Array): string;
