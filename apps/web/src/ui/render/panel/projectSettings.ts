/**
 * Escrita e reset das seções de projeto do painel Render (F2.7; `UI §7.6`–`§7.9`).
 *
 * Os construtores de patch são puros e existem para o teste provar a forma exata enviada a
 * `onProject` (`{ shadows: { quality } }`, `{ ground: { mode } }`, `{ atmosphere: { exposure } }`).
 * Nada aqui fala com sessão, backend ou `sessionStorage`: a seção só entrega o patch ao painel.
 */

import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_CLOUDS,
  DEFAULT_RENDER_EXPOSURE,
  DEFAULT_RENDER_FOG,
  DEFAULT_RENDER_GRADE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_LENS,
  DEFAULT_RENDER_LAMP_LIGHTING,
  DEFAULT_RENDER_LIGHTING,
  DEFAULT_RENDER_PHOTO,
  DEFAULT_RENDER_SHADOWS,
  DEFAULT_RENDER_SUN,
  DEFAULT_RENDER_TEXTURES,
  DEFAULT_RENDER_VOLUMETRIC,
  DEFAULT_RENDER_WIND,
  RENDER_CLOUD_PRESET_VALUES,
  RENDER_SKY_SCENE_PRESET_VALUES,
  type ProjectRender,
  type RenderCloudPreset,
  type RenderCloudSettings,
  type RenderDeepPartial,
  type RenderExposureSettings,
  type RenderFogSettings,
  type RenderGradeSettings,
  type RenderGroundSettings,
  type RenderLensSettings,
  type RenderLightingSettings,
  type RenderPhotoSettings,
  type RenderShadowsSettings,
  type RenderSkyScenePresetId,
  type RenderSkybox,
  type RenderSunSettings,
  type RenderTextureQuality,
  type RenderTexturesSettings,
  type RenderVolumetricSettings,
  type RenderWindSettings,
} from '@hestia/model';
import { countChanged } from './reset.ts';

/** Seções que passaram a gravar em `Project.render` (F2.7/W10a/W20b/W68/G-materiais/G-foto). */
export type RenderProjectSectionId = 'shadows' | 'ground' | 'camera' | 'image' | 'sun' | 'atmosphere' | 'lighting' | 'textures';

export function shadowsPatch(patch: Partial<RenderShadowsSettings>): RenderDeepPartial<ProjectRender> {
  return { shadows: patch };
}

export function groundPatch(patch: Partial<RenderGroundSettings>): RenderDeepPartial<ProjectRender> {
  return { ground: patch };
}

/** Patch do fundo HDRI 360 (`Project.render.atmosphere.sky.skybox`, 0.3.0). */
export function skyboxPatch(patch: Partial<RenderSkybox>): RenderDeepPartial<ProjectRender> {
  return { atmosphere: { sky: { skybox: patch } } };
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
  clouds?: Partial<RenderCloudSettings>;
  wind?: Partial<RenderWindSettings>;
  fog?: Partial<RenderFogSettings>;
  sun?: Partial<RenderSunSettings>;
  volumetric?: Partial<RenderVolumetricSettings>;
}): RenderDeepPartial<ProjectRender> {
  return { atmosphere: patch };
}

/** Patch de uma predefinição de céu (0.2.9): liga o céu em camadas e grava os valores da predefinição. */
export function cloudPresetPatch(preset: RenderCloudPreset): RenderDeepPartial<ProjectRender> {
  const v = RENDER_CLOUD_PRESET_VALUES[preset];
  return atmospherePatch({ clouds: { style: 'layered', preset, density: v.density, variety: v.variety, cirrus: v.cirrus, altocumulus: v.altocumulus } });
}

/** Patch de predefinição completa de cena de céu (sol/hora, cobertura, névoa, raios e noite; editável depois). */
export function skyScenePresetPatch(id: RenderSkyScenePresetId): RenderDeepPartial<ProjectRender> {
  const p = RENDER_SKY_SCENE_PRESET_VALUES[id];
  const atmosphere: RenderDeepPartial<ProjectRender>['atmosphere'] = {
    timeOfDay: p.timeOfDay,
    ...(p.date !== undefined ? { date: p.date } : {}),
    clouds: { ...p.clouds },
    ...(p.fog !== undefined ? { fog: { ...p.fog } } : {}),
    ...(p.sun !== undefined ? { sun: { ...p.sun } } : {}),
    ...(p.exposure !== undefined ? { exposure: { ...p.exposure } } : {}),
    ...(p.grade !== undefined ? { grade: { ...p.grade } } : {}),
  };
  return p.photo !== undefined ? { atmosphere, photo: { ...p.photo } } : { atmosphere };
}

/** Patch da lente (`Project.render.lens`): mesmo construtor puro de `atmospherePatch`. */
export function lensPatch(patch: Partial<RenderLensSettings>): RenderDeepPartial<ProjectRender> {
  return { lens: patch };
}

/** Patch da iluminação geral (`Project.render.lighting`, W68). */
export function lightingPatch(patch: Partial<RenderLightingSettings>): RenderDeepPartial<ProjectRender> {
  return { lighting: patch };
}

