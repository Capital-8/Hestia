import type { SectionResult } from '@hestia/engine';
import type { Id } from '@hestia/model';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
export declare function highlightOps(s: SectionResult, hl: {
    selection: Id[];
    hover: Id | null;
    aviso?: Id[];
}, theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[]): void;
/** Caixa para enquadrar o desenho, com folga lateral e vertical. */
export declare function sectionBox(s: SectionResult): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};
