import type { SectionResult } from '@hestia/engine';
import { type GraphicsCategory, type Id, type Project, type SectionView } from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from '../plan/types.ts';
import { type SectionArmadurasOptions } from './armaduras.ts';
/** Espessura (mm de papel) do contorno do concreto realçado no corte quando as armaduras estão ligadas. */
export declare const LARGURA_CONTORNO_ARMADURA: 0.25;
/**
 * Armaduras 2D (docs/plugins/22-armaduras-cortes.md): mesmas barras paramétricas do 3D/coleta projetadas em (t,z) da
 * vista. `off`/ausente não entra aqui (zero regressão). Em `isolar`, o desenho normal sai inteiro e ficam só as
 * armaduras com um contorno tênue da silhueta; em `sobrepor`, as barras entram por cima do desenho normal.
 * Acrescenta (ou, em `isolar`, substitui) nas listas de preenchimento, traço e rótulo que recebe.
 */
export declare function aplicarArmadurasNaSecao(a: {
    project: Project;
    section: SectionResult;
    view?: SectionView;
    armaduras?: SectionArmadurasOptions;
    hidden?: ReadonlySet<Id>;
    paint: Record<GraphicsCategory, {
        visible: boolean;
    }>;
    hasCategoryHidden: boolean;
    scale: number;
    zoom: number;
    theme: PlanTheme;
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}): void;