/** Patch da resolução máxima de texturas (`Project.render.quality.textures`). */
export function qualityTexturesPatch(textures: RenderTextureQuality): RenderDeepPartial<ProjectRender> {
  return { quality: { textures } };
}

/** Patch dos ajustes globais de textura (`Project.render.textures`). */
export function texturesPatch(patch: Partial<RenderTexturesSettings>): RenderDeepPartial<ProjectRender> {
  return { textures: patch };
}

/** Patch da aparência fotográfica (`Project.render.photo`, G-foto). */
export function photoPatch(patch: Partial<RenderPhotoSettings>): RenderDeepPartial<ProjectRender> {
  return { photo: patch };
}

/** Campos editáveis de cada seção, para a confirmação do reset (`UI §7.12`). */
const SHADOWS_RESET_KEYS = ['enabled', 'quality', 'sharpness', 'cloudShadow'] as const;
const GROUND_RESET_KEYS = ['mode', 'color', 'roughness'] as const;
const EXPOSURE_RESET_KEYS = ['auto', 'mode', 'ev'] as const;
const GRADE_RESET_KEYS = ['saturation', 'vignette', 'bloom', 'colorTemperature', 'colorTemperatureStrength'] as const;
const LENS_RESET_KEYS = ['dofEnabled', 'focusDistance', 'aperture', 'motionBlur'] as const;
const TEXTURES_RESET_KEYS = ['normalStrength', 'antiTiling'] as const;
const PHOTO_RESET_KEYS = [
  'localTonemap',
  'autoWhiteBalance',
  'toneCurve',
  'colorLook',
  'colorLookStrength',
  'filmGrain',
  'lensFlare',
  'chromaticAberration',
] as const;
const SUN_RESET_KEYS = ['timeOfDay', 'date', 'timeZone', 'latitude', 'longitude', 'trueNorthOffset'] as const;
const SUN_INTENSITY_RESET_KEYS = ['intensity'] as const;
/** Céu e atmosfera: só o que o painel edita (a sombra de nuvem fica em Sombras). */
const CLOUD_RESET_KEYS = ['auto', 'density', 'variety', 'cirrus', 'baseHeight', 'thickness', 'offsetX', 'offsetZ'] as const;
const WIND_RESET_KEYS = ['strength', 'direction'] as const;
const FOG_RESET_KEYS = ['density', 'height', 'steps'] as const;
const SKY_SUN_RESET_KEYS = ['moonIntensity', 'moonSize', 'starBrightness'] as const;
const VOLUMETRIC_RESET_KEYS = ['enabled', 'intensity'] as const;
const LIGHTING_RESET_KEYS = ['artificialIntensity', 'artificialEnabled', 'giIntensity', 'skyIntensity', 'sunIntensity'] as const;

interface RenderSectionSlice {
  shadows: RenderShadowsSettings;
  ground: RenderGroundSettings;
  lens?: RenderLensSettings;
  lighting?: RenderLightingSettings;
  quality?: Pick<ProjectRender['quality'], 'textures'>;
  textures?: RenderTexturesSettings;
  photo?: RenderPhotoSettings;
  atmosphere: Pick<
    ProjectRender['atmosphere'],
    | 'exposure'
    | 'grade'
    | 'timeOfDay'
    | 'date'
    | 'timeZone'
    | 'latitude'
    | 'longitude'
    | 'trueNorthOffset'
    | 'sun'
    | 'clouds'
    | 'wind'
    | 'fog'
    | 'volumetric'
  >;
}

