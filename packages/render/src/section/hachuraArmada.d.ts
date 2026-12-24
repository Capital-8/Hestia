import type { SectionOrigin } from '@hestia/engine';
import type { HatchKind, Id, Project, TamanhoPeca } from '@hestia/model';
import type { PlanPaint } from '../plan/style.ts';
import type { HachuraPapel } from '../plan/types.ts';
/** Hachura do concreto na região com armadura: mais clara (mistura com o papel), mais fina e mais leve. */
export declare const HACHURA_ARMADA_CLAREAR = 0.45;
export declare const HACHURA_ARMADA_ALPHA = 0.6;
export declare const HACHURA_ARMADA_LINHA_FATOR = 0.65;
export declare const HACHURA_ARMADA_PITCH_FATOR = 1.15;
export interface HatchCorte {
    kind: HatchKind;
    color: string;
    alpha?: number;
    zoomMin?: number;
    papel?: HachuraPapel;
    /** Peça real do padrão de superfície, em metros (padrão de modelo). */
    tamanho?: TamanhoPeca;
    /** Giro do padrão em graus (textura da camada). */
    angulo?: number;
}
/** Hachura do corte/elevação: `reforco` (elemento com armadura) clareia, afina e reduz a opacidade do concreto. */
export declare function hatchDeCorte(kind: HatchKind | undefined, color: string, paper: string, hatchZoomMin: number, wire: boolean, pt?: PlanPaint, reforco?: boolean, tamanho?: TamanhoPeca, angulo?: number): HatchCorte | undefined;
/** Detector com cache por elemento: se o elemento estrutural tem armadura (e se a origem do corte pertence a um). */
export declare function detectorDeArmadura(project: Project): {
    temElemento: (id: Id) => boolean;
    temOrigem: (o: SectionOrigin) => boolean;
};
