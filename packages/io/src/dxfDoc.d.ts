import type { DxfPoint } from './dxf.ts';
import { type DxfHatchEntity } from './dxfHatch.ts';
/**
 * Escritor DXF R2000 (AC1015) do Hestia.
 *
 * O R12 (AC1009) que o Hestia gravava não guarda a espessura de linha por camada (código 370 da tabela LAYER).
 * O R2000 guarda cor (62), tipo de linha (6) e espessura (370) por camada e abre do AutoCAD 2000 ao 2025.
 * Aqui fica só o documento mínimo e o gravador; quem monta o documento são os exportadores (dxf.ts, dxfSection.ts,
 * apps/web/src/editor/dxfExport.ts).
 */
/** Tipos de linha que o escritor grava na tabela LTYPE e referencia nas camadas. */
export type DxfLineType = 'CONTINUOUS' | 'DASHED';
/**
 * Unidade de comprimento do arquivo. O documento é SEMPRE montado em metros (a unidade interna do Hestia); o escritor
 * converte na saída, escalando coordenadas, alturas e padrões de linha e gravando o `$INSUNITS` correspondente.
 */
export type DxfUnit = 'mm' | 'cm' | 'm' | 'ft' | 'in';
/** Código do `$INSUNITS` e fator de metros para cada unidade de saída (mm = ×1000, ft = ÷0,3048, in = ÷0,0254). */
export declare const DXF_UNITS: Record<DxfUnit, {
    code: number;
    scale: number;
}>;
/** Camada do documento: nome, cor ACI, tipo de linha e espessura em centésimos de mm (370). */
export interface DxfDocLayer {
    name: string;
    /** Cor ACI (1 a 255). 7 é branco/preto, 256 seria ByLayer (não se usa na tabela). */
    color: number;
    linetype: DxfLineType;
    /** Espessura em centésimos de mm, num valor válido do DXF (`DXF_LINE_WEIGHTS`). Ausente = -3 (padrão). */
    lineWeight?: number;
}
/** Polilinha 2D: POLYLINE + VERTEX + SEQEND. `width` é a largura constante em unidades do desenho (metros). */
export interface DxfPolylineEntity {
    kind: 'polyline';
    layer: string;
    points: readonly DxfPoint[];
    /** Fechada (flag 70 = 1). Ausente ou false = aberta. */
    closed?: boolean;
    /** Tracejado no próprio traço (código 6 = DASHED), mesmo que a camada seja contínua. */
    dashed?: boolean;
    /** Cor ACI própria da entidade (código 62); ausente = ByLayer. */
    color?: number;
    /** Espessura de linha própria da entidade, em centésimos de mm (código 370); ausente = a da camada. */
    lineWeight?: number;
    /** Largura constante (códigos 40 e 41), em unidades do desenho. */
    width?: number;
    /** Arco do segmento que sai de cada vértice (código 42 do VERTEX, `bulge` = tan(θ/4); 0 = reta; positivo = anti-horário); mesmo tamanho de `points`. */
    bulges?: readonly number[];
    /** Elevação (m): sai como LWPOLYLINE com a elevação no código 38 (curvas de nível do terreno); sem ela, POLYLINE 2D. Não combina com `width`. */
    elevation?: number;
}
/** Linha (LINE) entre dois pontos. */
export interface DxfLineEntity {
    kind: 'line';
    layer: string;
    a: DxfPoint;
    b: DxfPoint;
    /** Cor ACI própria da entidade (código 62); ausente = ByLayer. */
    color?: number;
}
/** Texto (TEXT) de uma linha, já na altura da vista (metros). */
export interface DxfTextEntity {
    kind: 'text';
    layer: string;
    at: DxfPoint;
    /** Altura em metros de desenho (código 40). */
    height: number;
    /** Texto cru: o escritor escapa o que não for ASCII com `dxfEscapeText`. */
    text: string;
    /** Graus, anti-horário (código 50). */
    rotation: number;
    /** Centrado no ponto (72 = 1, 73 = 2, com o ponto de alinhamento em 11/21). */
    centered?: boolean;
    /** Cor ACI própria da entidade (código 62); ausente = ByLayer. */
    color?: number;
}
export type DxfDocEntity = DxfPolylineEntity | DxfLineEntity | DxfTextEntity | DxfHatchEntity;
/** Documento DXF completo: camadas, entidades, a extensão do desenho e a unidade de saída. */
export interface DxfDoc {
    layers: readonly DxfDocLayer[];
    entities: readonly DxfDocEntity[];
    /** Canto inferior do desenho ($EXTMIN); ausente = calculado das entidades. */
    extMin?: DxfPoint;
    /** Canto superior do desenho ($EXTMAX); ausente = calculado das entidades. */
    extMax?: DxfPoint;
    /** Unidade de saída do arquivo; ausente = metros. As coordenadas do documento estão sempre em metros. */
    units?: DxfUnit;
}
/** Largura de linha padrão do DXF (código 370 = -3, "use a padrão do layer"). */
export declare const DXF2000_LINE_WEIGHT_DEFAULT = -3;
/**
 * Grava o documento como DXF R2000 (AC1015) completo: HEADER, CLASSES vazia, TABLES (VPORT, LTYPE, LAYER, STYLE,
 * VIEW, UCS, APPID, DIMSTYLE, BLOCK_RECORD), BLOCKS (`*Model_Space` e `*Paper_Space`), ENTITIES e OBJECTS
 * (dicionário raiz). Cada tabela e registro leva handle (5), dono (330) e marcadores de subclasse (100); os handles
 * são hexa maiúsculos crescentes e `$HANDSEED` aponta para o primeiro livre. LINHAS TERMINAM EM CRLF e o arquivo
 * fecha em `0\r\nEOF\r\n`.
 */
export declare function writeDxf2000(doc: DxfDoc): string;
/** Tabelas de símbolos na ordem em que `writeDxf2000` as grava (útil a testes e verificadores). */
export declare const DXF2000_TABLE_ORDER: readonly string[];
