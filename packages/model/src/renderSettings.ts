/* eslint-disable max-lines */
/**
 * `Project.render` — modelo de produto do renderizador (F1.16).
 *
 * Forma: **exatamente** `SCHEMAS §1.2` / `SPEC-PROJETO-RENDER §2`: `version`, `atmosphere`, `quality`
 * (só as chaves de projeto), `shadows`, `ground`, `output` (padrões) e `materialOverrides`. Não existe
 * `still`, `presets`, `skybox` de topo nem `quality.preview` no arquivo. O bloco é **opcional**: ausente =
 * leitura tolerante com semeadura em memória, e a semeadura **não** vira arquivo sozinha.
 *
 * Duas políticas convivem (`D-R-VALIDACAO`):
 * - **arquivo**: tolerante — campo inválido vira o default + aviso `render-*`, sem clamp; desconhecidos são
 *   preservados no objeto (a escrita parte do cru, ver `renderCommands.ts`);
 * - **fio**: estrita — `renderSettingsOf` projeta o `settings` completo e recusa valor fora de faixa.
 *
 * O hash é BLAKE3 do JSON canônico do settings projetado (`CONTRATO-CENA §5.4`), não do `Project.render`.
 */

import { blake3OfText } from './blake3.ts';
import { localizacaoDe, solDoProjeto } from './localizacao.ts';
import type { Id, Project } from './types.ts';
import type { ValidationIssue } from './validate.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Tipos (forma canônica de `SCHEMAS §1`/§1.2)
// ─────────────────────────────────────────────────────────────────────────────

/** Presets de qualidade de captura (`SCHEMAS §3`): `capture` não é alias de `ultra`. */
export type RenderQualityPreset = 'draft' | 'medium' | 'high' | 'ultra' | 'capture';
/**
 * Nível de qualidade de projeto (`SCHEMAS §1.1`): `atmosphere`, `shadows` e `shadows.quality` aceitam
 * só estes quatro valores; `capture` é exclusivo de `quality.capture`.
 */
export type RenderQualityLevel = 'draft' | 'medium' | 'high' | 'ultra';
/** Preset de prévia (sessão): `medium` não é valor de prévia. */
export type RenderPreviewPreset = 'draft' | 'balanced' | 'high';
/** Qualidade de textura (projeto). */
export type RenderTextureQuality = 'auto' | '2k' | '4k' | '8k';
export type RenderSkyMode = 'cubemap' | 'screen' | 'hq';
export type RenderHorizonPlate = 'off' | 'white' | 'desert' | 'forest' | 'mountains' | 'site' | 'town' | 'urban' | 'whiteGround';
export type RenderGroundMode = 'project' | 'plane' | 'none';
export type RenderExposureMode = 'auto' | 'interior' | 'manual';
export type RenderFormat = 'png' | 'exr';
/**
 * Amostras da captura (W35a): `0` = auto (legado) ou inteiro de 1 a 65 536. O enum antigo
 * (`32/64/128/256`) continua válido e é o mesmo campo numérico.
 */
export type RenderSamples = number;
/** Teto literal das amostras (W35a). */
export const RENDER_MAX_STILL_SAMPLES = 65_536;
/** Teto das amostras que o projeto guarda e o painel aceita (0.2.8: acima disso a leitura limita a 1024). */
export const RENDER_MAX_OUTPUT_SAMPLES = 1024;
/**
 * Nível de qualidade da imagem final (0.2.8): `draft`/`good`/`high`/`max` fixam o teto de amostras por
 * pixel; `custom` é qualquer outro valor digitado no campo avançado. Campo aditivo e opcional.
 */
export type RenderOutputLevel = 'draft' | 'good' | 'high' | 'max' | 'custom';
/** Limite de FPS da prévia (sessão); 0 = ilimitado. */
export type RenderMaxFps = 0 | 30 | 60;

export interface RenderSkybox {
  /** Caminho relativo do `.hdr`/`.exr`; `null` = nenhum. */
  file: string | null;
  rotation: number;
  brightness: number;
  sunFromBrightest: boolean;
  /** Usa a imagem também como iluminação da cena (ausente = `true`). */
  useAsLighting?: boolean;
  /**
   * Desenha a imagem como fundo visível (0.3.0, aditivo). Ausente = `true` (projetos antigos mantêm o fundo);
   * `false` = o mapa só ilumina e reflete e o fundo fica liso de cor neutra.
   */
  showBackground?: boolean;
  /** `blake3:…` do arquivo (D-R-HDRI-HASH = A). Aditivo; ausente = não calculado. */
  hash?: string;
}

export interface RenderSunSettings {
  intensity: number;
  moonIntensity: number;
  moonSize: number;
  starBrightness: number;
  /** Escala artística do disco solar visível (1–8×, opcional; ausente = 1× realista). */
  sunSize?: number;
}

export function effectiveSunSize(sun: Pick<RenderSunSettings, 'sunSize'> | undefined): number {
  return sun?.sunSize ?? 1;
}

export interface RenderCloudSettings {
  /**
   * Clima automático (W28-N5). Aditivo: ausente = `false`; ligado, `density`/`variety`/`cirrus`
   * viram a base que hora, data e latitude modulam (o `settingsHash` antigo não muda sem o campo).
   */
  auto?: boolean;
  density: number;
  variety: number;
  cirrus: number;
  contrails: number;
  baseHeight: number;
  thickness: number;
  offsetX: number;
  offsetZ: number;
  /** Céu em camadas (0.2.9). Aditivo: ausente = o céu de sempre (o `settingsHash` antigo não muda). */
  style?: RenderCloudStyle;
  /** Altocúmulos do céu em camadas (0..1). Aditivo. */
  altocumulus?: number;
  /** Predefinição de céu escolhida no painel (informativo). Aditivo. */
  preset?: RenderCloudPreset;
  /** Névoa do céu em camadas (0..1; 0,5 = a de sempre). Aditivo: ausente = dia limpo (0,2) no céu em camadas. */
  haze?: number;
  /** Realce do céu em camadas (0..1): saturação/contraste só do céu. Aditivo: ausente = 0,3 no céu em camadas. */
  skyBoost?: number;
  /** Mistura de regimes e nuvens finas/esfumaçadas (0..1; 0 = céu legado). Aditivo: ausente = automático. */
  wispiness?: number;
}

/** Névoa padrão do céu em camadas (dia limpo; o céu de sempre equivale a 0,5). Espelho do Rust. */
export const LAYERED_HAZE_DEFAULT = 0.2;
/** Realce padrão do céu em camadas. Espelho do Rust. */
export const LAYERED_SKY_BOOST_DEFAULT = 0.3;

export type RenderCloudStyle = 'layered';
export type RenderCloudPreset = 'clear' | 'few' | 'partly' | 'overcast' | 'cirrus';
export const RENDER_CLOUD_PRESETS: readonly RenderCloudPreset[] = ['clear', 'few', 'partly', 'overcast', 'cirrus'];

/**
 * Valores que cada predefinição de céu grava (0.2.9). Todas ligam o céu em camadas (`style: 'layered'`);
 * `density` é a cobertura dos cúmulos, `cirrus` a dos cirros altos e `altocumulus` a das nuvens médias.
 */
export const RENDER_CLOUD_PRESET_VALUES: Readonly<Record<RenderCloudPreset, { density: number; variety: number; cirrus: number; altocumulus: number }>> = {
  clear: { density: 0, variety: 0.5, cirrus: 0, altocumulus: 0 },
  few: { density: 0.25, variety: 0.45, cirrus: 0.15, altocumulus: 0 },
  partly: { density: 0.5, variety: 0.5, cirrus: 0.25, altocumulus: 0.25 },
  overcast: { density: 0.93, variety: 0.3, cirrus: 0.1, altocumulus: 0.5 },
  cirrus: { density: 0.06, variety: 0.5, cirrus: 0.85, altocumulus: 0.1 },
};

/** Predefinições completas de céu e ambiente (Parte A): hora/sol, cobertura, névoa, raios e noite. */
export type RenderSkyScenePresetId =
  | 'morningCumulus'
  | 'middayClear'
  | 'partlyCloudy'
  | 'overcastPreRain'
  | 'cirrusSky'
  | 'afternoonSilver'
  | 'pinkSunset'
  | 'sunRays'
  | 'fullMoonNight';

export const RENDER_SKY_SCENE_PRESETS: readonly RenderSkyScenePresetId[] = [
  'morningCumulus',
  'middayClear',
  'partlyCloudy',
  'overcastPreRain',
  'cirrusSky',
  'afternoonSilver',
  'pinkSunset',
  'sunRays',
  'fullMoonNight',
];

export interface RenderSkyScenePreset {
  timeOfDay: number;
  date?: string;
  clouds: {
    style: 'layered';
    preset?: RenderCloudPreset;
    density: number;
    variety: number;
    cirrus: number;
    altocumulus: number;
    baseHeight: number;
    thickness: number;
    offsetX: number;
    offsetZ: number;
    haze: number;
    skyBoost: number;
  };
  fog?: { density: number };
  sun?: { moonIntensity?: number; starBrightness?: number };
  exposure?: { auto?: boolean; mode?: RenderExposureMode; ev?: number };
  grade?: { nightLook?: boolean };
  photo?: { godRays?: number; lensFlare?: number };
}

