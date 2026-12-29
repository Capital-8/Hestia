import type { SectionOrigin } from '@hestia/engine';
import type { HatchKind, Id, Project, TamanhoPeca } from '@hestia/model';
import { elementoEstruturalTemArmadura } from '../armaduras/coleta.ts';
import { mix } from '../plan/color.ts';
import { papelDaHachura } from '../plan/materialPlan.ts';
import type { PlanPaint } from '../plan/style.ts';
import type { HachuraPapel } from '../plan/types.ts';
import { ownerOf } from './pick.ts';

/** Hachura do concreto na região com armadura: mais clara (mistura com o papel), mais fina e mais leve. */
export const HACHURA_ARMADA_CLAREAR = 0.45;
export const HACHURA_ARMADA_ALPHA = 0.6;
export const HACHURA_ARMADA_LINHA_FATOR = 0.65;
export const HACHURA_ARMADA_PITCH_FATOR = 1.15;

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
export function hatchDeCorte(
  kind: HatchKind | undefined,
  color: string,
  paper: string,
  hatchZoomMin: number,
  wire: boolean,
  pt?: PlanPaint,
  reforco = false,
  tamanho?: TamanhoPeca,
  angulo?: number,
): HatchCorte | undefined {
  if (wire || !kind || kind === 'none') return undefined;
  const papel = papelDaHachura(pt);
  const cor = reforco ? mix(color, paper, HACHURA_ARMADA_CLAREAR) : color;
  const pap = papel && reforco
    ? { ...papel, pitchMm: papel.pitchMm * HACHURA_ARMADA_PITCH_FATOR, lineMm: papel.lineMm * HACHURA_ARMADA_LINHA_FATOR, dotMm: papel.dotMm * HACHURA_ARMADA_LINHA_FATOR }
    : papel;
  return {
    kind,
    color: cor,
    ...(reforco ? { alpha: HACHURA_ARMADA_ALPHA } : {}),
    ...(hatchZoomMin > 0 ? { zoomMin: hatchZoomMin } : {}),
    ...(pap ? { papel: pap } : {}),
    ...(tamanho ? { tamanho } : {}),
    ...(angulo !== undefined && angulo !== 0 ? { angulo } : {}),
  };
}

/** Detector com cache por elemento: se o elemento estrutural tem armadura (e se a origem do corte pertence a um). */
export function detectorDeArmadura(project: Project): { temElemento: (id: Id) => boolean; temOrigem: (o: SectionOrigin) => boolean } {
  const cache = new Map<Id, boolean>();
  const temElemento = (id: Id): boolean => {
    const salvo = cache.get(id);
    if (salvo !== undefined) return salvo;
    const el = project.elements[id];
    const tem = el !== undefined && elementoEstruturalTemArmadura(project, el);
    cache.set(id, tem);
    return tem;
  };
  const temOrigem = (o: SectionOrigin): boolean => {
    const dono = ownerOf(o, project);
    return dono !== null && temElemento(dono.id);
  };
  return { temElemento, temOrigem };
}
