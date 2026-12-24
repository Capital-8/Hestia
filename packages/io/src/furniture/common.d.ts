import { type ImportCategory, type ImportedModel, type ImportStats } from './types';
export type ModelDraft = Omit<ImportedModel, 'stats'> & {
    stats?: Partial<ImportStats>;
};
/** Remove caminho de computador: so o nome do arquivo. */
export declare function baseName(path: string): string;
/** Soma de vertices e triangulos das definicoes (geometria unica, sem contar instancias). */
export declare function countGeometry(defs: ImportedModel['defs']): {
    vertices: number;
    triangles: number;
};
/**
 * Fecha o modelo: calcula `stats`, valida a consistencia e acrescenta avisos.
 * Recusa (Error) quando passa de `IMPORT_LIMITS.refuseVerticesPerBlock` vertices; avisa acima de `warnVerticesPerBlock`.
 */
export declare function finalizeModel(draft: ModelDraft): ImportedModel;
/**
 * Categoria sugerida a partir do nome do material (PT/EN). `color` e `hasTexture` so desempatam quando o nome nao diz nada:
 * nome vazio/generico e sem textura em cor muito clara ou escura nao muda o padrao ('other').
 */
export declare function guessCategory(materialName: string, _color?: [number, number, number], _hasTexture?: boolean): ImportCategory;
/** Tipo de imagem pelo cabecalho (nao pela extensao). So PNG e JPEG sao aceitos. */
export declare function sniffMime(data: Uint8Array): 'image/png' | 'image/jpeg' | null;
/** Largura e altura em pixels lidas do cabecalho de PNG/JPEG (sem decodificar). */
export declare function imageSize(data: Uint8Array): {
    width: number;
    height: number;
} | null;