/** Valores exatos das 8 folhas de céu diurno/poente + Noite de lua cheia (1 clique, editáveis depois). */
export const RENDER_SKY_SCENE_PRESET_VALUES: Readonly<Record<RenderSkyScenePresetId, RenderSkyScenePreset>> = {
  morningCumulus: {
    timeOfDay: 9.0,
    clouds: { style: 'layered', preset: 'partly', density: 0.45, variety: 0.5, cirrus: 0.1, altocumulus: 0.0, baseHeight: 1200, thickness: 2400, offsetX: 0, offsetZ: 0, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0 },
  },
  middayClear: {
    timeOfDay: 12.5,
    clouds: { style: 'layered', preset: 'few', density: 0.35, variety: 0.5, cirrus: 0.1, altocumulus: 0.0, baseHeight: 1200, thickness: 2400, offsetX: 0, offsetZ: 0, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0 },
  },
  partlyCloudy: {
    timeOfDay: 14.5,
    clouds: { style: 'layered', preset: 'partly', density: 0.5, variety: 0.5, cirrus: 0.15, altocumulus: 0.25, baseHeight: 1200, thickness: 2400, offsetX: 0, offsetZ: 0, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0 },
  },
  overcastPreRain: {
    timeOfDay: 13.0,
    clouds: { style: 'layered', preset: 'overcast', density: 0.9, variety: 0.4, cirrus: 0.0, altocumulus: 0.0, baseHeight: 1200, thickness: 2400, offsetX: 0, offsetZ: 0, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0 },
  },
  cirrusSky: {
    timeOfDay: 11.0,
    clouds: { style: 'layered', preset: 'cirrus', density: 0.0, variety: 0.5, cirrus: 0.7, altocumulus: 0.15, baseHeight: 1200, thickness: 2400, offsetX: 0, offsetZ: 0, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0 },
  },
  afternoonSilver: {
    timeOfDay: 16.75,
    clouds: { style: 'layered', preset: 'partly', density: 0.48, variety: 0.55, cirrus: 0.2, altocumulus: 0.15, baseHeight: 1200, thickness: 2400, offsetX: 0, offsetZ: 0, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0 },
  },
  pinkSunset: {
    timeOfDay: 18.21,
    clouds: { style: 'layered', density: 0.52, variety: 0.5, cirrus: 0.55, altocumulus: 0.0, baseHeight: 1200, thickness: 800, offsetX: 0, offsetZ: 0, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0 },
  },
  sunRays: {
    timeOfDay: 16.75,
    clouds: { style: 'layered', preset: 'partly', density: 0.48, variety: 0.68, cirrus: 0.0, altocumulus: 0.05, baseHeight: 1200, thickness: 2200, offsetX: 1150, offsetZ: 80, haze: 0.2, skyBoost: 0.3 },
    fog: { density: 0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    photo: { godRays: 0.9, lensFlare: 0.45 },
  },
  fullMoonNight: {
    date: '2025-04-12',
    timeOfDay: 21.37,
    clouds: { style: 'layered', preset: 'few', density: 0.15, variety: 0.5, cirrus: 0.1, altocumulus: 0.0, baseHeight: 1200, thickness: 2400, offsetX: 0, offsetZ: 0, haze: 0.15, skyBoost: 0.2 },
    fog: { density: 0 },
    sun: { moonIntensity: 1.0, starBrightness: 1.0 },
    exposure: { auto: true, mode: 'auto', ev: 0 },
    grade: { nightLook: true },
    photo: { godRays: 0 },
  },
};

export interface RenderWindSettings {
  strength: number;
  direction: number;
}

export interface RenderFogSettings {
  density: number;
  height: number;
  /** 0 = auto; 8…96 = passos fixos. */
  steps: number;
}

/** Raios de sol volumétricos (ficha W59); aditivo, ausente = ligado com intensidade 0,5. */
export interface RenderVolumetricSettings {
  enabled: boolean;
  /** 0…1: 0 desliga o passe, 0,5 = densidade padrão da W58 e 1 = 2×. */
  intensity: number;
}

export interface RenderSkySettings {
  mode: RenderSkyMode;
  updateInterval: number;
  horizonPlate: RenderHorizonPlate;
  horizonRotation: number;
  skybox: RenderSkybox;
}

export interface RenderExposureSettings {
  auto: boolean;
  /**
   * Modo da exposição (ficha W52): `interior` mantém a medição automática com +1 EV e teto menor;
   * `manual` desliga o passe. Ausente equivale ao legado (`auto` liga/desliga) e não muda o hash.
   */
  mode?: RenderExposureMode;
  target: number;
  ev: number;
  adaptationSpeed: number;
}

export interface RenderGradeSettings {
  autoContrast: boolean;
  saturation: number;
  colorTemperature: number;
  colorTemperatureStrength: number;
  vignette: number;
  bloom: number;
  lensFlare: number;
  chromaticAberration: number;
  /** Aparência perceptual noturna (padrão ligada quando ausente). */
  nightLook?: boolean;
}

/** `settings.atmosphere` inteiro; o mesmo conteúdo em projeto e fio (`SCHEMAS §1`). */
export interface RenderAtmosphere {
  timeOfDay: number;
  date: string;
  timeZone: number;
  latitude: number;
  longitude: number;
  trueNorthOffset: number;
  sun: RenderSunSettings;
  clouds: RenderCloudSettings;
  wind: RenderWindSettings;
  fog: RenderFogSettings;
  sky: RenderSkySettings;
  exposure: RenderExposureSettings;
  grade: RenderGradeSettings;
  /**
   * Raios de sol volumétricos (W59). Aditivo: ausente = ligado com intensidade 0,5 (comportamento da
   * W58) e o `settingsHash` antigo não muda.
   */
  volumetric?: RenderVolumetricSettings;
}

/**
 * Arestas arredondadas no shader (ficha W69): curva a normal de sombreamento perto de arestas vivas
 * sem mudar a geometria. Aditivo: ausente no arquivo e no fio = desligado, imagem idêntica à atual e
 * `settingsHash` antigo preservado.
 */
export interface RenderEdgesSettings {
  enabled: boolean;
  /** Raio do chanfro simulado, em mm (`0…30`). */
  radiusMm: number;
}

/** Nível máximo do refino em repouso (G-repouso / G-pathtrace). */
export type RenderIdleRefinementLevel = 'preview' | 'high' | 'capture' | 'pathtrace';

/** Refino progressivo em repouso (G-repouso): aditivo, ausente = ligado até `capture`. */
export interface RenderIdleRefinementSettings {
  enabled: boolean;
  maxLevel: RenderIdleRefinementLevel;
}

/**
 * Nitidez adaptativa depois do TAA (ficha W76), no subgrupo "Nitidez" de Render › Qualidade.
 * Aditiva: ausente no arquivo e no fio = **ligada** com força 0,4 (a prévia de hoje sai mais
 * nítida) e o `settingsHash` anterior preservado enquanto o bloco não aparece.
 */
export interface RenderSharpnessSettings {
  enabled: boolean;
  /** Força do afiamento (`0…1`; 0 desliga o passe, 0,4 é o padrão). */
  strength: number;
}

/** `settings.quality` completo (fio). */
export interface RenderQualitySettings {
  preview: RenderPreviewPreset;
  atmosphere: RenderQualityLevel;
  shadows: RenderQualityLevel;
  textures: RenderTextureQuality;
  capture: RenderQualityPreset;
  denoise: boolean;
  temporalAA: boolean;
  maxFps: RenderMaxFps;
  /** Arestas arredondadas (W69); ausente = desligado e hash antigo preservado. */
  edges?: RenderEdgesSettings;
  /** Refino em repouso (G-repouso); ausente = ligado até `capture` e hash antigo preservado. */
  idleRefinement?: RenderIdleRefinementSettings;
  /** Escala interna de renderização em movimento (`50..=100 %`; ausente = `67 %`). Aditivo (`G-upscale`). */
  movingRenderScale?: number;
  /** Nitidez adaptativa (W76); ausente = ligada com 0,4 e hash antigo preservado. */
  sharpness?: RenderSharpnessSettings;
  /** Remoção de ruído com IA (`G-ia-denoise`): sempre ligada na captura final; `false` é ignorado. */
  aiDenoise?: boolean;
  /** Escolha manual do nível da máquina (`auto|basico|medio|alto|referencia`, aditivo FP-30). */
  machineLevel?: 'auto' | 'basico' | 'medio' | 'alto' | 'referencia';
  /** Névoa na prévia: `false` a desliga só na prévia interativa. Ausente = ligada e hash antigo preservado. */
  previewFog?: boolean;
}

/** `Project.render.quality` — o subconjunto persistido (`SCHEMAS §1.2`). */
export interface ProjectRenderQuality {
  atmosphere: RenderQualityLevel;
  shadows: RenderQualityLevel;
  textures: RenderTextureQuality;
  capture: RenderQualityPreset;
  denoise: boolean;
  /** Arestas arredondadas (W69); ausente = desligado. */
  edges?: RenderEdgesSettings;
  /** Refino em repouso (G-repouso); ausente = ligado até `capture`. */
  idleRefinement?: RenderIdleRefinementSettings;
  /** Escala interna de renderização em movimento (`50..=100 %`; ausente = `67 %`). */
  movingRenderScale?: number;
  /** Nitidez adaptativa (W76); ausente = ligada com 0,4. */
  sharpness?: RenderSharpnessSettings;
  /** Remoção de ruído com IA (`G-ia-denoise`): sempre ligada na captura final; `false` é ignorado. */
  aiDenoise?: boolean;
}

export interface RenderShadowsSettings {
  enabled: boolean;
  quality: RenderQualityLevel;
  sharpness: number;
  cloudShadow: boolean;
}

export interface RenderGroundSettings {
  mode: RenderGroundMode;
  /** `#rrggbb` sRGB. */
  color: string;
  roughness: number;
}

/**
 * Lente de pós (`SPEC-POST-AA-LENTE §3/§4`): DOF e motion blur. Aditivo no contrato 1.3 — ausente
 * no arquivo e no fio significa DOF/motion blur desligados e `settingsHash` igual ao de antes.
 */
export interface RenderLensSettings {
  /** `false` = DOF desligado; os demais campos ficam guardados para quando ligar. */
  dofEnabled: boolean;
  /** Metros; `0` = foco automático no centro, senão `0,1…1000`. */
  focusDistance: number;
  /** f-number da lente fina sintética (`1…32`). */
  aperture: number;
  /** Intensidade do motion blur (`0…1`). */
  motionBlur: number;
}

/**
 * Ajustes GERAIS de iluminação da cena (ficha W68). Aditivo no contrato: o bloco ausente vale os
 * padrões abaixo (render idêntico ao anterior) e não entra no `settingsHash`; presente, a projeção
 * leva os cinco campos completos. Não altera o projeto elétrico (tipos/instâncias).
 */
export interface RenderLightingSettings {
  /** Multiplicador global das luminárias (0…4); `1` = fluxo do projeto. */
  artificialIntensity: number;
  /** `false` apaga todas as luminárias (equivale ao multiplicador 0). */
  artificialEnabled: boolean;
  /** Multiplicador da luz rebatida/DDGI (0…2). */
  giIntensity: number;
  /** Multiplicador do céu e do ambiente/IBL (0…2). */
  skyIntensity: number;
  /** Multiplicador do termo do sol (0…2). */
  sunIntensity: number;
  /** Multiplicador do brilho emissivo das lâmpadas visíveis (0…4; ausente = `1`). Aditivo (`G-luminarias`). */
  lampBrightness?: number;
  /** Multiplicador do halo/bloom nas luzes visíveis (0…2; ausente = `1`). Aditivo (`G-luminarias`). */
  lampHalo?: number;
}

/**
 * Ajustes globais de textura (aba Texturas; G-materiais): força do mapa normal e anti-repetição.
 * Aditivo — ausente significa `normalStrength: 1`, `antiTiling: false` e `settingsHash` igual ao anterior.
 */
export interface RenderTexturesSettings {
  /** Multiplicador global da intensidade do mapa normal (`0…2`, padrão `1`). */
  normalStrength: number;
  /** Variação anti-repetição (stochastic tiling) global para superfícies repetidas. */
  antiTiling: boolean;
}

/** Curva de mapeamento tonal (`aces` = atual; `agx` = fílmica AgX). */
export type RenderToneCurve = 'aces' | 'agx';
/** Estilo por LUT 3D embutida (`neutral` = identidade). */
export type RenderColorLook = 'neutral' | 'natural' | 'architectural' | 'warm' | 'cool';

/**
 * Aparência fotográfica (`G-foto`, aba Imagem): tonemap local HDR, AWB, AgX, looks 3D e lente sutil.
 * Aditivo — ausente significa tudo desligado / ACES / Neutro, imagem idêntica à anterior e `settingsHash` preservado.
 */
export interface RenderPhotoSettings {
  localTonemap: number;
  autoWhiteBalance: boolean;
  toneCurve: RenderToneCurve;
  colorLook: RenderColorLook;
  colorLookStrength: number;
  filmGrain: number;
  lensFlare: number;
  chromaticAberration: number;
  /** Raios de luz em tela, 0..1 (opcional: ausente = desligado e o `settingsHash` de projetos antigos não muda). */
  godRays?: number;
  /** Efeitos do sol em `lensFlare` (0..1, opcionais; ausente = padrão `RENDER_SUN_FX_DEFAULTS`, sem mudar o hash de projetos antigos). */
  sunGlow?: number;
  sunStar?: number;
  sunGhosts?: number;
}

/** Mapeamento de textura do override (`CONTRATO-CENA §3.10`). */
export interface RenderTextureMapping {
  scaleMeters: number;
  rotationDeg: number;
  offsetMeters: [number, number];
  repeat: boolean;
}

/** Override persistido (`D-R-OVERRIDE` = A): quatro campos; `params` fica fora da v1. */
export interface RenderMaterialOverride {
  color?: string;
  gloss?: number;
  opacity?: number;
  textureMapping?: RenderTextureMapping;
}

/** Padrões de saída (`SCHEMAS §1.2/§2.3`): o job sempre envia o valor efetivo. */
export interface RenderOutputDefaults {
  width: number;
  height: number;
  formats: RenderFormat[];
  samples: RenderSamples;
  /**
   * Nível da imagem final (0.2.8). Aditivo: ausente = derivado de `samples` na leitura (64 sem nível é `good`). Sempre coerente com `samples` depois de normalizado.
   */
  level?: RenderOutputLevel;
  /** "Até eu parar" (W35a): sem alvo; ausente = `false` e o `settingsHash` antigo não muda. */
  untilStopped?: boolean;
  alpha: boolean;
  /** Pasta de destino; dependente da máquina. Ausente = o host decide. */
  dir?: string;
  /** Nome-base literal, sem extensão e sem separador. */
  basename?: string;
  /** Macro de nome (`<projeto>_<data>…`), expandida no job (D-R-OUTPUT = B). */
  basenamePattern?: string;
}

/** Pose de uma vista salva do render (mesma forma de `SceneCamera`, sem dependência de plugin). */
export interface RenderSavedViewPose {
  projection: 'perspective' | 'orthographic';
  target: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
  up: { x: number; y: number; z: number };
  fovY: number;
  orthoHeight: number;
  near: number;
  far: number;
}

/** Número máximo de cenas/vistas salvas no projeto (`G-video`: expandido de 9 para 24; Ctrl+1…9 continua nos 9 primeiros). */
export const RENDER_MAX_SAVED_VIEWS = 24;

/** Vista salva do render: slots `1..=24` (`Ctrl+1…9` grava nos 9 primeiros). */
export interface RenderSavedView {
  slot: number;
  camera: RenderSavedViewPose;
  /** Nome da cena (opcional; ausente = "Cena N"). */
  name?: string;
  /** Céu da cena: data, hora, local, nuvens… (opcional; ausente = só a câmera, como antes). */
  atmosphere?: RenderAtmosphere;
  /** Quando foi salva (data e hora padrão). */
  savedAt?: string;
  /** Miniatura WebP/JPEG compacta (`data:image/...`, ≤ 96 KiB) capturada da prévia ao salvar (`G-video`). */
  thumb?: string;
  /** Índice explícito de reordenação na faixa inferior (`G-video`); ausente = ordem por slot. */
  order?: number;
}

/** Tipo de transição entre pontos-chave de vídeo (`G-video`). */
export type RenderVideoTransition = 'smooth' | 'cut' | 'hold';
/** Curva de suavização por trecho na linha do tempo de vídeo (`G-profissional`). */
export type RenderVideoEasing = 'ease-in-out' | 'ease-in' | 'ease-out' | 'linear';
/** Formato de saída do vídeo (`mp4` com ffmpeg ou sequência `png`). Aditivo (`G-profissional`). */
export type RenderVideoOutputFormat = 'mp4' | 'png';
/** Modo de qualidade do vídeo (`G-video`): `fast` = prévia (poucas amostras), `final` = captura. */
export type RenderVideoQuality = 'fast' | 'final';
/** Taxa de quadros suportada na UI do vídeo por cenas (`G-video`). */
export type RenderVideoFps = 24 | 30 | 60;

/** Ponto-chave de câmera/hora/foco direto na linha do tempo de vídeo (`G-profissional`). */
export interface RenderVideoKeyframe {
  id: string;
  timeS: number;
  camera: RenderSavedViewPose;
  name?: string;
  sourceSlot?: number;
  easing?: RenderVideoEasing;
  transition?: RenderVideoTransition;
  hour?: number;
  /** Data opcional `AAAA-MM-DD` para interpolação contínua entre dias/meses (aditivo). */
  date?: string;
  focusDistanceM?: number;
  apertureFStop?: number;
  thumb?: string;
}

/** Ponto-chave de cena na linha do tempo do vídeo (`G-video`). */
export interface RenderVideoClip {
  slot: number;
  durationS: number;
  transition: RenderVideoTransition;
  animateHour?: boolean;
}

/** Configuração aditiva de vídeo por cenas/keyframes no projeto (`Project.render.video`, fora do `settingsHash`). */
export interface RenderVideoSettings {
  clips: RenderVideoClip[];
  fps: RenderVideoFps;
  width: number;
  height: number;
  quality: RenderVideoQuality;
  samplesPerFrame?: number;
  name: string;
  /** Keyframes diretos editáveis na timeline profissional (`G-profissional`, aditivo). */
  keyframes?: RenderVideoKeyframe[];
  /** Formato de exportação: `mp4` (padrão quando ausente) ou sequência `png` (`G-profissional`, aditivo). */
  outputFormat?: RenderVideoOutputFormat;
  /** Trilha de hora do dia na linha do tempo (`G-profissional`, aditivo). */
  hourTrackEnabled?: boolean;
  /** Trilha opcional de foco / profundidade de campo (`G-profissional`, aditivo). */
  dofTrackEnabled?: boolean;
  /** Exibir caminho da câmera 3D no palco (`G-profissional`, aditivo). */
  showCameraPath?: boolean;
}

/** Bloco persistido do projeto. */
export interface ProjectRender {
  version: 1;
  atmosphere: RenderAtmosphere;
  quality: ProjectRenderQuality;
  shadows: RenderShadowsSettings;
  ground: RenderGroundSettings;
  output: RenderOutputDefaults;
  materialOverrides: Record<Id, RenderMaterialOverride>;
  /** Lente de pós; ausente = desligada (arquivos antigos continuam válidos). */
  lens?: RenderLensSettings;
  /** Ajustes gerais de iluminação (W68); ausente = padrões e hash anterior. */
  lighting?: RenderLightingSettings;
  /** Ajustes globais de textura; ausente = normal 1 e anti-repetição desligada. */
  textures?: RenderTexturesSettings;
  /** Aparência fotográfica (`G-foto`); ausente = desligado / ACES / Neutro e hash anterior. */
  photo?: RenderPhotoSettings;
  /** Vistas salvas da câmera do render (W28-C3 / G-video); ausente = nenhuma. Fora do contrato do fio. */
  views?: RenderSavedView[];
  /** Montagem de vídeo por cenas (`G-video`); ausente = nenhuma. Fora do contrato do fio. */
  video?: RenderVideoSettings;
}

/** `settings` canônico projetado para o fio/job. */
export interface RenderSettings {
  version: 1;
  atmosphere: RenderAtmosphere;
  quality: RenderQualitySettings;
  shadows: RenderShadowsSettings;
  ground: RenderGroundSettings;
  /** Só entra no fio/hash quando o projeto tem `lens` (aditivo e retrocompatível). */
  lens?: RenderLensSettings;
  /** Só entra no fio/hash quando o projeto tem `lighting` (aditivo e retrocompatível). */
  lighting?: RenderLightingSettings;
  /** Só entra no fio/hash quando o projeto tem `textures` (aditivo e retrocompatível). */
  textures?: RenderTexturesSettings;
  /** Só entra no fio/hash quando o projeto tem `photo` (aditivo e retrocompatível). */
  photo?: RenderPhotoSettings;
}

/** Qualidade que a sessão fornece (nunca vai para o arquivo). */
export interface RenderSessionSettings {
  quality?: {
    preview?: RenderPreviewPreset;
    temporalAA?: boolean;
    maxFps?: RenderMaxFps;
    /** Névoa na prévia (ausente = ligada); a captura segue sempre a cena. */
    previewFog?: boolean;
  };
}

/** Limites de saída anunciados pelo host (`SCHEMAS §2.3`; `SPEC §5.2`/T-R18). Nunca fazem clamp. */
export interface RenderHostLimits {
  /** Lado máximo por eixo (desktop 8192; web 4096). */
  maxSide: number;
  /** Teto em megapixels (desktop 64; web 32). */
  maxMegapixels: number;
  /** Formatos que o host aceita; ausente = todos os da v1 (`png`, `exr`). */
  formats?: readonly RenderFormat[];
}

/** Limites do host desktop (`SCHEMAS §2.3`). */
export const RENDER_DESKTOP_LIMITS: RenderHostLimits = { maxSide: 8192, maxMegapixels: 64 };
/** Limites do host web (`SCHEMAS §2.3`): 4096/lado, 32 MP e só PNG na v1. */
export const RENDER_WEB_LIMITS: RenderHostLimits = { maxSide: 4096, maxMegapixels: 32, formats: ['png'] };

/** Dados que a semeadura não pode tirar do projeto (máquina/dia/fuso/localização do host). */
export interface RenderSeedHost {
  /** `YYYY-MM-DD`; ausente = hoje local. */
  date?: string;
  /** Horas; ausente = fuso do sistema. */
  timeZone?: number;
  /** Graus; ausente = 0 (default do SCHEMAS). */
  latitude?: number;
  longitude?: number;
  /** Pasta de saída; ausente = `output.dir` omitido (web/portável). */
  outputDir?: string;
  /** Limites de saída do host; ausente = desktop (`SCHEMAS §2.3`). */
  limits?: RenderHostLimits;
}

/** Patch profundo dos comandos (arrays substituem, objetos mesclam). */
export type RenderDeepPartial<T> = T extends ReadonlyArray<unknown>
  ? T
  : T extends object
    ? { [K in keyof T]?: RenderDeepPartial<T[K]> }
    : T;

export const RENDER_BLOCK_VERSION = 1 as const;
export const RENDER_SETTINGS_VERSION = 1 as const;
export const SUPPORTED_RENDER_BLOCK_VERSION = 1;

// ─────────────────────────────────────────────────────────────────────────────
// Defaults (`SCHEMAS §1.1`) e semeadura
// ─────────────────────────────────────────────────────────────────────────────

export const DEFAULT_RENDER_SUN: RenderSunSettings = { intensity: 1, moonIntensity: 1, moonSize: 1, starBrightness: 1 };
export const DEFAULT_RENDER_CLOUDS: RenderCloudSettings = { auto: false, density: 0.4, variety: 0.5, cirrus: 0.3, contrails: 0, baseHeight: 1200, thickness: 800, offsetX: 0, offsetZ: 0 };
export const DEFAULT_RENDER_WIND: RenderWindSettings = { strength: 0.3, direction: 0 };
export const DEFAULT_RENDER_FOG: RenderFogSettings = { density: 0, height: 50, steps: 0 };
/**
 * Raios de sol volumétricos (W59). `0,5` = densidade padrão da W58; ausentes do arquivo, o efeito
 * continua ligado com estes valores (o bloco só entra no fio quando o projeto o materializa).
 */
export const DEFAULT_RENDER_VOLUMETRIC: RenderVolumetricSettings = { enabled: true, intensity: 0.5 };
/** Faixa da intensidade (W59; `SCHEMAS §1.1`): 0…1, sem clamp. */
export const RENDER_VOLUMETRIC_LIMITS = { intensityMin: 0, intensityMax: 1 } as const;
export const DEFAULT_RENDER_SKYBOX: RenderSkybox = { file: null, rotation: 0, brightness: 1, sunFromBrightest: true };
export const DEFAULT_RENDER_SKY: RenderSkySettings = { mode: 'cubemap', updateInterval: 0.1, horizonPlate: 'off', horizonRotation: 0, skybox: DEFAULT_RENDER_SKYBOX };
export const DEFAULT_RENDER_EXPOSURE: RenderExposureSettings = { auto: true, mode: 'auto', target: 0.18, ev: 0, adaptationSpeed: 2 };
export const DEFAULT_RENDER_GRADE: RenderGradeSettings = {
  autoContrast: false,
  saturation: 1,
  colorTemperature: 6500,
  colorTemperatureStrength: 0,
  vignette: 0,
  bloom: 0.1,
  lensFlare: 0.1,
  chromaticAberration: 0,
};

/** Atmosfera com os defaults explícitos; os campos de host entram em `seedRender`. */
export const DEFAULT_RENDER_ATMOSPHERE: RenderAtmosphere = {
  timeOfDay: 14,
  date: '2000-01-01',
  timeZone: 0,
  latitude: 0,
  longitude: 0,
  trueNorthOffset: 0,
  sun: DEFAULT_RENDER_SUN,
  clouds: DEFAULT_RENDER_CLOUDS,
  wind: DEFAULT_RENDER_WIND,
  fog: DEFAULT_RENDER_FOG,
  sky: DEFAULT_RENDER_SKY,
  exposure: DEFAULT_RENDER_EXPOSURE,
  grade: DEFAULT_RENDER_GRADE,
};

/** Localização semeada quando o projeto não gravou latitude/longitude (W45). */
export interface RenderLocalizacaoPadrao {
  latitude: number;
  longitude: number;
}

/**
 * Padrão do app em pt: São Paulo (fuso −3). A semeadura usa estas coordenadas quando o fuso é −3 e o
 * projeto não definiu o local — latitude/longitude 0 com fuso −3 põem o pôr do sol três horas cedo.
 */
export const LOCALIZACAO_PADRAO_FUSO_3: RenderLocalizacaoPadrao = { latitude: -23.55, longitude: -46.63 };

/**
 * Localização padrão coerente com o fuso (W45): fuso −3 ⇒ São Paulo; demais fusos ⇒ latitude 0 e o
 * meridiano central da faixa (`15° × fuso`, em que o meio-dia local é o meio-dia solar).
 */
export function localizacaoPadraoDoFuso(timeZone: number): RenderLocalizacaoPadrao {
  if (!Number.isFinite(timeZone)) return { latitude: 0, longitude: 0 };
  if (timeZone === -3) return { ...LOCALIZACAO_PADRAO_FUSO_3 };
  // Fusos +13/+14 têm meridiano central fora de −180…180 (ex.: +14 ⇒ 210° ⇒ −150°, o equivalente);
  // o schema recusa longitude fora da faixa, então o valor volta para a faixa canônica.
  const bruto = 15 * timeZone;
  const longitude = bruto >= -180 && bruto <= 180 ? bruto : (((bruto + 180) % 360) + 360) % 360 - 180;
  return { latitude: 0, longitude };
}

export const DEFAULT_PROJECT_RENDER_QUALITY: ProjectRenderQuality = {
  atmosphere: 'high',
  shadows: 'high',
  textures: 'auto',
  capture: 'capture',
  denoise: false,
};

export const DEFAULT_RENDER_SHADOWS: RenderShadowsSettings = { enabled: true, quality: 'high', sharpness: 0.5, cloudShadow: true };
export const DEFAULT_RENDER_GROUND: RenderGroundSettings = { mode: 'project', color: '#9d9c96', roughness: 0.95 };
/**
 * Faixas da lente (`SPEC-POST-AA-LENTE §3/§4`). `focusDistance = 0` é o foco automático e fica
 * fora da faixa contínua; o campo do painel usa `0,1…1000` m.
 */
export const RENDER_LENS_LIMITS = {
  focusDistanceMin: 0.1,
  focusDistanceMax: 1000,
  apertureMin: 1,
  apertureMax: 32,
  motionBlurMin: 0,
  motionBlurMax: 1,
} as const;
/** Valores usados quando o projeto liga o `lens` pela primeira vez (e pelo reset da Câmera). */
export const DEFAULT_RENDER_LENS: RenderLensSettings = { dofEnabled: false, focusDistance: 10, aperture: 5.6, motionBlur: 0 };
/**
 * Ajustes gerais de iluminação (W68): todos em `1` (e artificiais ligadas) reproduzem exatamente o
 * render anterior. O bloco só é materializado quando o usuário toca num campo ou o reset o grava.
 */
export const DEFAULT_RENDER_LIGHTING: RenderLightingSettings = {
  artificialIntensity: 1,
  artificialEnabled: true,
  giIntensity: 1,
  skyIntensity: 1,
  sunIntensity: 1,
};
/** Faixas da iluminação geral (W68); o painel e a normalização usam as mesmas sem clamp. */
export const RENDER_LIGHTING_LIMITS = {
  artificialIntensityMin: 0,
  artificialIntensityMax: 4,
  giIntensityMin: 0,
  giIntensityMax: 2,
  skyIntensityMin: 0,
  skyIntensityMax: 2,
  sunIntensityMin: 0,
  sunIntensityMax: 2,
} as const;
/** Valores padrão e faixas aditivas de lâmpada visível e halo (`G-luminarias`; ausentes do hash antigo). */
export const DEFAULT_RENDER_LAMP_LIGHTING = { lampBrightness: 1, lampHalo: 1 } as const;
export const RENDER_LAMP_LIGHTING_LIMITS = {
  lampBrightnessMin: 0,
  lampBrightnessMax: 4,
  lampHaloMin: 0,
  lampHaloMax: 2,
} as const;
/**
 * Arestas arredondadas (ficha W69): padrão **desligado** para a imagem ficar idêntica à atual; ao
 * ligar, o raio de fábrica é 5 mm (chanfro fino de móvel/parede).
 */
export const DEFAULT_RENDER_EDGES: RenderEdgesSettings = { enabled: false, radiusMm: 5 };
/** Faixa do raio do chanfro (W69): 0…30 mm, sem clamp na digitação. */
export const RENDER_EDGES_LIMITS = { radiusMmMin: 0, radiusMmMax: 30 } as const;
/** Níveis máximos aceitos para refino em repouso (`G-repouso` / `G-pathtrace`). */
export const RENDER_IDLE_REFINEMENT_LEVELS: readonly RenderIdleRefinementLevel[] = ['preview', 'high', 'capture', 'pathtrace'];
/** Refino em repouso (`G-repouso`): ligado por padrão até `capture`. */
export const DEFAULT_RENDER_IDLE_REFINEMENT: RenderIdleRefinementSettings = { enabled: true, maxLevel: 'capture' };
/** Escala interna de renderização em movimento (`G-upscale`): 50..=100 %, padrão 67 %. */
export const RENDER_MOVING_SCALE_LIMITS = { min: 50, max: 100, defaultPct: 67 } as const;
/**
 * Nitidez adaptativa (ficha W76): padrão **ligado** com força 0,4. Ausente no projeto continua
 * ligada com este valor; o bloco só é materializado quando o usuário muda algo.
 */
export const DEFAULT_RENDER_SHARPNESS: RenderSharpnessSettings = { enabled: true, strength: 0.4 };
/** Faixa da força da nitidez (W76): 0…1, sem clamp na digitação. */
export const RENDER_SHARPNESS_LIMITS = { strengthMin: 0, strengthMax: 1 } as const;
/** Faixas dos ajustes globais de textura (aba Texturas). */
export const RENDER_TEXTURES_LIMITS = { normalStrengthMin: 0, normalStrengthMax: 2 } as const;
/** Valores padrão usados ao editar a aba Texturas pela primeira vez (e no reset da seção). */
export const DEFAULT_RENDER_TEXTURES: RenderTexturesSettings = { normalStrength: 1, antiTiling: false };
/** Curvas tonais e estilos 3D LUT suportados na aba Imagem (`G-foto`). */
export const RENDER_TONE_CURVES: readonly RenderToneCurve[] = ['aces', 'agx'];
export const RENDER_COLOR_LOOKS: readonly RenderColorLook[] = ['neutral', 'natural', 'architectural', 'warm', 'cool'];
/** Faixas dos controles da aba Imagem (`G-foto`), em `0…1` sem clamp. */
export const RENDER_PHOTO_LIMITS = {
  localTonemapMin: 0,
  localTonemapMax: 1,
  lookStrengthMin: 0,
  lookStrengthMax: 1,
  filmGrainMin: 0,
  filmGrainMax: 1,
  lensFlareMin: 0,
  lensFlareMax: 1,
  chromaticAberrationMin: 0,
  chromaticAberrationMax: 1,
  godRaysMin: 0,
  godRaysMax: 1,
  sunFxMin: 0,
  sunFxMax: 1,
} as const;
/** Padrões dos efeitos do sol quando o campo está ausente (brilho suave, estrela curta, reflexos discretos). */
export const RENDER_SUN_FX_DEFAULTS = { sunGlow: 0.5, sunStar: 0.5, sunGhosts: 0.25 } as const;
/** Padrão neutro (`G-foto`): tudo desligado / ACES / Neutro, saída idêntica à anterior. */
export const DEFAULT_RENDER_PHOTO: RenderPhotoSettings = {
  localTonemap: 0,
  autoWhiteBalance: false,
  toneCurve: 'aces',
  colorLook: 'neutral',
  colorLookStrength: 1,
  filmGrain: 0,
  lensFlare: 0,
  chromaticAberration: 0,
};
/** Preset fotorrealista recomendado (`G-foto`): tonemap local 0,5, AWB, AgX, estilo Arquitetura e lente sutil. */
export const RECOMMENDED_RENDER_PHOTO: RenderPhotoSettings = {
  localTonemap: 0.5,
  autoWhiteBalance: true,
  toneCurve: 'agx',
  colorLook: 'architectural',
  colorLookStrength: 0.65,
  filmGrain: 0.08,
  lensFlare: 0.15,
  chromaticAberration: 0.12,
};
export const DEFAULT_RENDER_OUTPUT: RenderOutputDefaults = { width: 1920, height: 1080, formats: ['png', 'exr'], samples: 32, level: 'high', alpha: true };

/** Níveis da imagem final em ordem crescente: amostras por pixel e tempo-base em Full HD (RX 580, estimativa). */
export const RENDER_OUTPUT_LEVELS: ReadonlyArray<{ id: Exclude<RenderOutputLevel, 'custom'>; samples: number; baseSeconds: number }> = [
  { id: 'draft', samples: 8, baseSeconds: 17 },
  { id: 'good', samples: 16, baseSeconds: 20 },
  { id: 'high', samples: 32, baseSeconds: 25 },
  { id: 'max', samples: 128, baseSeconds: 58 },
];
/**
 * Amostras que cada nível tinha até a 0.2.8 (antes do denoise por IA sempre ligado). Um projeto que salvou o nível com
 * exatamente esse valor é migrado para o nível de mesmo nome na leitura (Alta continua Alta); qualquer outro valor
 * continua como está (nível correspondente ou "Personalizado").
 */
const RENDER_LEGACY_LEVEL_SAMPLES: Readonly<Record<string, number>> = { draft: 32, good: 64, high: 128, max: 256 };
/** Nível padrão da captura final. */
export const RENDER_DEFAULT_OUTPUT_LEVEL: RenderOutputLevel = 'high';
/** Antigo padrão de amostras (anterior aos níveis): sem nível salvo, vira o novo padrão (Alta). */
export const RENDER_LEGACY_DEFAULT_SAMPLES = 64;

/** Amostras de um nível; `custom` não tem valor próprio (`null`). */
export function renderLevelSamples(level: RenderOutputLevel): number | null {
  return RENDER_OUTPUT_LEVELS.find((l) => l.id === level)?.samples ?? null;
}

/** Nível que corresponde exatamente ao número de amostras; qualquer outro valor é `custom`. */
export function renderLevelOfSamples(samples: number): RenderOutputLevel {
  return RENDER_OUTPUT_LEVELS.find((l) => l.samples === samples)?.id ?? 'custom';
}

/** Tempo estimado em segundos (≥ 1) de um nível na resolução dada; base Full HD, proporcional aos pixels. */
export function renderLevelSeconds(level: Exclude<RenderOutputLevel, 'custom'>, width: number, height: number): number {
  const base = RENDER_OUTPUT_LEVELS.find((l) => l.id === level)?.baseSeconds ?? 0;
  const ratio = (Math.max(1, width) * Math.max(1, height)) / (1920 * 1080);
  return Math.max(1, Math.round(base * ratio));
}
/** Constantes e padrões aditivos de vídeo por cenas (`G-video`). */
export const RENDER_VIDEO_TRANSITIONS: readonly RenderVideoTransition[] = ['smooth', 'cut', 'hold'];
export const RENDER_VIDEO_EASINGS: readonly RenderVideoEasing[] = ['ease-in-out', 'ease-in', 'ease-out', 'linear'];
export const RENDER_VIDEO_OUTPUT_FORMATS: readonly RenderVideoOutputFormat[] = ['mp4', 'png'];
export const RENDER_VIDEO_QUALITIES: readonly RenderVideoQuality[] = ['fast', 'final'];
export const RENDER_VIDEO_FPS: readonly RenderVideoFps[] = [24, 30, 60];
export const RENDER_VIDEO_LIMITS = {
  minDurationS: 0.25,
  maxDurationS: 120,
  defaultDurationS: 4,
  minSamples: 1,
  maxSamples: 256,
  defaultSamples: 16,
  minSide: 320,
  maxSide: 8192,
  resolutions: [
    [1280, 720],
    [1920, 1080],
    [3840, 2160],
  ] as const,
} as const;
export const DEFAULT_RENDER_VIDEO: RenderVideoSettings = {
  clips: [],
  fps: 30,
  width: 1920,
  height: 1080,
  quality: 'final',
  samplesPerFrame: 16,
  name: 'video',
};
export const DEFAULT_RENDER_SESSION_QUALITY = { preview: 'balanced', temporalAA: true, maxFps: 60 } as const satisfies Required<Omit<NonNullable<RenderSessionSettings['quality']>, 'previewFog'>>;

export const RENDER_QUALITY_PRESETS: readonly RenderQualityPreset[] = ['draft', 'medium', 'high', 'ultra', 'capture'];
export const RENDER_QUALITY_LEVELS: readonly RenderQualityLevel[] = ['draft', 'medium', 'high', 'ultra'];
export const RENDER_PREVIEW_PRESETS: readonly RenderPreviewPreset[] = ['draft', 'balanced', 'high'];
export const RENDER_TEXTURE_QUALITIES: readonly RenderTextureQuality[] = ['auto', '2k', '4k', '8k'];
export const RENDER_GROUND_MODES: readonly RenderGroundMode[] = ['project', 'plane', 'none'];
export const RENDER_EXPOSURE_MODES: readonly RenderExposureMode[] = ['auto', 'interior', 'manual'];
export const RENDER_SKY_MODES: readonly RenderSkyMode[] = ['cubemap', 'screen', 'hq'];
export const RENDER_HORIZON_PLATES: readonly RenderHorizonPlate[] = ['off', 'white', 'desert', 'forest', 'mountains', 'site', 'town', 'urban', 'whiteGround'];
export const RENDER_FORMATS: readonly RenderFormat[] = ['png', 'exr'];
export const RENDER_SAMPLES: readonly RenderSamples[] = [0, 8, 16, 32, 64, 128, 256];
export const RENDER_MAX_FPS: readonly RenderMaxFps[] = [0, 30, 60];

/** Data local de hoje em `YYYY-MM-DD` (sem UTC, para não trocar o dia no fuso do usuário). */
function todayIso(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Fuso do sistema em horas inteiras (UTC−3 ⇒ −3). */
function systemTimeZone(): number {
  return -Math.round(new Date().getTimezoneOffset() / 60);
}

/** Graus de `localizacao.norteVerdadeiro` (rad, horário a partir de +y), mesmo sentido e sem somar 180° (D-R-SEED). */
export function trueNorthOffsetSeed(p: Pick<Project, 'localizacao'>): number {
  const rad = localizacaoDe(p).norteVerdadeiro;
  const deg = (rad * 180) / Math.PI;
  // Normaliza o ângulo para a faixa do campo (−180…180] sem inverter o sentido.
  const wrapped = (((deg + 180) % 360) + 360) % 360 - 180;
  return wrapped === -180 ? 180 : wrapped;
}

const clone = <T>(x: T): T => {
  if (Array.isArray(x)) return x.map(clone) as T;
  if (x !== null && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)])) as T;
  return x;
};

