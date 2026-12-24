import { type ImportedModel, type ImportOptions } from './types.ts';
export declare const FURNITURE_EXTENSIONS: readonly ["glb", "gltf", "obj", "dae", "fbx", "zip"];
/** Importa um arquivo de mobiliario pelo nome (extensao). Erros saem como `ImportError` em portugues. */
export declare function importFurnitureFile(file: {
    name: string;
    bytes: Uint8Array;
}, opts?: ImportOptions): Promise<ImportedModel>;
