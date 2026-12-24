/**
 * Leitor de Wavefront OBJ com MTL (parser proprio).
 *
 * - Unidade presumida em metros (OBJ nao declara unidade): sempre gera aviso.
 * - `up` (padrao 'y'): o arquivo e Y para cima e e convertido para Z para cima. Use `up: 'z'` para arquivos ja em Z.
 * - Um objeto (`o`) vira uma definicao; sem `o`, o arquivo inteiro vira uma definicao. Grupos (`usemtl`) viram grupos.
 * - MTL: Kd (cor), d ou Tr (opacidade), Ns (rugosidade aproximada), map_Kd (textura PNG/JPEG vizinha).
 * - UV: `vt` (V para cima, base-esquerda) convertido para a convencao do asset/contrato (origem no canto superior
 *   esquerdo, V para baixo): `v' = 1 - v`. `1.0` = uma imagem inteira. Ver `docs/render/UV-CONVENCAO.md`.
 */
import { type ReaderContext } from './fmtCommon.ts';
import type { ImportedModel, ImportFn, ImportOptions } from './types.ts';
export interface ObjOptions {
    /** Eixo para cima do arquivo: 'y' (padrao, converte) ou 'z' (nao converte). */
    up?: 'y' | 'z';
}
/** Le OBJ (e MTL vizinho) com contexto de arquivos. */
export declare function readObj(file: {
    name: string;
    bytes: Uint8Array;
}, opts: ImportOptions | undefined, ctx: ReaderContext, obj?: ObjOptions): Promise<ImportedModel>;
/** `ImportFn` do OBJ (Y para cima, convertido), sem arquivos vizinhos. */
export declare const importObj: ImportFn;
/** Variante com opcoes (ex.: `up: 'z'`) e contexto de arquivos vizinhos (ZIP). */
export declare function importObjWith(obj: ObjOptions, ctx: ReaderContext): ImportFn;
