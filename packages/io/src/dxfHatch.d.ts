import { type HatchKind, type TamanhoPeca } from '@hestia/model';
import type { DxfPoint } from './dxf.ts';
/**
 * Hachuras da região preenchida no DXF (entidade HATCH). Os padrões são os de `@hestia/model` (os mesmos da tela e da
 * prancha); aqui só viram os códigos do arquivo e ganham o nome do padrão correspondente no AutoCAD.
 */
export interface DxfPatternLine {
    /** Ângulo da reta, em graus. */
    angle: number;
    /** Deslocamento entre retas sucessivas: vetor no desenho (códigos 45 e 46), já girado. */
    offset: {
        x: number;
        y: number;
    };
    /** Tracejado: comprimento pintado (positivo), ponto (0) e vazio (negativo), em metros; vazio = reta contínua. */
    dashes: number[];
    /** Origem da reta base (metros de desenho). */
    base?: {
        x: number;
        y: number;
    };
}
/**
 * Hachura (HATCH) de contornos fechados, o primeiro é o externo e os demais são furos. `solid` pinta com a cor; senão o
 * padrão vai pelas retas de `lines` (o AutoCAD guarda o padrão no próprio arquivo) girado de `angle` graus.
 */
export interface DxfHatchEntity {
    kind: 'hatch';
    layer: string;
    loops: ReadonlyArray<readonly DxfPoint[]>;
    /** Nome do padrão (`SOLID` ou o do tipo). */
    pattern: string;
    solid?: boolean;
    /** Giro do padrão, em graus (código 52). */
    angle?: number;
    lines?: readonly DxfPatternLine[];
    /** Escala do padrão (código 41): unidades de desenho por unidade do padrão. */
    scale?: number;
    /** Cor própria `#rrggbb` (cor verdadeira, código 420); ausente = ByLayer. */
    rgb?: string;
}
/** Uma HATCH a gravar: nome do padrão, escala e linhas. */
export interface DxfHatchPattern {
    pattern: string;
    scale: number;
    lines: DxfPatternLine[];
}
/** Opções de exportação de um padrão no DXF: passo em metros, giro e tamanho real da peça. */
export interface DxfHatchOptions {
    p?: number;
    angleDeg?: number;
    tamanho?: TamanhoPeca;
}
/**
 * As HATCH do padrão `kind` para o passo base `p` (metros de desenho), giradas de `angleDeg`: uma por camada (concreto
 * armado são duas, o agregado e as diagonais). Vazio para `solid` e `none`. Com `tamanho` real (metros), as retas já
 * saem na peça pedida, em metros de desenho (o passo base é 1 m).
 */
export declare function dxfHatchPatterns(kind: HatchKind, p: number | TamanhoPeca | DxfHatchOptions, angleDeg?: number | TamanhoPeca | DxfHatchOptions, tamanho?: TamanhoPeca): DxfHatchPattern[];
/** Todas as retas do padrão `kind` (as camadas juntas), no passo `p` ou no tamanho real da peça. */
export declare function dxfPatternLines(kind: HatchKind, p: number | TamanhoPeca | DxfHatchOptions, angleDeg?: number | TamanhoPeca | DxfHatchOptions, tamanho?: TamanhoPeca): DxfPatternLine[];
/** Corpo da entidade HATCH (depois do cabeçalho comum e do ponto de elevação): padrão, contornos e linhas do padrão. */
export declare function writeHatch(e: DxfHatchEntity, handle: string, common: (handle: string, type: string) => void, rec: (code: number, value: string | number) => void, len: (v: number) => string, fmt: (v: number) => string): void;