/** Quantos campos da seção divergem do padrão (reset de seção de `UI §7.12`). */
export function changedInProjectSection(render: RenderSectionSlice, section: RenderProjectSectionId): number {
  if (section === 'shadows') return countChanged(render.shadows, DEFAULT_RENDER_SHADOWS, SHADOWS_RESET_KEYS);
  if (section === 'ground') return countChanged(render.ground, DEFAULT_RENDER_GROUND, GROUND_RESET_KEYS);
  if (section === 'textures') {
    const qualityChanged =
      (render.quality?.textures ?? DEFAULT_PROJECT_RENDER_QUALITY.textures) !== DEFAULT_PROJECT_RENDER_QUALITY.textures
        ? 1
        : 0;
    return qualityChanged + countChanged(render.textures ?? DEFAULT_RENDER_TEXTURES, DEFAULT_RENDER_TEXTURES, TEXTURES_RESET_KEYS);
  }
  if (section === 'sun') {
    return (
      countChanged(render.atmosphere, DEFAULT_RENDER_ATMOSPHERE, SUN_RESET_KEYS) +
      countChanged(render.atmosphere.sun, DEFAULT_RENDER_SUN, SUN_INTENSITY_RESET_KEYS)
    );
  }
  if (section === 'atmosphere') {
    return (
      countChanged(render.atmosphere.clouds, DEFAULT_RENDER_CLOUDS, CLOUD_RESET_KEYS) +
      countChanged(render.atmosphere.wind, DEFAULT_RENDER_WIND, WIND_RESET_KEYS) +
      countChanged(render.atmosphere.fog, DEFAULT_RENDER_FOG, FOG_RESET_KEYS) +
      countChanged(render.atmosphere.sun, DEFAULT_RENDER_SUN, SKY_SUN_RESET_KEYS) +
      countChanged(render.atmosphere.volumetric ?? DEFAULT_RENDER_VOLUMETRIC, DEFAULT_RENDER_VOLUMETRIC, VOLUMETRIC_RESET_KEYS)
    );
  }
  if (section === 'lighting') {
    const base = countChanged(render.lighting ?? DEFAULT_RENDER_LIGHTING, DEFAULT_RENDER_LIGHTING, LIGHTING_RESET_KEYS);
    const brightnessChanged =
      (render.lighting?.lampBrightness ?? DEFAULT_RENDER_LAMP_LIGHTING.lampBrightness) !== DEFAULT_RENDER_LAMP_LIGHTING.lampBrightness
        ? 1
        : 0;
    const haloChanged =
      (render.lighting?.lampHalo ?? DEFAULT_RENDER_LAMP_LIGHTING.lampHalo) !== DEFAULT_RENDER_LAMP_LIGHTING.lampHalo ? 1 : 0;
    return base + brightnessChanged + haloChanged;
  }
  if (section === 'image') {
    return countChanged(render.photo ?? DEFAULT_RENDER_PHOTO, DEFAULT_RENDER_PHOTO, PHOTO_RESET_KEYS);
  }
  return (
    countChanged(render.atmosphere.exposure, DEFAULT_RENDER_EXPOSURE, EXPOSURE_RESET_KEYS) +
    countChanged(render.atmosphere.grade, DEFAULT_RENDER_GRADE, GRADE_RESET_KEYS) +
    countChanged(render.lens ?? DEFAULT_RENDER_LENS, DEFAULT_RENDER_LENS, LENS_RESET_KEYS)
  );
}

/**
 * Patch do reset de seção. Em Câmera/exposição só os campos editáveis voltam ao padrão: exposição,
 * grade e lente (DOF/motion blur). Os recursos ainda desabilitados de F7 (FOV, flare, aberração) não são
 * tocados. Em Sol e localização valem os padrões do schema (hora 14, local 0/0, norte 0 e intensidade 1);
 * em Céu e atmosfera, os de `DEFAULT_RENDER_CLOUDS`/`WIND`/`FOG` e da lua/estrelas (intensidade do sol fica em Sol).
 */
export function sectionResetPatch(section: RenderProjectSectionId): RenderDeepPartial<ProjectRender> {
  if (section === 'shadows') return shadowsPatch({ ...DEFAULT_RENDER_SHADOWS });
  if (section === 'ground') return groundPatch({ ...DEFAULT_RENDER_GROUND });
  if (section === 'textures') {
    return {
      quality: { textures: DEFAULT_PROJECT_RENDER_QUALITY.textures },
      textures: { ...DEFAULT_RENDER_TEXTURES },
    };
  }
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
  if (section === 'atmosphere') {
    return atmospherePatch({
      clouds: {
        auto: DEFAULT_RENDER_CLOUDS.auto,
        density: DEFAULT_RENDER_CLOUDS.density,
        variety: DEFAULT_RENDER_CLOUDS.variety,
        cirrus: DEFAULT_RENDER_CLOUDS.cirrus,
        baseHeight: DEFAULT_RENDER_CLOUDS.baseHeight,
        thickness: DEFAULT_RENDER_CLOUDS.thickness,
        offsetX: DEFAULT_RENDER_CLOUDS.offsetX,
        offsetZ: DEFAULT_RENDER_CLOUDS.offsetZ,
        // Campos opcionais da 0.2.9: `undefined` remove a chave (volta ao céu de antes).
        style: undefined,
        altocumulus: undefined,
        preset: undefined,
        haze: undefined,
        skyBoost: undefined,
      },
      wind: { strength: DEFAULT_RENDER_WIND.strength, direction: DEFAULT_RENDER_WIND.direction },
      fog: { density: DEFAULT_RENDER_FOG.density, height: DEFAULT_RENDER_FOG.height, steps: DEFAULT_RENDER_FOG.steps },
      sun: {
        moonIntensity: DEFAULT_RENDER_SUN.moonIntensity,
        moonSize: DEFAULT_RENDER_SUN.moonSize,
        starBrightness: DEFAULT_RENDER_SUN.starBrightness,
      },
      volumetric: { enabled: DEFAULT_RENDER_VOLUMETRIC.enabled, intensity: DEFAULT_RENDER_VOLUMETRIC.intensity },
    });
  }
  if (section === 'lighting') {
    return lightingPatch({ ...DEFAULT_RENDER_LIGHTING, ...DEFAULT_RENDER_LAMP_LIGHTING });
  }
  if (section === 'image') {
    return photoPatch({ ...DEFAULT_RENDER_PHOTO });
  }
  return {
    ...atmospherePatch({
      exposure: {
        auto: DEFAULT_RENDER_EXPOSURE.auto,
        mode: DEFAULT_RENDER_EXPOSURE.mode,
        ev: DEFAULT_RENDER_EXPOSURE.ev,
      },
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
