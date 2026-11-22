/**
 * Escrita e reset das seções de projeto do painel Render (F2.7; `UI §7.6`–`§7.9`).
 *
 * Os construtores de patch são puros e existem para o teste provar a forma exata enviada a
 * `onProject` (`{ shadows: { quality } }`, `{ ground: { mode } }`, `{ atmosphere: { exposure } }`).
 * Nada aqui fala com sessão, backend ou `sessionStorage`: a seção só entrega o patch ao painel.
 */

import {
  DEFAULT_RENDER_EXPOSURE,
  DEFAULT_RENDER_GRADE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_SHADOWS,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderExposureSettings,
  type RenderGradeSettings,
  type RenderGroundSettings,
  type RenderShadowsSettings,
} from '@hestia/model';
import { countChanged } from './reset.ts';

/** Seções que passaram a gravar em `Project.render` na F2.7. */
export type RenderProjectSectionId = 'shadows' | 'ground' | 'camera';

export function shadowsPatch(patch: Partial<RenderShadowsSettings>): RenderDeepPartial<ProjectRender> {
  return { shadows: patch };
}

export function groundPatch(patch: Partial<RenderGroundSettings>): RenderDeepPartial<ProjectRender> {
  return { ground: patch };
}

export function atmospherePatch(patch: {
  exposure?: Partial<RenderExposureSettings>;
  grade?: Partial<RenderGradeSettings>;
}): RenderDeepPartial<ProjectRender> {
  return { atmosphere: patch };
}

/** Campos editáveis de cada seção, para a confirmação do reset (`UI §7.12`). */
const SHADOWS_RESET_KEYS = ['enabled', 'quality', 'sharpness', 'cloudShadow'] as const;
const GROUND_RESET_KEYS = ['mode', 'color', 'roughness'] as const;
const EXPOSURE_RESET_KEYS = ['auto', 'ev'] as const;
const GRADE_RESET_KEYS = ['saturation', 'vignette'] as const;

interface RenderSectionSlice {
  shadows: RenderShadowsSettings;
  ground: RenderGroundSettings;
  atmosphere: Pick<ProjectRender['atmosphere'], 'exposure' | 'grade'>;
}

/** Quantos campos da seção divergem do padrão (reset de seção de `UI §7.12`). */
export function changedInProjectSection(render: RenderSectionSlice, section: RenderProjectSectionId): number {
  if (section === 'shadows') return countChanged(render.shadows, DEFAULT_RENDER_SHADOWS, SHADOWS_RESET_KEYS);
  if (section === 'ground') return countChanged(render.ground, DEFAULT_RENDER_GROUND, GROUND_RESET_KEYS);
  return (
    countChanged(render.atmosphere.exposure, DEFAULT_RENDER_EXPOSURE, EXPOSURE_RESET_KEYS) +
    countChanged(render.atmosphere.grade, DEFAULT_RENDER_GRADE, GRADE_RESET_KEYS)
  );
}

/**
 * Patch do reset de seção. Em Câmera/exposição só os campos editáveis voltam ao padrão; os recursos
 * desabilitados de F7 (bloom, lente, temperatura etc.) não são tocados.
 */
export function sectionResetPatch(section: RenderProjectSectionId): RenderDeepPartial<ProjectRender> {
  if (section === 'shadows') return shadowsPatch({ ...DEFAULT_RENDER_SHADOWS });
  if (section === 'ground') return groundPatch({ ...DEFAULT_RENDER_GROUND });
  return atmospherePatch({
    exposure: { auto: DEFAULT_RENDER_EXPOSURE.auto, ev: DEFAULT_RENDER_EXPOSURE.ev },
    grade: { saturation: DEFAULT_RENDER_GRADE.saturation, vignette: DEFAULT_RENDER_GRADE.vignette },
  });
}
