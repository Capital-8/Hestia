import type { CadLayer, CadPath, CadText, CadUnit } from '@hestia/model';
import type { DxfPoint } from './dxf.ts';
import { type Lang } from './i18n.ts';
/**
 * Importador de DXF (fase 5): lê o arquivo de outro programa e devolve as camadas, os traços e os textos para virarem um
 * `CadDrawing`. A geometria sai em METROS (a unidade do `$INSUNITS` é aplicada) e no sistema do arquivo (x, y; y para
 * cima). A inserção (ponto, rotação, escala) e o nível ficam com quem chama.
 */
/** O que o parser devolve, já em metros e sem transformação de inserção. */
export interface DxfImportResult {
    /** Nome do desenho (normalmente o nome do arquivo, sem extensão). */
    name: string;
    /** Unidade detectada no `$INSUNITS` (ausente no arquivo = metros). */
    unit: CadUnit;
    /** Metros por unidade do arquivo (mm = 0,001; ft = 0,3048). */
    unitScale: number;
    layers: CadLayer[];
    paths: CadPath[];
    texts: CadText[];
    /** Caixa do desenho em metros (unidade já aplicada). */
    extents: {
        min: DxfPoint;
        max: DxfPoint;
    };
    /** O que foi ignorado ou aproximado (HATCH, DIMENSION, OCS fora do plano, bloco sem suporte...). */
    warnings: string[];
}
/** Metros por unidade de desenho (a saída do parser é sempre em metros). */
export declare const METROS_POR_UNIDADE: Record<CadUnit, number>;
/** Par código/valor do arquivo (linhas alternadas). */
export type Par = [number, string];
/** Registro do DXF: tipo (código 0) e os pares seguintes. */
export interface Registro {
    tipo: string;
    pares: Par[];
}
/** Variáveis do HEADER já lidas (unidade e extensão). */
export interface Cabecalho {
    unit: CadUnit;
    unitScale: number;
    extMin?: DxfPoint;
    extMax?: DxfPoint;
}
/**
 * Lê o texto de um DXF (R12 ou R2000) e devolve o desenho em metros. Entidades suportadas na v1: LINE, LWPOLYLINE,
 * POLYLINE/VERTEX/SEQEND, ARC, CIRCLE, TEXT, MTEXT e INSERT (blocos expandidos, com os ATTRIB viram textos). `name` vira o nome do
 * desenho; ausente = "CAD".
 */
export declare function parseDxfText(text: string, name?: string, lang?: Lang): DxfImportResult;
/** Lê os pares código/valor (linhas alternadas), tolerando CRLF, LF e CR e um BOM no começo. */
export declare function lerPares(text: string): Par[];
/** Separa as seções do arquivo (HEADER, TABLES, BLOCKS, ENTITIES...) pelos marcadores 0/SECTION. */
export declare function separarSecoes(pares: Par[]): Map<string, Par[]>;
/** Agrupa os pares em registros pelo código 0. */
export declare function registros(pares: Par[]): Registro[];
/** Primeiro valor do código no registro. */
export declare function campo(registro: Registro, codigo: number): string | undefined;
/** Valor numérico do código no registro (ponto decimal; vírgula não é aceita). */
export declare function numero(registro: Registro, codigo: number): number | undefined;
/** Lê o `$INSUNITS` e o `$EXTMIN`/`$EXTMAX` do HEADER. */
export declare function lerCabecalho(pares: Par[], warnings: string[], lang: Lang): Cabecalho;
