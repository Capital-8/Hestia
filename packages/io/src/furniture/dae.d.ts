/**
 * Leitor de COLLADA (.dae) com parser XML minimo proprio (sem DOM).
 *
 * - `<unit meter>` define a escala (aplicada em posicoes e translacoes); `<up_axis>` (Y_UP, Z_UP, X_UP) e convertido para Z.
 * - Geometrias (`<mesh>` com triangles, polylist e polygons) viram uma definicao cada. Cada `instance_geometry` (ou o
 *   geometry base de um `instance_controller` com `skin`) numa cena vira uma instancia com a matriz mundial.
 * - Transformacoes em ordem: matrix (por linhas no arquivo), translate, rotate, scale. `instance_node` e seguido.
 * - Material: cor difusa (color) ou textura difusa (sampler -> surface -> image) PNG/JPEG vizinha.
 * - UV: `TEXCOORD` (V para cima, base-esquerda) convertido para a convencao do asset/contrato (origem no canto
 *   superior esquerdo, V para baixo): `v' = 1 - v`. Ver `docs/render/UV-CONVENCAO.md`.
 * - Os bindings de material (instance_material) vem da primeira instancia que usa a geometria (limitacao: instancias
 *   com materiais diferentes para a mesma geometria usam o da primeira; aviso emitido).
 * - Morph e skin: a geometria base e usada (pose de repouso), com aviso.
 */
import { type ReaderContext } from './fmtCommon.ts';
import type { ImportedModel, ImportFn, ImportOptions } from './types.ts';
export interface XNode {
    name: string;
    attrs: Record<string, string>;
    children: XNode[];
    text: string;
}
/** Analisa XML o suficiente para COLLADA: elementos, atributos, texto. Lanca ImportError se malformado ou truncado. */
export declare function parseXml(src: string): XNode;
/** Le um COLLADA com contexto de arquivos vizinhos (texturas). */
export declare function readDae(file: {
    name: string;
    bytes: Uint8Array;
}, opts: ImportOptions | undefined, ctx: ReaderContext): Promise<ImportedModel>;
/** `ImportFn` do COLLADA sem arquivos vizinhos. */
export declare const importDae: ImportFn;
