import type { SheetViewport } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type ViewportParts } from './types.ts';
/** Tabela de papel (mm) usada pelos quadros/quantitativos da prancha: mesma caixa, título, cabeçalho, linhas e totais. */
export interface PaperTableColumn {
    label: string;
    /** Peso relativo da largura da coluna. */
    weight: number;
    right?: boolean;
}
export interface PaperTableRow {
    cells: string[];
    /** Linha de total/negrito: recebe uma linha acima (nunca em cima do texto). */
    strong?: boolean;
}
export interface PaperTableContent {
    title: string;
    columns: PaperTableColumn[];
    rows: PaperTableRow[];
    widthMm: number;
    /** Quadro de obra (ferros, resumo): texto maior, linhas entre linhas e colunas e faixa nas linhas de grupo. */
    grade?: boolean;
    /** Notas abaixo do quadro (volume de concreto, área de fôrma), no mesmo estilo das tabelas do detalhamento. */
    notes?: string[];
}
export declare const PAPER_TABLE_ROW_MM = 4.6;
/** Largura aproximada do texto em mm (médias do tipo sans-serif usado no papel), para alinhar à direita. */
export declare function larguraTextoMm(texto: string, sizeMm: number): number;
/** Altura da caixa (mm de papel) que acomoda título, cabeçalho, linhas e moldura. */
export declare function paperTableHeightMm(rows: number, notes?: number): number;
/** Desenha a tabela dentro da caixa da vista, em mm de papel (independe da escala). */
export declare function paperTablePartsOf(vp: Pick<SheetViewport, 'at' | 'size'>, content: PaperTableContent, lang?: Lang): ViewportParts;