/**
 * Atmosfera de semeadura: defaults do `SCHEMAS §1.1` com os campos de host (dia/fuso/norte) vindos de
 * `seedRender` — nunca a sentinela `2000-01-01/0/0` (`SPEC §3.2`, `D-R-SEED`).
 */
function seedAtmosphere(p: Pick<Project, 'localizacao'>, host: RenderSeedHost): RenderAtmosphere {
  const atmosphere = clone(DEFAULT_RENDER_ATMOSPHERE);
  atmosphere.date = host.date ?? todayIso();
  atmosphere.timeZone = host.timeZone ?? systemTimeZone();
  // W45: sem localização do host, o padrão acompanha o fuso (São Paulo em −3) em vez de 0/0.
  const padrao = localizacaoPadraoDoFuso(atmosphere.timeZone);
  atmosphere.latitude = host.latitude ?? padrao.latitude;
  atmosphere.longitude = host.longitude ?? padrao.longitude;
  atmosphere.trueNorthOffset = trueNorthOffsetSeed(p);
  return atmosphere;
}

/**
 * Semeadura em memória do bloco ausente/inválido. Não grava nada no projeto e não é chamada por
 * `migrateProject`/`createEmptyProject` (abrir/navegar/capturar não sujam o arquivo).
 */
export function seedRender(p: Pick<Project, 'localizacao'>, host: RenderSeedHost = {}): ProjectRender {
  const atmosphere = seedAtmosphere(p, host);
  const output = clone(DEFAULT_RENDER_OUTPUT);
  if (host.outputDir !== undefined) output.dir = host.outputDir;
  return {
    version: RENDER_BLOCK_VERSION,
    atmosphere,
    quality: clone(DEFAULT_PROJECT_RENDER_QUALITY),
    shadows: clone(DEFAULT_RENDER_SHADOWS),
    ground: clone(DEFAULT_RENDER_GROUND),
    output,
    materialOverrides: {},
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Leitura tolerante: normalização com aviso por campo (sem clamp)
// ─────────────────────────────────────────────────────────────────────────────

interface NormalizeCtx {
  /** Caminhos inválidos, na ordem em que aparecem, sem repetir. */
  invalid: string[];
}

const markInvalid = (ctx: NormalizeCtx, path: string): void => {
  if (!ctx.invalid.includes(path)) ctx.invalid.push(path);
};

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function objectOf(raw: unknown, fallback: object, path: string, ctx: NormalizeCtx): Record<string, unknown> {
  if (raw === undefined) return fallback as Record<string, unknown>;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return fallback as Record<string, unknown>;
  }
  return raw;
}

function numOf(raw: unknown, def: number, min: number, max: number, path: string, ctx: NormalizeCtx): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= min && raw <= max) return raw;
  if (raw !== undefined) markInvalid(ctx, path);
  return def;
}

