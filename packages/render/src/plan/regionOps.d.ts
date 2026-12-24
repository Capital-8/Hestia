import { type DetailRegion, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import type { Espessura, FillOp, LabelOp, StrokeOp } from './types.ts';
export interface RegionOpsInput {
    p: Project;
    region: DetailRegion;
    /** Denominador da escala da vista (100 = 1:100). */
    scale: number;
    /** Espessura de projeção da categoria na vista: dá a relação px/mm do zoom corrente. */
    projecao: Espessura;
    ink: string;
    select: string;
    selected: boolean;
    /** Cor do papel (fundo "Máscara"). */
    paper: string;
    lang?: Lang;
}
export interface RegionOps {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/**
 * Desenho da região preenchida pelo seu tipo: fundo (cor, papel ou transparente), hachura em mm de papel com ângulo,
 * contorno pelo estilo de linha e rótulo (nome e/ou área) no centro livre. `atras` (posição "atrás do modelo") vai para
 * a lista que `build.ts` desenha antes do modelo. A Máscara (fundo `'paper'`) sem furos vira o polígono de máscara da
 * camada de rótulos, que cobre também os traços do modelo; com furos ou atrás do modelo vira preenchimento comum.
 */
export declare function filledRegionOps(i: RegionOpsInput): {
    frente: RegionOps;
    atras: RegionOps;
};
