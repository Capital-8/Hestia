import { type Id, type Project } from '@hestia/model';
/**
 * Dados do datum de nível para o 3D (fase 6): a linha tracejada, a bolha e o plano azul de seleção. Tudo em coordenadas de
 * mundo (m), com `z` na elevação do nível. A caixa é a do PROJETO (união das caixas dos níveis + margem), então as linhas
 * de todos os níveis ficam alinhadas e sempre cobrem a obra.
 */
/** Retângulo em planta (m). */
export interface LevelBox {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}
/** Ponto 3D do datum. */
export interface LevelPoint3 {
    x: number;
    y: number;
    z: number;
}
/** Um nível no 3D: linha, bolha, texto e o plano de seleção. */
export interface LevelDatum {
    levelId: Id;
    name: string;
    /** Elevação absoluta (m). */
    elevation: number;
    /** Texto da cabeça: `Térreo +0,00`. */
    text: string;
    /** Δ para o nível imediatamente abaixo (m); ausente = é o mais baixo. */
    deltaBelow?: number;
    /** Δ para o nível imediatamente acima (m); ausente = é o mais alto. */
    deltaAbove?: number;
    /** Linha de datum, em `z = elevation`. */
    line: {
        a: LevelPoint3;
        b: LevelPoint3;
    };
    /** Centro da bolha, logo depois do fim da linha. */
    headAt: LevelPoint3;
    /** Ponto onde encosta a borda DIREITA do texto (à esquerda da bolha), em `z = elevation`. */
    textAt: LevelPoint3;
    /** Plano do nível (usado só na seleção), em `z = elevation`. */
    plane: LevelBox & {
        z: number;
    };
}
/** Margem curta (m) da caixa da obra: só o plano azul de seleção do nível usa. */
export declare const LEVEL_MARGIN = 1;
/** Afastamento (m) das linhas-guia do datum (esquerda e de fundo), da bolha e do texto em relação à caixa da obra. */
export declare const LEVEL_LINE_OFFSET = 6;
/** Folga entre o fim da linha e o centro da bolha (m); a bolha tem 0,6 m de raio. */
export declare const LEVEL_HEAD_GAP = 0.9;
export declare const LEVEL_HEAD_RADIUS = 0.6;
/** Cota com sinal e duas casas, no separador do projeto (`+0,00`, `-1,20`). */
export declare function levelElevationLabel(elevation: number, decimalSymbol?: ',' | '.'): string;
/** Caixa do projeto: união das caixas dos níveis, com margem; projeto sem paredes = 0..10 m. */
export declare function levelProjectBox(p: Project, margin?: number): LevelBox;
/**
 * Datum de cada nível, do mais baixo ao mais alto. Os Δ abaixo/acima saem da ordem das elevações (empate: id). A linha
 * fica na borda sul da caixa do projeto afastada em `LEVEL_LINE_OFFSET`; a bolha depois do fim e o texto encostado à
 * esquerda dela. O plano de seleção usa a caixa com a margem curta (`LEVEL_MARGIN`).
 */
export declare function levelDataOf(p: Project, offset?: number): LevelDatum[];