function intOf(raw: unknown, def: number, min: number, max: number, path: string, ctx: NormalizeCtx): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max) return raw;
  if (raw !== undefined) markInvalid(ctx, path);
  return def;
}

/**
 * Pixel de saída: abaixo de 320 ou não inteiro é inválido (default + aviso). Acima de 8192/64 MP o
 * valor é **mantido** — o aviso vem de `render-output-limit` e o job recusa (`SPEC §5.2`, T-R18).
 */
function pixelOf(raw: unknown, def: number, path: string, ctx: NormalizeCtx): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 320) return raw;
  if (raw !== undefined) markInvalid(ctx, path);
  return def;
}

function boolOf(raw: unknown, def: boolean, path: string, ctx: NormalizeCtx): boolean {
  if (typeof raw === 'boolean') return raw;
  if (raw !== undefined) markInvalid(ctx, path);
  return def;
}

function enumOf<T extends string | number>(raw: unknown, values: readonly T[], def: T, path: string, ctx: NormalizeCtx): T {
  if ((typeof raw === 'string' || typeof raw === 'number') && (values as readonly (string | number)[]).includes(raw)) {
    return raw as T;
  }
  if (raw !== undefined) markInvalid(ctx, path);
  return def;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const BASENAME_RE = /^[A-Za-z0-9._-]{1,120}$/;
const HASH_RE = /^blake3:[0-9a-f]{64}$/;
const SKYBOX_EXT_RE = /\.(?:hdr|exr)$/i;

/**
 * `skybox.file` é caminho **relativo** com extensão de HDRI (`SCHEMAS §1.1`; `SPEC §2.3` item 3):
 * recusa absoluto, unidade de disco, `..` e extensão fora de `.hdr/.exr` (`.ktx2` é v2).
 */
function isRelativeSkyboxPath(value: string): boolean {
  if (value.trim() === '') return false;
  if (value.startsWith('/') || value.startsWith('\\') || /^[A-Za-z]:/.test(value)) return false;
  if (value.split(/[\\/]/).some((part) => part === '..')) return false;
  return SKYBOX_EXT_RE.test(value);
}

function isDateString(v: string): boolean {
  if (!DATE_RE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function dateOf(raw: unknown, def: string, path: string, ctx: NormalizeCtx): string {
  if (typeof raw === 'string' && isDateString(raw)) return raw;
  if (raw !== undefined) markInvalid(ctx, path);
  return def;
}

function colorOf(raw: unknown, def: string, path: string, ctx: NormalizeCtx): string {
  if (typeof raw === 'string' && COLOR_RE.test(raw)) return raw.toLowerCase();
  if (raw !== undefined) markInvalid(ctx, path);
  return def;
}

/** Texto opcional: `undefined` = ausente (válido); qualquer não-string = inválido e omitido. */
function optionalText(raw: unknown, path: string, ctx: NormalizeCtx): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'string') return raw;
  markInvalid(ctx, path);
  return undefined;
}

function normalizeSun(raw: unknown, path: string, ctx: NormalizeCtx): RenderSunSettings {
  const s = objectOf(raw, DEFAULT_RENDER_SUN, path, ctx);
  const out: RenderSunSettings = {
    ...s,
    intensity: numOf(s.intensity, 1, 0, 2, `${path}.intensity`, ctx),
    moonIntensity: numOf(s.moonIntensity, 1, 0, 2, `${path}.moonIntensity`, ctx),
    moonSize: numOf(s.moonSize, 1, 0.5, 8, `${path}.moonSize`, ctx),
    starBrightness: numOf(s.starBrightness, 1, 0, 3, `${path}.starBrightness`, ctx),
  };
  const rawSun = (s as unknown as Record<string, unknown>).sunSize;
  delete (out as unknown as Record<string, unknown>).sunSize;
  if (rawSun !== undefined) {
    if (typeof rawSun === 'number' && Number.isFinite(rawSun) && rawSun >= 1 && rawSun <= 8) {
      if (Math.abs(rawSun - 1) > 1e-6) out.sunSize = rawSun;
    } else {
      markInvalid(ctx, `${path}.sunSize`);
    }
  }
  return out;
}

function normalizeClouds(raw: unknown, path: string, ctx: NormalizeCtx): RenderCloudSettings {
  const s = objectOf(raw, DEFAULT_RENDER_CLOUDS, path, ctx);
  const out: RenderCloudSettings = {
    ...s,
    auto: boolOf(s.auto, false, `${path}.auto`, ctx),
    density: numOf(s.density, 0.4, 0, 1, `${path}.density`, ctx),
    variety: numOf(s.variety, 0.5, 0, 1, `${path}.variety`, ctx),
    cirrus: numOf(s.cirrus, 0.3, 0, 1, `${path}.cirrus`, ctx),
    contrails: intOf(s.contrails, 0, 0, 8, `${path}.contrails`, ctx),
    baseHeight: numOf(s.baseHeight, 1200, 200, 5000, `${path}.baseHeight`, ctx),
    thickness: numOf(s.thickness, 800, 100, 3000, `${path}.thickness`, ctx),
    offsetX: numOf(s.offsetX, 0, -20000, 20000, `${path}.offsetX`, ctx),
    offsetZ: numOf(s.offsetZ, 0, -20000, 20000, `${path}.offsetZ`, ctx),
  };
  // Aditivos (0.2.9): ausentes ficam ausentes (sem preencher padrão, para o hash antigo não mudar) e valores
  // inválidos são descartados (o céu volta ao de sempre).
  const raw3 = s as Record<string, unknown>;
  delete (out as unknown as Record<string, unknown>).style;
  delete (out as unknown as Record<string, unknown>).altocumulus;
  delete (out as unknown as Record<string, unknown>).preset;
  delete (out as unknown as Record<string, unknown>).haze;
  delete (out as unknown as Record<string, unknown>).skyBoost;
  delete (out as unknown as Record<string, unknown>).wispiness;
  if (raw3.style === 'layered') out.style = 'layered';
  if (typeof raw3.altocumulus === 'number') out.altocumulus = numOf(raw3.altocumulus, 0, 0, 1, `${path}.altocumulus`, ctx);
  if (typeof raw3.preset === 'string' && (RENDER_CLOUD_PRESETS as readonly string[]).includes(raw3.preset)) out.preset = raw3.preset as RenderCloudPreset;
  if (typeof raw3.haze === 'number') out.haze = numOf(raw3.haze, 0.2, 0, 1, `${path}.haze`, ctx);
  if (typeof raw3.skyBoost === 'number') out.skyBoost = numOf(raw3.skyBoost, 0.3, 0, 1, `${path}.skyBoost`, ctx);
  if (typeof raw3.wispiness === 'number') out.wispiness = numOf(raw3.wispiness, 0.6, 0, 1, `${path}.wispiness`, ctx);
  return out;
}


function normalizeWind(raw: unknown, path: string, ctx: NormalizeCtx): RenderWindSettings {
  const s = objectOf(raw, DEFAULT_RENDER_WIND, path, ctx);
  return {
    ...s,
    strength: numOf(s.strength, 0.3, 0, 1, `${path}.strength`, ctx),
    direction: numOf(s.direction, 0, 0, 360, `${path}.direction`, ctx),
  };
}

function normalizeFog(raw: unknown, path: string, ctx: NormalizeCtx): RenderFogSettings {
  const s = objectOf(raw, DEFAULT_RENDER_FOG, path, ctx);
  const stepsRaw = s.steps;
  const steps =
    stepsRaw === undefined
      ? 0
      : typeof stepsRaw === 'number' && Number.isInteger(stepsRaw) && (stepsRaw === 0 || (stepsRaw >= 8 && stepsRaw <= 96))
        ? stepsRaw
        : (markInvalid(ctx, `${path}.steps`), 0);
  return {
    ...s,
    density: numOf(s.density, 0, 0, 1, `${path}.density`, ctx),
    height: numOf(s.height, 50, 1, 500, `${path}.height`, ctx),
    steps,
  };
}

/**
 * Raios de sol volumétricos (W59). Ausente = `undefined` (não materializa o bloco em arquivos
 * antigos, preservando o hash); presente e válido vira o objeto completo com os defaults do schema.
 */
function normalizeVolumetric(raw: unknown, path: string, ctx: NormalizeCtx): RenderVolumetricSettings | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  return {
    ...raw,
    enabled: boolOf(raw.enabled, DEFAULT_RENDER_VOLUMETRIC.enabled, `${path}.enabled`, ctx),
    intensity: numOf(
      raw.intensity,
      DEFAULT_RENDER_VOLUMETRIC.intensity,
      RENDER_VOLUMETRIC_LIMITS.intensityMin,
      RENDER_VOLUMETRIC_LIMITS.intensityMax,
      `${path}.intensity`,
      ctx,
    ),
  };
}

function normalizeSkybox(raw: unknown, path: string, ctx: NormalizeCtx): RenderSkybox {
  const s = objectOf(raw, DEFAULT_RENDER_SKYBOX, path, ctx);
  const fileRaw = s.file;
  let file: string | null = null;
  if (fileRaw === null) file = null;
  else if (typeof fileRaw === 'string' && isRelativeSkyboxPath(fileRaw)) file = fileRaw;
  else if (fileRaw !== undefined) markInvalid(ctx, `${path}.file`);
  const out: RenderSkybox = {
    ...s,
    file,
    rotation: numOf(s.rotation, 0, 0, 360, `${path}.rotation`, ctx),
    brightness: numOf(s.brightness, 1, 0, 2, `${path}.brightness`, ctx),
    sunFromBrightest: boolOf(s.sunFromBrightest, true, `${path}.sunFromBrightest`, ctx),
  };
  delete out.useAsLighting;
  if (typeof s.useAsLighting === 'boolean') {
    out.useAsLighting = s.useAsLighting;
  } else if (s.useAsLighting !== undefined) {
    markInvalid(ctx, `${path}.useAsLighting`);
  }
  delete out.showBackground;
  if (typeof s.showBackground === 'boolean') {
    out.showBackground = s.showBackground;
  } else if (s.showBackground !== undefined) {
    markInvalid(ctx, `${path}.showBackground`);
  }
  delete out.hash;
  const hash = optionalText(s.hash, `${path}.hash`, ctx);
  if (hash !== undefined) {
    if (HASH_RE.test(hash)) out.hash = hash;
    else markInvalid(ctx, `${path}.hash`);
  }
  return out;
}

