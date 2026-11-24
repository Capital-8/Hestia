/**
 * Escrita e reset das seções de projeto do painel Render (F2.7; `UI §7.6`–`§7.9`).
 *
 * Os construtores de patch são puros e existem para o teste provar a forma exata enviada a
 * `onProject` (`{ shadows: { quality } }`, `{ ground: { mode } }`, `{ atmosphere: { exposure } }`).
 * Nada aqui fala com sessão, backend ou `sessionStorage`: a seção só entrega o patch ao painel.
 */

import {
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_EXPOSURE,
  DEFAULT_RENDER_GRADE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_LENS,
  DEFAULT_RENDER_SHADOWS,
  DEFAULT_RENDER_SUN,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderExposureSettings,
  type RenderGradeSettings,
  type RenderGroundSettings,
  type RenderLensSettings,
  type RenderShadowsSettings,
  type RenderSunSettings,
} from '@hestia/model';
import { countChanged } from './reset.ts';

/** Seções que passaram a gravar em `Project.render` na F2.7/W10a. */
export type RenderProjectSectionId = 'shadows' | 'ground' | 'camera' | 'sun';

export function shadowsPatch(patch: Partial<RenderShadowsSettings>): RenderDeepPartial<ProjectRender> {
  return { shadows: patch };
}

export function groundPatch(patch: Partial<RenderGroundSettings>): RenderDeepPartial<ProjectRender> {
  return { ground: patch };
}

/** Campos de Sol e localização editáveis no painel (W10a; `UI §7.4`). */
export interface SunPatch {
  timeOfDay?: number;
  date?: string;
  timeZone?: number;
  latitude?: number;
  longitude?: number;
  trueNorthOffset?: number;
  sun?: Partial<RenderSunSettings>;
}

export function sunPatch(patch: SunPatch): RenderDeepPartial<ProjectRender> {
  return { atmosphere: patch };
}

export function atmospherePatch(patch: {
  exposure?: Partial<RenderExposureSettings>;
  grade?: Partial<RenderGradeSettings>;
}): RenderDeepPartial<ProjectRender> {
  return { atmosphere: patch };
}

/** Patch da lente (`Project.render.lens`): mesmo construtor puro de `atmospherePatch`. */
export function lensPatch(patch: Partial<RenderLensSettings>): RenderDeepPartial<ProjectRender> {
  return { lens: patch };
}

/** Campos editáveis de cada seção, para a confirmação do reset (`UI §7.12`). */
const SHADOWS_RESET_KEYS = ['enabled', 'quality', 'sharpness', 'cloudShadow'] as const;
const GROUND_RESET_KEYS = ['mode', 'color', 'roughness'] as const;
const EXPOSURE_RESET_KEYS = ['auto', 'ev'] as const;
const GRADE_RESET_KEYS = ['saturation', 'vignette', 'bloom', 'colorTemperature', 'colorTemperatureStrength'] as const;
const LENS_RESET_KEYS = ['dofEnabled', 'focusDistance', 'aperture', 'motionBlur'] as const;
const SUN_RESET_KEYS = ['timeOfDay', 'date', 'timeZone', 'latitude', 'longitude', 'trueNorthOffset'] as const;
const SUN_INTENSITY_RESET_KEYS = ['intensity'] as const;

interface RenderSectionSlice {
  shadows: RenderShadowsSettings;
  ground: RenderGroundSettings;
  lens?: RenderLensSettings;
  atmosphere: Pick<
    ProjectRender['atmosphere'],
    'exposure' | 'grade' | 'timeOfDay' | 'date' | 'timeZone' | 'latitude' | 'longitude' | 'trueNorthOffset' | 'sun'
  >;
}

/** Quantos campos da seção divergem do padrão (reset de seção de `UI §7.12`). */
export function changedInProjectSection(render: RenderSectionSlice, section: RenderProjectSectionId): number {
  if (section === 'shadows') return countChanged(render.shadows, DEFAULT_RENDER_SHADOWS, SHADOWS_RESET_KEYS);
  if (section === 'ground') return countChanged(render.ground, DEFAULT_RENDER_GROUND, GROUND_RESET_KEYS);
  if (section === 'sun') {
    return (
      countChanged(render.atmosphere, DEFAULT_RENDER_ATMOSPHERE, SUN_RESET_KEYS) +
      countChanged(render.atmosphere.sun, DEFAULT_RENDER_SUN, SUN_INTENSITY_RESET_KEYS)
    );
  }
  return (
    countChanged(render.atmosphere.exposure, DEFAULT_RENDER_EXPOSURE, EXPOSURE_RESET_KEYS) +
    countChanged(render.atmosphere.grade, DEFAULT_RENDER_GRADE, GRADE_RESET_KEYS) +
    countChanged(render.lens ?? DEFAULT_RENDER_LENS, DEFAULT_RENDER_LENS, LENS_RESET_KEYS)
  );
}

/**
 * Patch do reset de seção. Em Câmera/exposição só os campos editáveis voltam ao padrão: exposição,
 * grade e lente (DOF/motion blur). Os recursos ainda desabilitados de F7 (FOV, flare, aberração)
 * não são tocados. Em Sol e localização valem os padrões do schema (hora 14, local 0/0, norte 0 e
 * intensidade 1).
 */
export function sectionResetPatch(section: RenderProjectSectionId): RenderDeepPartial<ProjectRender> {
  if (section === 'shadows') return shadowsPatch({ ...DEFAULT_RENDER_SHADOWS });
  if (section === 'ground') return groundPatch({ ...DEFAULT_RENDER_GROUND });
  if (section === 'sun') {
    return sunPatch({
      timeOfDay: DEFAULT_RENDER_ATMOSPHERE.timeOfDay,
      date: DEFAULT_RENDER_ATMOSPHERE.date,
      timeZone: DEFAULT_RENDER_ATMOSPHERE.timeZone,
      latitude: DEFAULT_RENDER_ATMOSPHERE.latitude,
      longitude: DEFAULT_RENDER_ATMOSPHERE.longitude,
      trueNorthOffset: DEFAULT_RENDER_ATMOSPHERE.trueNorthOffset,
      sun: { intensity: DEFAULT_RENDER_SUN.intensity },
    });
  }
  return {
    ...atmospherePatch({
      exposure: { auto: DEFAULT_RENDER_EXPOSURE.auto, ev: DEFAULT_RENDER_EXPOSURE.ev },
      grade: {
        saturation: DEFAULT_RENDER_GRADE.saturation,
        vignette: DEFAULT_RENDER_GRADE.vignette,
        bloom: DEFAULT_RENDER_GRADE.bloom,
        colorTemperature: DEFAULT_RENDER_GRADE.colorTemperature,
        colorTemperatureStrength: DEFAULT_RENDER_GRADE.colorTemperatureStrength,
      },
    }),
    lens: { ...DEFAULT_RENDER_LENS },
  };
}