function normalizeSky(raw: unknown, path: string, ctx: NormalizeCtx): RenderSkySettings {
  const s = objectOf(raw, DEFAULT_RENDER_SKY, path, ctx);
  return {
    ...s,
    mode: enumOf(s.mode, RENDER_SKY_MODES, 'cubemap', `${path}.mode`, ctx),
    updateInterval: numOf(s.updateInterval, 0.1, 0, 2, `${path}.updateInterval`, ctx),
    horizonPlate: enumOf(s.horizonPlate, RENDER_HORIZON_PLATES, 'off', `${path}.horizonPlate`, ctx),
    horizonRotation: numOf(s.horizonRotation, 0, 0, 1, `${path}.horizonRotation`, ctx),
    skybox: normalizeSkybox(s.skybox, `${path}.skybox`, ctx),
  };
}

function normalizeExposure(raw: unknown, path: string, ctx: NormalizeCtx): RenderExposureSettings {
  const s = objectOf(raw, DEFAULT_RENDER_EXPOSURE, path, ctx);
  const provided = isObject(raw) ? raw : {};
  const auto = boolOf(s.auto, true, `${path}.auto`, ctx);
  // Ficha W52: campo aditivo. Ausente deriva do legado `auto`, então um projeto antigo com
  // `auto: false` continua manual. Presente manda no `auto` (manual desliga; auto/interior ligam).
  const mode =
    provided.mode === undefined
      ? auto
        ? 'auto'
        : 'manual'
      : enumOf(provided.mode, RENDER_EXPOSURE_MODES, 'auto', `${path}.mode`, ctx);
  return {
    ...s,
    auto: mode !== 'manual',
    mode,
    target: numOf(s.target, 0.18, 0.05, 0.95, `${path}.target`, ctx),
    ev: numOf(s.ev, 0, -18, 10, `${path}.ev`, ctx),
    adaptationSpeed: numOf(s.adaptationSpeed, 2, 0.1, 10, `${path}.adaptationSpeed`, ctx),
  };
}

function normalizeGrade(raw: unknown, path: string, ctx: NormalizeCtx): RenderGradeSettings {
  const s = objectOf(raw, DEFAULT_RENDER_GRADE, path, ctx);
  return {
    ...s,
    autoContrast: boolOf(s.autoContrast, false, `${path}.autoContrast`, ctx),
    saturation: numOf(s.saturation, 1, 0, 2, `${path}.saturation`, ctx),
    colorTemperature: numOf(s.colorTemperature, 6500, 2000, 12000, `${path}.colorTemperature`, ctx),
    colorTemperatureStrength: numOf(s.colorTemperatureStrength, 0, 0, 1, `${path}.colorTemperatureStrength`, ctx),
    vignette: numOf(s.vignette, 0, 0, 1, `${path}.vignette`, ctx),
    bloom: numOf(s.bloom, 0.1, 0, 1, `${path}.bloom`, ctx),
    lensFlare: numOf(s.lensFlare, 0.1, 0, 1, `${path}.lensFlare`, ctx),
    chromaticAberration: numOf(s.chromaticAberration, 0, 0, 1, `${path}.chromaticAberration`, ctx),
    ...(s.nightLook === undefined ? {} : { nightLook: boolOf(s.nightLook, true, `${path}.nightLook`, ctx) }),
  };
}

function normalizeAtmosphere(raw: unknown, path: string, ctx: NormalizeCtx, host: RenderSeedHost, p: Pick<Project, 'localizacao'>): RenderAtmosphere {
  // Ausente = semeadura do host, nunca a sentinela `2000-01-01`/0/0 (`SPEC §3.2`, `D-R-SEED`).
  const s = objectOf(raw, seedAtmosphere(p, host), path, ctx);
  const timeZone = intOf(s.timeZone, host.timeZone ?? systemTimeZone(), -12, 14, `${path}.timeZone`, ctx);
  // W45: latitude/longitude ausentes herdam o padrão do fuso; valores gravados nunca mudam.
  const padrao = localizacaoPadraoDoFuso(timeZone);
  const volumetric = normalizeVolumetric(s.volumetric, `${path}.volumetric`, ctx);
  const out: RenderAtmosphere = {
    ...s,
    timeOfDay: numOf(s.timeOfDay, 14, 0, 24, `${path}.timeOfDay`, ctx),
    date: dateOf(s.date, host.date ?? todayIso(), `${path}.date`, ctx),
    timeZone,
    latitude: numOf(s.latitude, host.latitude ?? padrao.latitude, -90, 90, `${path}.latitude`, ctx),
    longitude: numOf(s.longitude, host.longitude ?? padrao.longitude, -180, 180, `${path}.longitude`, ctx),
    trueNorthOffset: numOf(s.trueNorthOffset, trueNorthOffsetSeed(p), -180, 180, `${path}.trueNorthOffset`, ctx),
    sun: normalizeSun(s.sun, `${path}.sun`, ctx),
    clouds: normalizeClouds(s.clouds, `${path}.clouds`, ctx),
    wind: normalizeWind(s.wind, `${path}.wind`, ctx),
    fog: normalizeFog(s.fog, `${path}.fog`, ctx),
    sky: normalizeSky(s.sky, `${path}.sky`, ctx),
    exposure: normalizeExposure(s.exposure, `${path}.exposure`, ctx),
    grade: normalizeGrade(s.grade, `${path}.grade`, ctx),
  };
  // Inválido também sai do objeto normalizado; ausente não vira chave (hash antigo preservado).
  if (volumetric === undefined) delete out.volumetric;
  else out.volumetric = volumetric;
  return out;
}

/** `denoise` é reservado na v1 (`SCHEMAS §1.1`): qualquer valor diferente de `false` avisa e volta a `false`. */
function denoiseOf(raw: unknown, path: string, ctx: NormalizeCtx): boolean {
  if (raw === undefined || raw === false) return false;
  markInvalid(ctx, path);
  return false;
}

function normalizeProjectQuality(raw: unknown, path: string, ctx: NormalizeCtx): ProjectRenderQuality {
  const s = objectOf(raw, DEFAULT_PROJECT_RENDER_QUALITY, path, ctx);
  const out: ProjectRenderQuality = {
    ...s,
    atmosphere: enumOf(s.atmosphere, RENDER_QUALITY_LEVELS, 'high', `${path}.atmosphere`, ctx),
    shadows: enumOf(s.shadows, RENDER_QUALITY_LEVELS, 'high', `${path}.shadows`, ctx),
    textures: enumOf(s.textures, RENDER_TEXTURE_QUALITIES, 'auto', `${path}.textures`, ctx),
    capture: enumOf(s.capture, RENDER_QUALITY_PRESETS, 'capture', `${path}.capture`, ctx),
    denoise: denoiseOf(s.denoise, `${path}.denoise`, ctx),
  };
  // W69: bloco aditivo. Ausente continua ausente (hash antigo preservado); presente inválido vira
  // aviso e some do objeto normalizado, e cada campo interno cai no default com aviso próprio.
  delete out.edges;
  if (s.edges !== undefined) {
    if (!isObject(s.edges)) markInvalid(ctx, `${path}.edges`);
    else {
      out.edges = {
        ...s.edges,
        enabled: boolOf(s.edges.enabled, DEFAULT_RENDER_EDGES.enabled, `${path}.edges.enabled`, ctx),
        radiusMm: numOf(s.edges.radiusMm, DEFAULT_RENDER_EDGES.radiusMm, RENDER_EDGES_LIMITS.radiusMmMin, RENDER_EDGES_LIMITS.radiusMmMax, `${path}.edges.radiusMm`, ctx),
      };
    }
  }
  // G-repouso: bloco aditivo; ausente significa ligado até `capture` e fica fora do arquivo antigo.
  delete out.idleRefinement;
  if (s.idleRefinement !== undefined) {
    if (!isObject(s.idleRefinement)) markInvalid(ctx, `${path}.idleRefinement`);
    else {
      out.idleRefinement = {
        ...s.idleRefinement,
        enabled: boolOf(s.idleRefinement.enabled, DEFAULT_RENDER_IDLE_REFINEMENT.enabled, `${path}.idleRefinement.enabled`, ctx),
        maxLevel: enumOf(s.idleRefinement.maxLevel, RENDER_IDLE_REFINEMENT_LEVELS, DEFAULT_RENDER_IDLE_REFINEMENT.maxLevel, `${path}.idleRefinement.maxLevel`, ctx),
      };
    }
  }
  // G-upscale: escala em movimento aditiva (`50..=100`); ausente significa 67 % e não entra no arquivo antigo.
  delete out.movingRenderScale;
  if (s.movingRenderScale !== undefined) {
    out.movingRenderScale = intOf(
      s.movingRenderScale,
      RENDER_MOVING_SCALE_LIMITS.defaultPct,
      RENDER_MOVING_SCALE_LIMITS.min,
      RENDER_MOVING_SCALE_LIMITS.max,
      `${path}.movingRenderScale`,
      ctx,
    );
  }
  // W76: bloco aditivo da nitidez adaptativa. Ausente continua ausente (hash antigo preservado);
  // presente inválido vira aviso e some do bloco normalizado, e cada campo cai no default.
  delete out.sharpness;
  if (s.sharpness !== undefined) {
    if (!isObject(s.sharpness)) markInvalid(ctx, `${path}.sharpness`);
    else {
      out.sharpness = {
        ...s.sharpness,
        enabled: boolOf(s.sharpness.enabled, DEFAULT_RENDER_SHARPNESS.enabled, `${path}.sharpness.enabled`, ctx),
        strength: numOf(
          s.sharpness.strength,
          DEFAULT_RENDER_SHARPNESS.strength,
          RENDER_SHARPNESS_LIMITS.strengthMin,
          RENDER_SHARPNESS_LIMITS.strengthMax,
          `${path}.sharpness.strength`,
          ctx,
        ),
      };
    }
  }
  // G-ia-denoise (0.2.8): a remoção de ruído da imagem final é SEMPRE ligada. `false` de projeto antigo é
  // ignorado em silêncio (o campo some); ausente/`true` = ligada e hash antigo preservado.
  delete out.aiDenoise;
  if (s.aiDenoise !== undefined) {
    if (s.aiDenoise === true) out.aiDenoise = true;
    else if (s.aiDenoise !== false) markInvalid(ctx, `${path}.aiDenoise`);
  }
  return out;
}

function normalizeShadows(raw: unknown, path: string, ctx: NormalizeCtx): RenderShadowsSettings {
  const s = objectOf(raw, DEFAULT_RENDER_SHADOWS, path, ctx);
  return {
    ...s,
    enabled: boolOf(s.enabled, true, `${path}.enabled`, ctx),
    quality: enumOf(s.quality, RENDER_QUALITY_LEVELS, 'high', `${path}.quality`, ctx),
    sharpness: numOf(s.sharpness, 0.5, 0, 1, `${path}.sharpness`, ctx),
    cloudShadow: boolOf(s.cloudShadow, true, `${path}.cloudShadow`, ctx),
  };
}

function normalizeGround(raw: unknown, path: string, ctx: NormalizeCtx): RenderGroundSettings {
  const s = objectOf(raw, DEFAULT_RENDER_GROUND, path, ctx);
  return {
    ...s,
    mode: enumOf(s.mode, RENDER_GROUND_MODES, 'project', `${path}.mode`, ctx),
    color: colorOf(s.color, '#9d9c96', `${path}.color`, ctx),
    roughness: numOf(s.roughness, 0.95, 0, 1, `${path}.roughness`, ctx),
  };
}

/**
 * Lente de pós (`SPEC-POST-AA-LENTE §3/§4`). Ausente = `undefined` (não materializa o bloco em
 * arquivos antigos); presente e válido vira o objeto completo.
 */
function normalizeLens(raw: unknown, path: string, ctx: NormalizeCtx): RenderLensSettings | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  const dofEnabled = boolOf(raw.dofEnabled, DEFAULT_RENDER_LENS.dofEnabled, `${path}.dofEnabled`, ctx);
  const focusRaw = raw.focusDistance;
  const focusDistance =
    focusRaw === undefined
      ? DEFAULT_RENDER_LENS.focusDistance
      : typeof focusRaw === 'number' &&
          Number.isFinite(focusRaw) &&
          (focusRaw === 0 || (focusRaw >= RENDER_LENS_LIMITS.focusDistanceMin && focusRaw <= RENDER_LENS_LIMITS.focusDistanceMax))
        ? focusRaw
        : (markInvalid(ctx, `${path}.focusDistance`), DEFAULT_RENDER_LENS.focusDistance);
  const aperture = numOf(raw.aperture, DEFAULT_RENDER_LENS.aperture, RENDER_LENS_LIMITS.apertureMin, RENDER_LENS_LIMITS.apertureMax, `${path}.aperture`, ctx);
  const motionBlur = numOf(raw.motionBlur, DEFAULT_RENDER_LENS.motionBlur, RENDER_LENS_LIMITS.motionBlurMin, RENDER_LENS_LIMITS.motionBlurMax, `${path}.motionBlur`, ctx);
  return { ...raw, dofEnabled, focusDistance, aperture, motionBlur };
}

/**
 * Ajustes gerais de iluminação (W68). Ausente = `undefined` (arquivos antigos não materializam o
 * bloco e o `settingsHash` não muda); presente vira o objeto completo com os padrões do schema.
 */
function normalizeLighting(raw: unknown, path: string, ctx: NormalizeCtx): RenderLightingSettings | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  return {
    ...raw,
    artificialIntensity: numOf(
      raw.artificialIntensity,
      DEFAULT_RENDER_LIGHTING.artificialIntensity,
      RENDER_LIGHTING_LIMITS.artificialIntensityMin,
      RENDER_LIGHTING_LIMITS.artificialIntensityMax,
      `${path}.artificialIntensity`,
      ctx,
    ),
    artificialEnabled: boolOf(raw.artificialEnabled, DEFAULT_RENDER_LIGHTING.artificialEnabled, `${path}.artificialEnabled`, ctx),
    giIntensity: numOf(
      raw.giIntensity,
      DEFAULT_RENDER_LIGHTING.giIntensity,
      RENDER_LIGHTING_LIMITS.giIntensityMin,
      RENDER_LIGHTING_LIMITS.giIntensityMax,
      `${path}.giIntensity`,
      ctx,
    ),
    skyIntensity: numOf(
      raw.skyIntensity,
      DEFAULT_RENDER_LIGHTING.skyIntensity,
      RENDER_LIGHTING_LIMITS.skyIntensityMin,
      RENDER_LIGHTING_LIMITS.skyIntensityMax,
      `${path}.skyIntensity`,
      ctx,
    ),
    sunIntensity: numOf(
      raw.sunIntensity,
      DEFAULT_RENDER_LIGHTING.sunIntensity,
      RENDER_LIGHTING_LIMITS.sunIntensityMin,
      RENDER_LIGHTING_LIMITS.sunIntensityMax,
      `${path}.sunIntensity`,
      ctx,
    ),
    ...(raw.lampBrightness !== undefined
      ? {
          lampBrightness: numOf(
            raw.lampBrightness,
            DEFAULT_RENDER_LAMP_LIGHTING.lampBrightness,
            RENDER_LAMP_LIGHTING_LIMITS.lampBrightnessMin,
            RENDER_LAMP_LIGHTING_LIMITS.lampBrightnessMax,
            `${path}.lampBrightness`,
            ctx,
          ),
        }
      : {}),
    ...(raw.lampHalo !== undefined
      ? {
          lampHalo: numOf(
            raw.lampHalo,
            DEFAULT_RENDER_LAMP_LIGHTING.lampHalo,
            RENDER_LAMP_LIGHTING_LIMITS.lampHaloMin,
            RENDER_LAMP_LIGHTING_LIMITS.lampHaloMax,
            `${path}.lampHalo`,
            ctx,
          ),
        }
      : {}),
  };
}

/**
 * Ajustes globais de textura (aba Texturas; G-materiais). Ausente = `undefined` (não materializa
 * o bloco em projetos antigos); presente e válido vira o objeto completo.
 */
function normalizeTextures(raw: unknown, path: string, ctx: NormalizeCtx): RenderTexturesSettings | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  const normalStrength = numOf(
    raw.normalStrength,
    DEFAULT_RENDER_TEXTURES.normalStrength,
    RENDER_TEXTURES_LIMITS.normalStrengthMin,
    RENDER_TEXTURES_LIMITS.normalStrengthMax,
    `${path}.normalStrength`,
    ctx,
  );
  const antiTiling = boolOf(raw.antiTiling, DEFAULT_RENDER_TEXTURES.antiTiling, `${path}.antiTiling`, ctx);
  return { ...raw, normalStrength, antiTiling };
}

/**
 * Aparência fotográfica (`G-foto`): ausente = `undefined` (não materializa em projetos antigos
 * e preserva o `settingsHash`).
 */
function normalizePhoto(raw: unknown, path: string, ctx: NormalizeCtx): RenderPhotoSettings | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  return {
    ...raw,
    localTonemap: numOf(
      raw.localTonemap,
      DEFAULT_RENDER_PHOTO.localTonemap,
      RENDER_PHOTO_LIMITS.localTonemapMin,
      RENDER_PHOTO_LIMITS.localTonemapMax,
      `${path}.localTonemap`,
      ctx,
    ),
    autoWhiteBalance: boolOf(raw.autoWhiteBalance, DEFAULT_RENDER_PHOTO.autoWhiteBalance, `${path}.autoWhiteBalance`, ctx),
    toneCurve: enumOf(raw.toneCurve, RENDER_TONE_CURVES, DEFAULT_RENDER_PHOTO.toneCurve, `${path}.toneCurve`, ctx),
    colorLook: enumOf(raw.colorLook, RENDER_COLOR_LOOKS, DEFAULT_RENDER_PHOTO.colorLook, `${path}.colorLook`, ctx),
    colorLookStrength: numOf(
      raw.colorLookStrength,
      DEFAULT_RENDER_PHOTO.colorLookStrength,
      RENDER_PHOTO_LIMITS.lookStrengthMin,
      RENDER_PHOTO_LIMITS.lookStrengthMax,
      `${path}.colorLookStrength`,
      ctx,
    ),
    filmGrain: numOf(
      raw.filmGrain,
      DEFAULT_RENDER_PHOTO.filmGrain,
      RENDER_PHOTO_LIMITS.filmGrainMin,
      RENDER_PHOTO_LIMITS.filmGrainMax,
      `${path}.filmGrain`,
      ctx,
    ),
    lensFlare: numOf(
      raw.lensFlare,
      DEFAULT_RENDER_PHOTO.lensFlare,
      RENDER_PHOTO_LIMITS.lensFlareMin,
      RENDER_PHOTO_LIMITS.lensFlareMax,
      `${path}.lensFlare`,
      ctx,
    ),
    chromaticAberration: numOf(
      raw.chromaticAberration,
      DEFAULT_RENDER_PHOTO.chromaticAberration,
      RENDER_PHOTO_LIMITS.chromaticAberrationMin,
      RENDER_PHOTO_LIMITS.chromaticAberrationMax,
      `${path}.chromaticAberration`,
      ctx,
    ),
    ...(raw.godRays === undefined
      ? {}
      : {
          godRays: numOf(
            raw.godRays,
            0,
            RENDER_PHOTO_LIMITS.godRaysMin,
            RENDER_PHOTO_LIMITS.godRaysMax,
            `${path}.godRays`,
            ctx,
          ),
        }),
    ...(['sunGlow', 'sunStar', 'sunGhosts'] as const).reduce<Partial<Record<'sunGlow' | 'sunStar' | 'sunGhosts', number>>>(
      (acc, key) => {
        if (raw[key] !== undefined) {
          acc[key] = numOf(raw[key], RENDER_SUN_FX_DEFAULTS[key], RENDER_PHOTO_LIMITS.sunFxMin, RENDER_PHOTO_LIMITS.sunFxMax, `${path}.${key}`, ctx);
        }
        return acc;
      },
      {},
    ),
  };
}

function normalizeFormats(raw: unknown, path: string, ctx: NormalizeCtx): RenderFormat[] {
  if (raw === undefined) return [...DEFAULT_RENDER_OUTPUT.formats];
  if (Array.isArray(raw) && raw.length > 0) {
    const out: RenderFormat[] = [];
    for (const v of raw) {
      if (v === 'png' || v === 'exr') {
        if (!out.includes(v)) out.push(v);
      } else {
        markInvalid(ctx, `${path}.formats`);
      }
    }
    if (out.length > 0) return out;
  } else {
    markInvalid(ctx, `${path}.formats`);
  }
  return [...DEFAULT_RENDER_OUTPUT.formats];
}

/**
 * Amostras da captura na leitura (0.2.8): ausente = padrão (32, Alta); inteiro de 0 a 1024 passa; inteiro
 * acima de 1024 (até o teto antigo de 65 536) é limitado a 1024 (o antigo padrão 64 sem `level` salvo
 * vira o novo padrão, 32/Alta; com `level` salvo é respeitado); qualquer outra coisa é inválida (aviso + padrão).
 */
function normalizeSamples(raw: unknown, level: unknown, path: string, ctx: NormalizeCtx): number {
  const padrao = DEFAULT_RENDER_OUTPUT.samples;
  if (raw === undefined) return padrao;
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= RENDER_MAX_STILL_SAMPLES) {
    if (raw > RENDER_MAX_OUTPUT_SAMPLES) return RENDER_MAX_OUTPUT_SAMPLES;
    const nivelSalvo = typeof level === 'string' && (level === 'custom' || RENDER_OUTPUT_LEVELS.some((l) => l.id === level));
    if (raw === RENDER_LEGACY_DEFAULT_SAMPLES && !nivelSalvo) return padrao;
    if (typeof level === 'string' && RENDER_LEGACY_LEVEL_SAMPLES[level] === raw) return RENDER_OUTPUT_LEVELS.find((l) => l.id === level)?.samples ?? raw;
    return raw;
  }
  markInvalid(ctx, path);
  return padrao;
}

function normalizeOutput(raw: unknown, path: string, ctx: NormalizeCtx): RenderOutputDefaults {
  const s = objectOf(raw, DEFAULT_RENDER_OUTPUT, path, ctx);
  const out: RenderOutputDefaults = {
    ...s,
    width: pixelOf(s.width, 1920, `${path}.width`, ctx),
    height: pixelOf(s.height, 1080, `${path}.height`, ctx),
    formats: normalizeFormats(s.formats, path, ctx),
    samples: normalizeSamples(s.samples, s.level, `${path}.samples`, ctx),
    alpha: boolOf(s.alpha, true, `${path}.alpha`, ctx),
  };
  // Nível coerente com as amostras já normalizadas (o valor lido de `level` só serve de marca "explícito").
  out.level = renderLevelOfSamples(out.samples);
  delete out.untilStopped;
  if (s.untilStopped !== undefined) {
    if (typeof s.untilStopped === 'boolean') out.untilStopped = s.untilStopped;
    else markInvalid(ctx, `${path}.untilStopped`);
  }
  // Opcionais: o spread trouxe o cru; só voltam ao resultado se forem válidos.
  delete out.dir;
  delete out.basename;
  delete out.basenamePattern;
  const dir = optionalText(s.dir, `${path}.dir`, ctx);
  if (dir !== undefined && dir.trim() !== '') out.dir = dir;
  const basename = optionalText(s.basename, `${path}.basename`, ctx);
  if (basename !== undefined) {
    if (BASENAME_RE.test(basename) && !basename.includes('..')) out.basename = basename;
    else markInvalid(ctx, `${path}.basename`);
  }
  const pattern = optionalText(s.basenamePattern, `${path}.basenamePattern`, ctx);
  if (pattern !== undefined) {
    if (pattern.trim() !== '') out.basenamePattern = pattern;
    else markInvalid(ctx, `${path}.basenamePattern`);
  }
  return out;
}

function normalizeTextureMapping(raw: unknown, path: string, ctx: NormalizeCtx): RenderTextureMapping | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  const offsetRaw = raw.offsetMeters;
  let offsetMeters: [number, number] = [0, 0];
  if (offsetRaw !== undefined) {
    if (Array.isArray(offsetRaw) && offsetRaw.length === 2 && offsetRaw.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      offsetMeters = [offsetRaw[0] as number, offsetRaw[1] as number];
    } else markInvalid(ctx, `${path}.offsetMeters`);
  }
  return {
    ...raw,
    scaleMeters: numOf(raw.scaleMeters, 1, 0.0001, 1e6, `${path}.scaleMeters`, ctx),
    rotationDeg: numOf(raw.rotationDeg, 0, -360, 360, `${path}.rotationDeg`, ctx),
    offsetMeters,
    repeat: boolOf(raw.repeat, true, `${path}.repeat`, ctx),
  };
}

function normalizeOverride(raw: unknown, path: string, ctx: NormalizeCtx): RenderMaterialOverride {
  const s = objectOf(raw, {}, path, ctx);
  const out: RenderMaterialOverride = { ...s };
  // Os opcionais inválidos não podem ficar no resultado por causa do spread do cru.
  delete out.color;
  delete out.gloss;
  delete out.opacity;
  delete out.textureMapping;
  if (s.color !== undefined) {
    if (typeof s.color === 'string' && COLOR_RE.test(s.color)) out.color = s.color.toLowerCase();
    else markInvalid(ctx, `${path}.color`);
  }
  if (s.gloss !== undefined) {
    if (typeof s.gloss === 'number' && Number.isFinite(s.gloss) && s.gloss >= 0 && s.gloss <= 1) out.gloss = s.gloss;
    else markInvalid(ctx, `${path}.gloss`);
  }
  if (s.opacity !== undefined) {
    if (typeof s.opacity === 'number' && Number.isFinite(s.opacity) && s.opacity >= 0 && s.opacity <= 1) out.opacity = s.opacity;
    else markInvalid(ctx, `${path}.opacity`);
  }
  const mapping = normalizeTextureMapping(s.textureMapping, `${path}.textureMapping`, ctx);
  if (mapping !== undefined) out.textureMapping = mapping;
  return out;
}

function normalizeOverrides(raw: unknown, path: string, ctx: NormalizeCtx): Record<Id, RenderMaterialOverride> {
  if (raw === undefined) return {};
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return {};
  }
  const entries: Array<[Id, RenderMaterialOverride]> = [];
  for (const [id, value] of Object.entries(raw)) {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    if (!isObject(value)) {
      markInvalid(ctx, `${path}.${id}`);
      continue;
    }
    entries.push([id, normalizeOverride(value, `${path}.${id}`, ctx)]);
  }
  return Object.fromEntries(entries);
}

/** Normaliza um bloco de versão suportada preservando campos desconhecidos em todos os níveis. */
function normalizeRender(
  raw: Record<string, unknown>,
  p: Pick<Project, 'localizacao'>,
  host: RenderSeedHost,
  ctx: NormalizeCtx,
): ProjectRender {
  const out = {
    ...raw,
    version: RENDER_BLOCK_VERSION,
    atmosphere: normalizeAtmosphere(raw.atmosphere, 'render.atmosphere', ctx, host, p),
    quality: normalizeProjectQuality(raw.quality, 'render.quality', ctx),
    shadows: normalizeShadows(raw.shadows, 'render.shadows', ctx),
    ground: normalizeGround(raw.ground, 'render.ground', ctx),
    output: normalizeOutput(raw.output, 'render.output', ctx),
    materialOverrides: normalizeOverrides(raw.materialOverrides, 'render.materialOverrides', ctx),
  } as ProjectRender;
  // `lens` é opcional: ausente não vira chave `undefined` no bloco efetivo (arquivos antigos ficam
  // sem o campo, e o `settingsHash` projetado não muda).
  const lens = normalizeLens(raw.lens, 'render.lens', ctx);
  if (lens === undefined) delete out.lens;
  else out.lens = lens;
  // `lighting` segue o mesmo critério aditivo da lente (W68): ausente não vira chave no bloco.
  const lighting = normalizeLighting(raw.lighting, 'render.lighting', ctx);
  if (lighting === undefined) delete out.lighting;
  else out.lighting = lighting;
  const textures = normalizeTextures(raw.textures, 'render.textures', ctx);
  if (textures === undefined) delete out.textures;
  else out.textures = textures;
  const photo = normalizePhoto(raw.photo, 'render.photo', ctx);
  if (photo === undefined) delete out.photo;
  else out.photo = photo;
  const views = normalizeSavedViews(raw.views, 'render.views', ctx, host, p);
  if (views === undefined) delete out.views;
  else out.views = views;
  const video = normalizeVideo(raw.video, 'render.video', ctx);
  if (video === undefined) delete out.video;
  else out.video = video;
  return out;
}

const SAVED_VIEW_THUMB_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const SAVED_VIEW_THUMB_MAX = 131_072;

/**
 * Vistas salvas do render (`Project.render.views`, W28-C3 + G-video). Ausente = `undefined` (arquivos antigos
 * não materializam a chave); aceita até 24 slots, preservando `thumb` e `order` opcionais.
 */
function normalizeSavedViews(raw: unknown, path: string, ctx: NormalizeCtx, host: RenderSeedHost, p: Pick<Project, 'localizacao'>): RenderSavedView[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  const porSlot = new Map<number, RenderSavedView>();
  raw.forEach((entrada, indice) => {
    const item = indice === 0 ? path : `${path}[${indice}]`;
    if (!isObject(entrada)) {
      markInvalid(ctx, item);
      return;
    }
    const slot = entrada.slot;
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 1 || slot > RENDER_MAX_SAVED_VIEWS) {
      markInvalid(ctx, `${item}.slot`);
      return;
    }
    const camera = entrada.camera;
    if (!isObject(camera)) {
      markInvalid(ctx, `${item}.camera`);
      return;
    }
    const posicao = (valor: unknown): valor is { x: number; y: number; z: number } =>
      isObject(valor) &&
      typeof valor.x === 'number' && Number.isFinite(valor.x) &&
      typeof valor.y === 'number' && Number.isFinite(valor.y) &&
      typeof valor.z === 'number' && Number.isFinite(valor.z);
    const { position, target, up } = camera;
    const fovY = camera.fovY;
    const orthoHeight = camera.orthoHeight;
    const near = camera.near;
    const far = camera.far;
    if (!posicao(position) || !posicao(target) || !posicao(up)) {
      markInvalid(ctx, `${item}.camera`);
      return;
    }
    if (typeof fovY !== 'number' || !Number.isFinite(fovY) || fovY <= 0 ||
        typeof orthoHeight !== 'number' || !Number.isFinite(orthoHeight) || orthoHeight < 0 ||
        typeof near !== 'number' || !Number.isFinite(near) || near <= 0 ||
        typeof far !== 'number' || !Number.isFinite(far) || far <= near) {
      markInvalid(ctx, `${item}.camera`);
      return;
    }
    const projection = camera.projection === 'orthographic' ? 'orthographic' : camera.projection === 'perspective' ? 'perspective' : null;
    if (!projection) {
      markInvalid(ctx, `${item}.camera.projection`);
      return;
    }
    const extras: Pick<RenderSavedView, 'name' | 'atmosphere' | 'savedAt' | 'thumb' | 'order'> = {};
    if (typeof entrada.name === 'string' && entrada.name.trim() !== '') extras.name = entrada.name.trim().slice(0, 80);
    if (typeof entrada.savedAt === 'string') extras.savedAt = entrada.savedAt;
    if (isObject(entrada.atmosphere)) extras.atmosphere = normalizeAtmosphere(entrada.atmosphere, `${item}.atmosphere`, ctx, host, p);
    if (entrada.thumb !== undefined) {
      if (typeof entrada.thumb === 'string' && entrada.thumb.length <= SAVED_VIEW_THUMB_MAX && SAVED_VIEW_THUMB_RE.test(entrada.thumb)) {
        extras.thumb = entrada.thumb;
      } else {
        markInvalid(ctx, `${item}.thumb`);
      }
    }
    if (entrada.order !== undefined) {
      if (typeof entrada.order === 'number' && Number.isInteger(entrada.order) && entrada.order >= 0 && entrada.order <= 1000) {
        extras.order = entrada.order;
      } else {
        markInvalid(ctx, `${item}.order`);
      }
    }
    porSlot.set(slot, {
      ...extras,
      slot,
      camera: {
        projection,
        position: { x: position.x, y: position.y, z: position.z },
        target: { x: target.x, y: target.y, z: target.z },
        up: { x: up.x, y: up.y, z: up.z },
        fovY,
        orthoHeight,
        near,
        far,
      },
    });
  });
  return [...porSlot.values()].sort((a, b) => {
    const oa = a.order ?? a.slot;
    const ob = b.order ?? b.slot;
    return oa !== ob ? oa - ob : a.slot - b.slot;
  });
}

/**
 * Montagem de vídeo por cenas (`Project.render.video`, `G-video`). Aditivo: ausente em projetos
 * antigos não cria a chave e não altera o `settingsHash`.
 */
function normalizeVideo(raw: unknown, path: string, ctx: NormalizeCtx): RenderVideoSettings | undefined {
  if (raw === undefined) return undefined;
  if (!isObject(raw)) {
    markInvalid(ctx, path);
    return undefined;
  }
  const clipsRaw = raw.clips;
  const clips: RenderVideoClip[] = [];
  if (clipsRaw !== undefined) {
    if (!Array.isArray(clipsRaw)) {
      markInvalid(ctx, `${path}.clips`);
    } else {
      clipsRaw.forEach((entrada, indice) => {
        const cPath = `${path}.clips[${indice}]`;
        if (!isObject(entrada)) {
          markInvalid(ctx, cPath);
          return;
        }
        const slot = intOf(entrada.slot, 1, 1, RENDER_MAX_SAVED_VIEWS, `${cPath}.slot`, ctx);
        const durationS = numOf(
          entrada.durationS,
          RENDER_VIDEO_LIMITS.defaultDurationS,
          RENDER_VIDEO_LIMITS.minDurationS,
          RENDER_VIDEO_LIMITS.maxDurationS,
          `${cPath}.durationS`,
          ctx,
        );
        const transition = enumOf(entrada.transition, RENDER_VIDEO_TRANSITIONS, 'smooth', `${cPath}.transition`, ctx);
        const animateHour = entrada.animateHour === undefined ? undefined : boolOf(entrada.animateHour, false, `${cPath}.animateHour`, ctx);
        clips.push({ slot, durationS, transition, ...(animateHour !== undefined ? { animateHour } : {}) });
      });
    }
  }
  const fps = enumOf(raw.fps, RENDER_VIDEO_FPS, DEFAULT_RENDER_VIDEO.fps, `${path}.fps`, ctx);
  const width = intOf(raw.width, DEFAULT_RENDER_VIDEO.width, RENDER_VIDEO_LIMITS.minSide, RENDER_VIDEO_LIMITS.maxSide, `${path}.width`, ctx);
  const height = intOf(raw.height, DEFAULT_RENDER_VIDEO.height, RENDER_VIDEO_LIMITS.minSide, RENDER_VIDEO_LIMITS.maxSide, `${path}.height`, ctx);
  const quality = enumOf(raw.quality, RENDER_VIDEO_QUALITIES, DEFAULT_RENDER_VIDEO.quality, `${path}.quality`, ctx);
  const samplesPerFrame =
    raw.samplesPerFrame === undefined
      ? DEFAULT_RENDER_VIDEO.samplesPerFrame
      : intOf(
          raw.samplesPerFrame,
          RENDER_VIDEO_LIMITS.defaultSamples,
          RENDER_VIDEO_LIMITS.minSamples,
          RENDER_VIDEO_LIMITS.maxSamples,
          `${path}.samplesPerFrame`,
          ctx,
        );
  const nameRaw = raw.name;
  let name = DEFAULT_RENDER_VIDEO.name;
  if (nameRaw !== undefined) {
    if (typeof nameRaw === 'string' && nameRaw.trim().length > 0 && nameRaw.trim().length <= 80) {
      name = nameRaw.trim();
    } else {
      markInvalid(ctx, `${path}.name`);
    }
  }
  const outVideo: RenderVideoSettings = {
    ...raw,
    clips,
    fps,
    width,
    height,
    quality,
    samplesPerFrame,
    name,
  };
  if (raw.outputFormat !== undefined) {
    outVideo.outputFormat = enumOf(raw.outputFormat, RENDER_VIDEO_OUTPUT_FORMATS, 'mp4', `${path}.outputFormat`, ctx);
  }
  if (raw.hourTrackEnabled !== undefined) {
    outVideo.hourTrackEnabled = boolOf(raw.hourTrackEnabled, true, `${path}.hourTrackEnabled`, ctx);
  }
  if (raw.dofTrackEnabled !== undefined) {
    outVideo.dofTrackEnabled = boolOf(raw.dofTrackEnabled, false, `${path}.dofTrackEnabled`, ctx);
  }
  if (raw.showCameraPath !== undefined) {
    outVideo.showCameraPath = boolOf(raw.showCameraPath, true, `${path}.showCameraPath`, ctx);
  }
  if (raw.keyframes !== undefined) {
    if (!Array.isArray(raw.keyframes)) {
      markInvalid(ctx, `${path}.keyframes`);
      delete outVideo.keyframes;
    } else {
      const kfs: RenderVideoKeyframe[] = [];
      const isVec3 = (v: unknown): v is { x: number; y: number; z: number } =>
        isObject(v) &&
        typeof v.x === 'number' && Number.isFinite(v.x) &&
        typeof v.y === 'number' && Number.isFinite(v.y) &&
        typeof v.z === 'number' && Number.isFinite(v.z);
      raw.keyframes.forEach((entrada, indice) => {
        const kPath = `${path}.keyframes[${indice}]`;
        if (!isObject(entrada)) {
          markInvalid(ctx, kPath);
          return;
        }
        const id = typeof entrada.id === 'string' && entrada.id.trim().length > 0 ? entrada.id.trim().slice(0, 64) : `kf-${indice + 1}`;
        const timeS = numOf(entrada.timeS, indice * 4, 0, 3600, `${kPath}.timeS`, ctx);
        const cam = entrada.camera;
        if (
          !isObject(cam) ||
          !isVec3(cam.position) ||
          !isVec3(cam.target) ||
          !isVec3(cam.up) ||
          typeof cam.fovY !== 'number' || !Number.isFinite(cam.fovY) || cam.fovY <= 0 ||
          typeof cam.near !== 'number' || !Number.isFinite(cam.near) || cam.near <= 0 ||
          typeof cam.far !== 'number' || !Number.isFinite(cam.far) || cam.far <= cam.near
        ) {
          markInvalid(ctx, `${kPath}.camera`);
          return;
        }
        const projection = cam.projection === 'orthographic' ? 'orthographic' : 'perspective';
        const orthoHeight = typeof cam.orthoHeight === 'number' && Number.isFinite(cam.orthoHeight) && cam.orthoHeight >= 0 ? cam.orthoHeight : 0;
        const kf: RenderVideoKeyframe = {
          id,
          timeS,
          camera: {
            projection,
            position: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
            target: { x: cam.target.x, y: cam.target.y, z: cam.target.z },
            up: { x: cam.up.x, y: cam.up.y, z: cam.up.z },
            fovY: cam.fovY,
            orthoHeight,
            near: cam.near,
            far: cam.far,
          },
        };
        if (typeof entrada.name === 'string' && entrada.name.trim().length > 0) kf.name = entrada.name.trim().slice(0, 80);
        if (entrada.sourceSlot !== undefined) {
          kf.sourceSlot = intOf(entrada.sourceSlot, 1, 1, RENDER_MAX_SAVED_VIEWS, `${kPath}.sourceSlot`, ctx);
        }
        if (entrada.easing !== undefined) {
          kf.easing = enumOf(entrada.easing, RENDER_VIDEO_EASINGS, 'ease-in-out', `${kPath}.easing`, ctx);
        }
        if (entrada.transition !== undefined) {
          kf.transition = enumOf(entrada.transition, RENDER_VIDEO_TRANSITIONS, 'smooth', `${kPath}.transition`, ctx);
        }
        if (entrada.hour !== undefined) {
          kf.hour = numOf(entrada.hour, 14, 0, 24, `${kPath}.hour`, ctx);
        }
        if (entrada.date !== undefined) {
          if (typeof entrada.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entrada.date.trim())) {
            const trimmed = entrada.date.trim();
            const [ys, ms, ds] = trimmed.split('-').map(Number);
            const dt = new Date(Date.UTC(ys!, ms! - 1, ds!));
            if (dt.getUTCFullYear() === ys && dt.getUTCMonth() === ms! - 1 && dt.getUTCDate() === ds) {
              kf.date = trimmed;
            } else {
              markInvalid(ctx, `${kPath}.date`);
            }
          } else {
            markInvalid(ctx, `${kPath}.date`);
          }
        }
        if (entrada.focusDistanceM !== undefined) {
          if (
            typeof entrada.focusDistanceM === 'number' &&
            Number.isFinite(entrada.focusDistanceM) &&
            (entrada.focusDistanceM === 0 || (entrada.focusDistanceM >= RENDER_LENS_LIMITS.focusDistanceMin && entrada.focusDistanceM <= RENDER_LENS_LIMITS.focusDistanceMax))
          ) {
            kf.focusDistanceM = entrada.focusDistanceM;
          } else {
            markInvalid(ctx, `${kPath}.focusDistanceM`);
          }
        }
        if (entrada.apertureFStop !== undefined) {
          kf.apertureFStop = numOf(
            entrada.apertureFStop,
            DEFAULT_RENDER_LENS.aperture,
            RENDER_LENS_LIMITS.apertureMin,
            RENDER_LENS_LIMITS.apertureMax,
            `${kPath}.apertureFStop`,
            ctx,
          );
        }
        if (typeof entrada.thumb === 'string' && entrada.thumb.length <= SAVED_VIEW_THUMB_MAX && SAVED_VIEW_THUMB_RE.test(entrada.thumb)) {
          kf.thumb = entrada.thumb;
        }
        kfs.push(kf);
      });
      outVideo.keyframes = kfs.sort((a, b) => a.timeS - b.timeS);
    }
  }
  return outVideo;
}

/** Resultado da normalização de um bloco cru: o bloco efetivo e os caminhos inválidos (para aviso/recusa). */
export interface NormalizedRender {
  render: ProjectRender;
  invalid: string[];
}

/**
 * Normaliza um bloco cru de versão suportada. Preserva os desconhecidos em todos os níveis; campos
 * conhecidos inválidos viram default e entram em `invalid` (a escrita usa a lista para recusar).
 */
export function normalizeRenderBlock(raw: Record<string, unknown>, p: Pick<Project, 'localizacao'>, host: RenderSeedHost = {}): NormalizedRender {
  const ctx: NormalizeCtx = { invalid: [] };
  return { render: normalizeRender(raw, p, host, ctx), invalid: ctx.invalid };
}

/** Situação do bloco no arquivo (`SPEC-PROJETO-RENDER §3.1`). */
export type RenderBlockStatus = 'absent' | 'invalid' | 'newer' | 'ok';

/** Versão declarada do bloco, ou `NaN` quando não é inteiro. Ausente = 1. */
function declaredVersion(raw: Record<string, unknown>): number {
  const v = raw.version;
  if (v === undefined) return RENDER_BLOCK_VERSION;
  return typeof v === 'number' && Number.isInteger(v) ? v : NaN;
}

/** Classifica o bloco cru sem interpretar campos de versão futura. */
export function renderBlockStatus(p: Pick<Project, 'render'>): RenderBlockStatus {
  const raw: unknown = p.render;
  if (raw === undefined) return 'absent';
  if (!isObject(raw)) return 'invalid';
  const v = declaredVersion(raw);
  if (Number.isNaN(v) || v < 1) return 'invalid';
  if (v > SUPPORTED_RENDER_BLOCK_VERSION) return 'newer';
  return 'ok';
}

/**
 * Bloco efetivo para leitura/UI. Ausente, inválido ou de versão futura devolve a semeadura em memória;
 * nunca escreve no projeto. Campos inválidos viram default (o chamador vê a lista em `renderIssues`).
 */
export function renderOf(p: Pick<Project, 'render' | 'localizacao'>, host: RenderSeedHost = {}): ProjectRender {
  if (renderBlockStatus(p) !== 'ok') return seedRender(p, host);
  const raw = p.render as unknown as Record<string, unknown>;
  return normalizeRenderBlock(raw, p, host).render;
}

/**
 * O projeto não gravou latitude **e** longitude válidas do render (W45): a localização efetiva vem
 * (ao menos em parte) da semeadura coerente com o fuso. Bloco ausente/inválido ou atmosfera ausente
 * também conta como não definida. É só leitura para a UI — não grava nada.
 */
export function localizacaoNaoDefinida(p: Pick<Project, 'render'>): boolean {
  if (renderBlockStatus(p) !== 'ok') return true;
  const raw = p.render as unknown as Record<string, unknown>;
  const atmosphere = raw.atmosphere;
  if (!isObject(atmosphere)) return true;
  const valida = (v: unknown, min: number, max: number): boolean =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
  return !(valida(atmosphere.latitude, -90, 90) && valida(atmosphere.longitude, -180, 180));
}

// ─────────────────────────────────────────────────────────────────────────────
// Projeção estrita para o fio (`settings` completo) e hash canônico
// ─────────────────────────────────────────────────────────────────────────────

const projectAtmosphere = (a: RenderAtmosphere): RenderAtmosphere => ({
  timeOfDay: a.timeOfDay,
  date: a.date,
  timeZone: a.timeZone,
  latitude: a.latitude,
  longitude: a.longitude,
  trueNorthOffset: a.trueNorthOffset,
  sun: {
    intensity: a.sun.intensity,
    moonIntensity: a.sun.moonIntensity,
    moonSize: a.sun.moonSize,
    starBrightness: a.sun.starBrightness,
    ...(typeof a.sun.sunSize === 'number' && Math.abs(a.sun.sunSize - 1) > 1e-6 ? { sunSize: a.sun.sunSize } : {}),
  },
  clouds: {
    // Aditivo: `false` fica fora do fio (o Rust também o omite), preservando o hash anterior.
    ...(a.clouds.auto === true ? { auto: true } : {}),
    density: a.clouds.density,
    variety: a.clouds.variety,
    cirrus: a.clouds.cirrus,
    contrails: a.clouds.contrails,
    baseHeight: a.clouds.baseHeight,
    thickness: a.clouds.thickness,
    offsetX: a.clouds.offsetX,
    offsetZ: a.clouds.offsetZ,
    // Aditivos (0.2.9): ausentes ficam fora do fio, preservando o hash anterior.
    ...(a.clouds.style === 'layered' ? { style: 'layered' } : {}),
    ...(typeof a.clouds.altocumulus === 'number' ? { altocumulus: a.clouds.altocumulus } : {}),
    ...(typeof a.clouds.preset === 'string' ? { preset: a.clouds.preset } : {}),
    ...(typeof a.clouds.haze === 'number' ? { haze: a.clouds.haze } : {}),
    ...(typeof a.clouds.skyBoost === 'number' ? { skyBoost: a.clouds.skyBoost } : {}),
    ...(typeof a.clouds.wispiness === 'number' ? { wispiness: a.clouds.wispiness } : {}),
  },
  wind: { strength: a.wind.strength, direction: a.wind.direction },
  fog: { density: a.fog.density, height: a.fog.height, steps: a.fog.steps },
  sky: {
    mode: a.sky.mode,
    updateInterval: a.sky.updateInterval,
    horizonPlate: a.sky.horizonPlate,
    horizonRotation: a.sky.horizonRotation,
    // `hash` é metadado do projeto, não campo do settings de fio.
    skybox: {
      file: a.sky.skybox.file,
      rotation: a.sky.skybox.rotation,
      brightness: a.sky.skybox.brightness,
      sunFromBrightest: a.sky.skybox.sunFromBrightest,
      // Aditivo: só entra no fio quando o fundo é ocultado, para o hash de projetos antigos não mudar.
      ...(a.sky.skybox.showBackground === false ? { showBackground: false as const } : {}),
    },
  },
  exposure: {
    auto: a.exposure.auto,
    // Ficha W52: `auto` é o padrão e `manual` é o legado (`auto: false`); nenhum dos dois entra no
    // fio para o hash antigo continuar igual. Só `interior` é aditivo no canônico.
    ...(a.exposure.mode === 'interior' ? { mode: 'interior' as const } : {}),
    target: a.exposure.target,
    ev: a.exposure.ev,
    adaptationSpeed: a.exposure.adaptationSpeed,
  },
  grade: {
    autoContrast: a.grade.autoContrast,
    saturation: a.grade.saturation,
    colorTemperature: a.grade.colorTemperature,
    colorTemperatureStrength: a.grade.colorTemperatureStrength,
    vignette: a.grade.vignette,
    bloom: a.grade.bloom,
    lensFlare: a.grade.lensFlare,
    chromaticAberration: a.grade.chromaticAberration,
    ...(typeof a.grade.nightLook === 'boolean' ? { nightLook: a.grade.nightLook } : {}),
  },
  // Aditivo: só entra no fio quando o projeto materializa o bloco; ausente mantém o hash antigo.
  ...(a.volumetric !== undefined
    ? { volumetric: { enabled: a.volumetric.enabled, intensity: a.volumetric.intensity } }
    : {}),
});

function sessionQualityOf(session: RenderSessionSettings): { preview: RenderPreviewPreset; temporalAA: boolean; maxFps: RenderMaxFps; previewFog?: false } {
  const q = session.quality ?? {};
  const preview = q.preview ?? DEFAULT_RENDER_SESSION_QUALITY.preview;
  const temporalAA = q.temporalAA ?? DEFAULT_RENDER_SESSION_QUALITY.temporalAA;
  const maxFps = q.maxFps ?? DEFAULT_RENDER_SESSION_QUALITY.maxFps;
  if (!(RENDER_PREVIEW_PRESETS as readonly string[]).includes(preview)) {
    throw new Error(`Sessão de render inválida em "quality.preview": ${String(preview)}.`);
  }
  if (typeof temporalAA !== 'boolean') throw new Error(`Sessão de render inválida em "quality.temporalAA": ${String(temporalAA)}.`);
  if (!(RENDER_MAX_FPS as readonly number[]).includes(maxFps)) {
    throw new Error(`Sessão de render inválida em "quality.maxFps": ${String(maxFps)}.`);
  }
  if (q.previewFog !== undefined && typeof q.previewFog !== 'boolean') {
    throw new Error(`Sessão de render inválida em "quality.previewFog": ${String(q.previewFog)}.`);
  }
  return { preview, temporalAA, maxFps, ...(q.previewFog === false ? { previewFog: false as const } : {}) };
}

/**
 * Projeta `Project.render` + sessão no `settings` canônico do job (`SCHEMAS §1/§1.2`, `SPEC §5.5`).
 *
 * É estrita: bloco de versão futura **não é projetado** (a UI fica somente leitura e a captura bloqueia) e
 * valor inválido de sessão lança em vez de ser ajustado. O resultado contém só campos conhecidos: os
 * desconhecidos do arquivo ficam no bloco cru, nunca no fio.
 */
export function renderSettingsOf(p: Pick<Project, 'render' | 'localizacao'>, session: RenderSessionSettings = {}, host: RenderSeedHost = {}): RenderSettings {
  if (renderBlockStatus(p) === 'newer') {
    throw new Error('Configuração de render de uma versão mais nova: não é possível projetar o settings (somente leitura).');
  }
  const render = renderOf(p, host);
  const sq = sessionQualityOf(session);
  // N2: o fio lê o sol da Localização (uma única fonte), com compatibilidade para o render antigo.
  const sol = solDoProjeto(p, render.atmosphere);
  const norteFio = ((((sol.norteVerdadeiroGraus + 180) % 360) + 360) % 360) - 180;
  const atmosphereFio = projectAtmosphere({
    ...render.atmosphere,
    latitude: sol.latitude,
    longitude: sol.longitude,
    // O fio declara timeZone inteiro; a Localização pode ter fuso fracionário, mas o sun do render usa horas.
    timeZone: Math.round(sol.fusoHoras),
    trueNorthOffset: norteFio === -180 ? 180 : norteFio,
  });
  const settings: RenderSettings = {
    version: RENDER_SETTINGS_VERSION,
    atmosphere: atmosphereFio,
    quality: {
      preview: sq.preview,
      atmosphere: render.quality.atmosphere,
      shadows: render.quality.shadows,
      textures: render.quality.textures,
      capture: render.quality.capture,
      // v1 reserva denoise (`SCHEMAS §1.1`; `Quality::validate` no Rust recusa `true`): nunca vai `true` no fio.
      denoise: false,
      temporalAA: sq.temporalAA,
      maxFps: sq.maxFps,
      // Aditivo: ligada (padrão) fica fora do fio e o hash antigo não muda.
      ...(sq.previewFog === false ? { previewFog: false } : {}),
    },
    shadows: { enabled: render.shadows.enabled, quality: render.shadows.quality, sharpness: render.shadows.sharpness, cloudShadow: render.shadows.cloudShadow },
    ground: { mode: render.ground.mode, color: render.ground.color, roughness: render.ground.roughness },
  };
  // Aditivo (W69): com o efeito desligado o bloco fica fora do fio, e o hash antigo não muda.
  if (render.quality.edges?.enabled === true) {
    settings.quality.edges = { enabled: true, radiusMm: render.quality.edges.radiusMm };
  }
  // Aditivo (G-repouso): no padrão (ligado até `capture`) fica fora do fio e o hash antigo não muda.
  const idle = render.quality.idleRefinement;
  if (idle !== undefined && (idle.enabled !== DEFAULT_RENDER_IDLE_REFINEMENT.enabled || idle.maxLevel !== DEFAULT_RENDER_IDLE_REFINEMENT.maxLevel)) {
    settings.quality.idleRefinement = { enabled: idle.enabled, maxLevel: idle.maxLevel };
  }
  // Aditivo (G-upscale): no padrão (67 %) fica fora do fio e o hash antigo não muda.
  const movingScale = render.quality.movingRenderScale;
  if (movingScale !== undefined && movingScale !== RENDER_MOVING_SCALE_LIMITS.defaultPct) {
    settings.quality.movingRenderScale = movingScale;
  }
  // Aditivo (W76): só entra no fio quando difere do padrão ligado/0,4 — o hash antigo não muda e
  // um reset para o padrão volta a omitir o bloco (mesma imagem).
  const sharpness = render.quality.sharpness;
  if (
    sharpness !== undefined &&
    (sharpness.enabled !== DEFAULT_RENDER_SHARPNESS.enabled || sharpness.strength !== DEFAULT_RENDER_SHARPNESS.strength)
  ) {
    settings.quality.sharpness = { enabled: sharpness.enabled, strength: sharpness.strength };
  }
  // `G-ia-denoise` (0.2.8): a redução de ruído é sempre ligada; o fio nunca leva `aiDenoise: false`
  // (ausente = ligada, e o hash antigo não muda).
  // Aditivo: sem `lens` no projeto o objeto não entra no fio — o `settingsHash` antigo não muda.
  if (render.lens !== undefined) {
    settings.lens = {
      dofEnabled: render.lens.dofEnabled,
      focusDistance: render.lens.focusDistance,
      aperture: render.lens.aperture,
      motionBlur: render.lens.motionBlur,
    };
  }
  // W68: mesmo critério da lente — ausente não entra no fio/hash.
  if (render.lighting !== undefined) {
    settings.lighting = {
      artificialIntensity: render.lighting.artificialIntensity,
      artificialEnabled: render.lighting.artificialEnabled,
      giIntensity: render.lighting.giIntensity,
      skyIntensity: render.lighting.skyIntensity,
      sunIntensity: render.lighting.sunIntensity,
      ...(render.lighting.lampBrightness !== undefined ? { lampBrightness: render.lighting.lampBrightness } : {}),
      ...(render.lighting.lampHalo !== undefined ? { lampHalo: render.lighting.lampHalo } : {}),
    };
  }
  // Aditivo: sem `textures` no projeto o objeto não entra no fio — o `settingsHash` antigo não muda.
  if (render.textures !== undefined) {
    settings.textures = {
      normalStrength: render.textures.normalStrength,
      antiTiling: render.textures.antiTiling,
    };
  }
  // Aditivo (`G-foto`): sem `photo` no projeto o objeto não entra no fio — o `settingsHash` antigo não muda.
  if (render.photo !== undefined) {
    settings.photo = {
      localTonemap: render.photo.localTonemap,
      autoWhiteBalance: render.photo.autoWhiteBalance,
      toneCurve: render.photo.toneCurve,
      colorLook: render.photo.colorLook,
      colorLookStrength: render.photo.colorLookStrength,
      filmGrain: render.photo.filmGrain,
      lensFlare: render.photo.lensFlare,
      chromaticAberration: render.photo.chromaticAberration,
    };
  }
  return settings;
}

/**
 * JSON canônico: chaves ordenadas, `-0` → `0`, só números finitos. É a forma que o hash cobre
 * (`CONTRATO-CENA §5.4`); string exata para comparar com o lado Rust.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new Error('JSON canônico não aceita NaN/Infinity.');
      return Object.is(value, -0) ? '0' : JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
    }
    default:
      throw new Error(`JSON canônico não aceita ${typeof value}.`);
  }
}

/** `settingsHash` = `blake3:<64 hex>` do JSON canônico do settings projetado. */
export function renderSettingsHash(settings: RenderSettings): string {
  return `blake3:${blake3OfText(canonicalJson(settings))}`;
}

/** Atalho: projeta e calcula o hash na mesma chamada (puro; não toca no projeto). */
export function renderSettingsHashOf(p: Pick<Project, 'render' | 'localizacao'>, session: RenderSessionSettings = {}, host: RenderSeedHost = {}): string {
  return renderSettingsHash(renderSettingsOf(p, session, host));
}

// ─────────────────────────────────────────────────────────────────────────────
// Validação tolerante do arquivo (`render-*` em `validateProject`)
// ─────────────────────────────────────────────────────────────────────────────

const renderIssue = (code: string, message: string): ValidationIssue => ({ severity: 'warning', code, message });

export function hasTerrain(p: Pick<Project, 'elements'>): boolean {
  return Object.values(p.elements).some((e) => e?.kind === 'terrain');
}

/**
 * Problemas do bloco `Project.render` (leitura tolerante): o projeto abre sempre; cada campo inválido vira
 * o default com um aviso e **nunca** é aproximado do limite. Ausente = sem problemas.
 */
export function renderIssues(p: Pick<Project, 'render' | 'localizacao' | 'elements' | 'materials'>, host: RenderSeedHost = {}): ValidationIssue[] {
  const status = renderBlockStatus(p);
  if (status === 'absent') return [];
  if (status === 'invalid') {
    const raw = p.render as unknown;
    if (!isObject(raw)) {
      return [renderIssue('render-block-invalid', 'A configuração de render não é um objeto válido; o padrão será usado em memória.')];
    }
    return [renderIssue('render-version-invalid', 'A versão da configuração de render é inválida; o padrão será usado em memória.')];
  }
  if (status === 'newer') {
    return [renderIssue('render-version-newer', 'A configuração de render é de uma versão mais nova; ela foi preservada e não será interpretada.')];
  }
  const raw = p.render as unknown as Record<string, unknown>;
  const normalized = normalizeRenderBlock(raw, p, host);
  const out: ValidationIssue[] = normalized.invalid.map((path) =>
    renderIssue('render-field-invalid', `Configuração de render inválida em "${path}"; foi usado o padrão.`),
  );
  // `SPEC §5.2`/T-R18: acima do limite do host o valor é **mantido** (sem clamp); o job recusa.
  const limits = host.limits ?? RENDER_DESKTOP_LIMITS;
  const { width, height, formats } = normalized.render.output;
  const overSide = width > limits.maxSide || height > limits.maxSide;
  const overPixels = width * height > limits.maxMegapixels * 1_000_000;
  if (overSide || overPixels) {
    out.push(
      renderIssue(
        'render-output-limit',
        `A saída ${width}×${height} excede o limite deste host (${limits.maxSide} px/lado, ${limits.maxMegapixels} MP); o valor foi mantido e o job será recusado.`,
      ),
    );
  }
  const supported = limits.formats ?? RENDER_FORMATS;
  const unsupported = formats.filter((format) => !supported.includes(format));
  if (unsupported.length > 0) {
    out.push(
      renderIssue(
        'render-output-unsupported',
        `O host não aceita o(s) formato(s) ${unsupported.join(', ')}; o valor foi mantido e o job será recusado.`,
      ),
    );
  }
  if (normalized.render.ground.mode === 'project' && !hasTerrain(p)) {
    out.push(renderIssue('render-ground-no-terrain', 'O terreno está em "project", mas o projeto não tem terreno; o render usará um plano.'));
  }
  for (const id of Object.keys(normalized.render.materialOverrides)) {
    if (!p.materials[id]) out.push(renderIssue('render-override-orphan', `Há uma substituição de material para "${id}", que não existe no projeto; ela foi mantida.`));
  }
  // N2: a Localização é a fonte única; se o render guardou outro local/norte, o valor do render foi unificado.
  const l = p.localizacao;
  const rawAtmosfera = isObject(p.render) ? p.render.atmosphere : undefined;
  if (
    isObject(rawAtmosfera) &&
    typeof l?.latitude === 'number' && Number.isFinite(l.latitude) &&
    typeof l.longitude === 'number' && Number.isFinite(l.longitude)
  ) {
    const norteLocal = (l.norteVerdadeiro * 180) / Math.PI;
    const divergeNumero = (v: unknown, alvo: number): boolean =>
      typeof v === 'number' && Number.isFinite(v) && Math.abs(v - alvo) > 1e-6;
    const divergiu =
      divergeNumero(rawAtmosfera.latitude, l.latitude) ||
      divergeNumero(rawAtmosfera.longitude, l.longitude) ||
      divergeNumero(rawAtmosfera.trueNorthOffset, norteLocal);
    if (divergiu) {
      out.push(renderIssue('render-localizacao-unificada', 'O norte/local do render foi unificado com o da Localização.'));
    }
  }
  return out;
}
