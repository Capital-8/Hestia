/**
 * Regras de valor da Saída (F1.15; `UI §7.11`, `SCHEMAS §2.3`) — puras e sem DOM.
 *
 * Nenhuma função aqui arredonda, limita ou “corrige” um valor: quando o número não serve, devolve a
 * mensagem de erro e quem chama **não aplica** (`T-V1-009`). As opções refletem só o que o host
 * anunciou; o que não foi anunciado fica desabilitado com motivo (`T-V1-051`).
 */

import { fmtNum, t, useI18n, type Dict, type Lang } from '../../../editor/i18n.ts';
import {
  RENDER_FORMATS,
  RENDER_SAMPLES,
  type RenderFormat,
  type RenderHostLimits,
  type RenderOutputDefaults,
  type RenderQualityPreset,
  type RenderSamples,
} from '@hestia/model';
import { dataCivilValida } from './sunPosition.ts';

/** Menor lado aceito pelo schema (`SCHEMAS §2.3`). */
export const MIN_OUTPUT_SIDE = 320;
/** Acima disto a UI avisa, mas ainda aplica (aviso amarelo de `UI §7.11`). */
export const WARN_MEGAPIXELS = 32;
/** Amostras habilitadas na F1: auto, 32 e 64. */
export const SAMPLES_F1: readonly RenderSamples[] = [0, 32, 64];

/**
 * Faixas dos campos de Sol e localização (W10a; `UI §7.4`/`§7.5`). São os mesmos limites do schema e
 * do protocolo: fora deles o campo recusa o valor, sem clamp.
 */
export const SUN_LIMITS = {
  timeOfDayMin: 0,
  timeOfDayMax: 24,
  timeOfDayStep: 0.25,
  timeZoneMin: -12,
  timeZoneMax: 14,
  timeZoneStep: 0.5,
  latitudeMin: -90,
  latitudeMax: 90,
  coordinateStep: 0.1,
  longitudeMin: -180,
  longitudeMax: 180,
  northMin: -180,
  northMax: 180,
  northStep: 1,
  intensityMin: 0,
  intensityMax: 2,
  intensityStep: 0.05,
} as const;

/**
 * Faixas dos controles de grade da seção Câmera (W16b; `UI §7.9`): bloom em [0,1], temperatura de cor
 * em kelvin (2000…12000, referência 6500) e força da mistura em [0,1] — os mesmos limites do schema.
 */
export const GRADE_LIMITS = {
  bloomMin: 0,
  bloomMax: 1,
  bloomStep: 0.05,
  temperatureMin: 2000,
  temperatureMax: 12000,
  temperatureStep: 100,
  temperatureStrengthMin: 0,
  temperatureStrengthMax: 1,
  temperatureStrengthStep: 0.05,
} as const;

/**
 * Faixas da seção Céu e atmosfera (W20b; `SPEC-ATMOSFERA-V2 §7.1`/`§7.2`). São os mesmos limites da
 * normalização do schema (`renderSettings.ts`: `normalizeClouds`/`normalizeWind`/`normalizeFog`/
 * `normalizeSun`), que não exporta as faixas — o painel as declara aqui, uma única vez, e o teste prova
 * os valores literais.
 */
export const SKY_LIMITS = {
  cloudDensityMin: 0,
  cloudDensityMax: 1,
  cloudVarietyMin: 0,
  cloudVarietyMax: 1,
  cloudCirrusMin: 0,
  cloudCirrusMax: 1,
  cloudBaseHeightMin: 200,
  cloudBaseHeightMax: 5000,
  cloudBaseHeightStep: 50,
  cloudThicknessMin: 100,
  cloudThicknessMax: 3000,
  cloudThicknessStep: 50,
  cloudOffsetMin: -20000,
  cloudOffsetMax: 20000,
  cloudOffsetStep: 100,
  windStrengthMin: 0,
  windStrengthMax: 1,
  windDirectionMin: 0,
  windDirectionMax: 360,
  windDirectionStep: 1,
  fogDensityMin: 0,
  fogDensityMax: 1,
  fogHeightMin: 1,
  fogHeightMax: 500,
  fogHeightStep: 1,
  /** `0` = auto (`RenderFogSettings.steps`); fora disso só 8…96. */
  fogStepsAuto: 0,
  fogStepsMin: 8,
  fogStepsMax: 96,
  fogStepsStep: 8,
  moonIntensityMin: 0,
  moonIntensityMax: 2,
  moonSizeMin: 0.5,
  moonSizeMax: 5,
  moonSizeStep: 0.1,
  starBrightnessMin: 0,
  starBrightnessMax: 3,
} as const;

/**
 * Faixas da lente na seção Câmera (`SPEC-POST-AA-LENTE §3/§4`): foco em metros `0,1…1000`
 * (`0` = autofoco é escrito só pelo renderer), abertura `f/1…f/32` e motion blur `0…1`.
 */
export const LENS_LIMITS = {
  focusDistanceMin: 0.1,
  focusDistanceMax: 1000,
  focusDistanceStep: 0.1,
  apertureMin: 1,
  apertureMax: 32,
  apertureStep: 0.1,
  motionBlurMin: 0,
  motionBlurMax: 1,
  motionBlurStep: 0.05,
} as const;

export type Severity = 'error' | 'warning';

export interface LimitMessage {
  level: Severity;
  message: string;
}

export interface Choice<T> {
  value: T;
  label: string;
  disabled: boolean;
  reason?: string;
}

/** Idioma ativo da UI (as regras de valor são puras, mas produzem texto traduzido). */
const langOf = (): Lang => useI18n.getState().lang;

/** Passos da névoa: `0` (auto) ou inteiro de 8 a 96 — recusa sem corrigir (`SPEC-ATMOSFERA-V2 §7.2`). */
export function fogStepsProblem(value: number): string | null {
  if (value === SKY_LIMITS.fogStepsAuto) return null;
  if (Number.isInteger(value) && value >= SKY_LIMITS.fogStepsMin && value <= SKY_LIMITS.fogStepsMax) return null;
  return t(langOf(), 'render.sky.fog.steps.error');
}

/** Megapixels com uma casa, no idioma da UI (`units-ok`: formatação centralizada em `fmtNum`). */
const mega = (width: number, height: number): string => fmtNum((width * height) / 1_000_000, 1, langOf());

/** Problema de tamanho do par largura×altura: nunca ajusta o valor, só explica a recusa. */
export function outputProblem(size: { width: number; height: number }, limits: RenderHostLimits): LimitMessage | null {
  const { width, height } = size;
  const lang = langOf();
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_OUTPUT_SIDE || height < MIN_OUTPUT_SIDE) {
    return { level: 'error', message: t(lang, 'render.output.error.sides', { min: MIN_OUTPUT_SIDE }) };
  }
  if (width > limits.maxSide || height > limits.maxSide) {
    return {
      level: 'error',
      message: t(lang, 'render.output.error.maxSide', { max: limits.maxSide }),
    };
  }
  const pixels = width * height;
  if (pixels > limits.maxMegapixels * 1_000_000) {
    return {
      level: 'error',
      message: t(lang, 'render.output.error.maxMp', { width, height, max: limits.maxMegapixels }),
    };
  }
  if (pixels > WARN_MEGAPIXELS * 1_000_000) {
    return {
      level: 'warning',
      message: t(lang, 'render.output.warn.mp', { width, height, mega: mega(width, height), warn: WARN_MEGAPIXELS }),
    };
  }
  return null;
}

/** Erro de um lado isolado (o par é conferido por `outputProblem`); a mensagem é por chave, sem concatenar frases. */
export function sideProblem(value: number, label: 'largura' | 'altura', limits: RenderHostLimits): string | null {
  const lang = langOf();
  if (!Number.isInteger(value)) return t(lang, label === 'largura' ? 'render.error.width.integer' : 'render.error.height.integer');
  if (value < MIN_OUTPUT_SIDE) {
    return t(lang, label === 'largura' ? 'render.error.width.min' : 'render.error.height.min', { min: MIN_OUTPUT_SIDE });
  }
  if (value > limits.maxSide) {
    return t(lang, label === 'largura' ? 'render.error.width.max' : 'render.error.height.max', { max: limits.maxSide });
  }
  return null;
}

/** Lê o texto de um lado da saída como inteiro positivo; `null` = inválido (sem arredondar). */
export function parseOutputSide(text: string): number | null {
  const clean = text.trim();
  if (!/^\d+$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isSafeInteger(n) ? n : null;
}

/** Lê um decimal (aceita vírgula ou ponto); `null` = inválido (sem arredondar). */
export function parseDecimal(text: string): number | null {
  const clean = text.trim();
  if (!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(clean)) return null;
  const n = Number(clean.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export interface DecimalParseResult {
  /** Valor válido para commit; `null` quando o texto é inválido ou está fora da faixa. */
  value: number | null;
  error: string | null;
}

const decimalsOf = (n: number): number => {
  const text = String(n);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
};

const decimalLabel = (value: number): string => fmtNum(value, decimalsOf(value), langOf());

/** Texto → valor + erro, sem clamp: fora da faixa devolve `value: null` (nunca aproxima). */
export function decimalProblem(
  text: string,
  min: number | undefined,
  max: number | undefined,
  label: string,
  validate?: (value: number) => string | null,
): DecimalParseResult {
  const lang = langOf();
  const value = parseDecimal(text);
  if (value === null) return { value: null, error: t(lang, 'render.error.decimal') };
  if (min !== undefined && value < min) return { value: null, error: t(lang, 'render.error.decimal.min', { label, min: decimalLabel(min) }) };
  if (max !== undefined && value > max) return { value: null, error: t(lang, 'render.error.decimal.max', { label, max: decimalLabel(max) }) };
  const custom = validate?.(value) ?? null;
  if (custom) return { value: null, error: custom };
  return { value, error: null };
}

/** Cor sRGB no formato `#rrggbb` (`SCHEMAS §1.1`); o `#` é obrigatório. */
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function colorProblem(value: string): string | null {
  return COLOR_RE.test(value.trim()) ? null : t(langOf(), 'render.error.color');
}

/** Data civil `AAAA-MM-DD` existente (W10a; `UI §7.4`); recusa sem corrigir. */
export function dateProblem(value: string): string | null {
  return dataCivilValida(value) ? null : t(langOf(), 'render.sun.date.error');
}

/** Pelo menos um formato (`UI §7.11`). */
export function formatProblem(formats: readonly RenderFormat[]): string | null {
  return formats.length === 0 ? t(langOf(), 'render.error.format') : null;
}

/** Liga/desliga um formato mantendo a ordem canônica. */
export function toggleFormat(formats: readonly RenderFormat[], format: RenderFormat): RenderFormat[] {
  const next = formats.includes(format) ? formats.filter((f) => f !== format) : [...formats, format];
  return RENDER_FORMATS.filter((f) => next.includes(f));
}

/** Formatos que a F1 produz: o card limita a Saída a PNG; EXR entra na F4 (não prometer feature futura). */
export const F1_FORMATS: readonly RenderFormat[] = ['png'];

/** Fase em que cada formato fora do escopo atual entra (motivo mostrado ao usuário). */
const FORMAT_PHASE: Partial<Record<RenderFormat, string>> = { exr: 'F4' };

/**
 * Fonte única dos formatos: `capabilities.formats` ∩ `limits.formats` ∩ formatos da fase. Sem anúncio
 * explícito o host aceita todos, mas a fase ainda restringe a PNG na F1 (A2/M2).
 */
export function announcedFormats(
  capabilities: { formats?: readonly RenderFormat[]; limits: Pick<RenderHostLimits, 'formats'> },
  phaseFormats: readonly RenderFormat[] = F1_FORMATS,
): RenderFormat[] {
  const lists = [capabilities.formats, capabilities.limits.formats].filter(
    (list): list is readonly RenderFormat[] => list !== undefined,
  );
  return RENDER_FORMATS.filter((format) => phaseFormats.includes(format) && lists.every((list) => list.includes(format)));
}

/** Formatos exibidos/aplicados: os anunciados que o projeto já usa; sem nenhum, todos os anunciados. */
export function visibleFormats(formats: readonly RenderFormat[], announced: readonly RenderFormat[]): RenderFormat[] {
  const kept = formats.filter((format) => announced.includes(format));
  return kept.length > 0 ? kept : [...announced];
}

/** Reset de formatos: o conjunto anunciado, nunca o default do schema (que inclui EXR). */
export function resetFormats(announced: readonly RenderFormat[]): RenderFormat[] {
  return RENDER_FORMATS.filter((format) => announced.includes(format));
}

/** Formatos anunciados pelo host; os demais ficam desabilitados com motivo/fase (`T-V1-051`). */
export function formatOptions(announced: readonly RenderFormat[] = RENDER_FORMATS): Array<Choice<RenderFormat>> {
  const lang = langOf();
  return RENDER_FORMATS.map((format) => {
    if (announced.includes(format)) return { value: format, label: format.toUpperCase(), disabled: false };
    const phase = FORMAT_PHASE[format];
    return {
      value: format,
      label: format.toUpperCase(),
      disabled: true,
      reason: phase
        ? t(lang, 'render.format.phase', { format: format.toUpperCase(), phase })
        : t(lang, 'render.format.notAnnounced', { format: format.toUpperCase() }),
    };
  });
}

/** Amostras da F1 habilitadas; 128/256 aparecem, mas desabilitadas com a fase (`T-V1-051`). */
export function sampleOptions(announced: readonly RenderSamples[] = SAMPLES_F1): Array<Choice<RenderSamples>> {
  const lang = langOf();
  return RENDER_SAMPLES.map((samples) => {
    const label = samples === 0 ? 'Auto' : String(samples);
    if (announced.includes(samples)) return { value: samples, label, disabled: false };
    return samples === 0 || samples === 32 || samples === 64
      ? { value: samples, label, disabled: true, reason: t(lang, 'render.samples.notAnnounced') }
      : { value: samples, label, disabled: true, reason: t(lang, 'render.samples.phase') };
  });
}

export type ResolutionPreset = 'hd' | 'qhd' | '4k' | 'custom';

export const RESOLUTIONS: ReadonlyArray<{ value: Exclude<ResolutionPreset, 'custom'>; label: string; width: number; height: number }> = [
  { value: 'hd', label: 'HD · 1920×1080', width: 1920, height: 1080 },
  { value: 'qhd', label: 'QHD · 2560×1440', width: 2560, height: 1440 },
  { value: '4k', label: '4K · 3840×2160', width: 3840, height: 2160 },
];

export function resolutionPresetOf(width: number, height: number): ResolutionPreset {
  return RESOLUTIONS.find((r) => r.width === width && r.height === height)?.value ?? 'custom';
}

const mdc = (a: number, b: number): number => (b === 0 ? a : mdc(b, a % b));

/** Chaves i18n do preset de captura no resumo (`UI §7.11`; o valor cru é inglês). */
const CAPTURE_KEYS: Record<RenderQualityPreset, keyof Dict> = {
  draft: 'render.level.draft',
  medium: 'render.level.medium',
  high: 'render.level.high',
  ultra: 'render.level.ultra',
  capture: 'render.level.capture',
};

/** Resumo abaixo dos campos com o preset efetivo (`UI §7.11`). */
export function outputSummary(output: RenderOutputDefaults, capture: RenderQualityPreset): string {
  const lang = langOf();
  const divisor = mdc(output.width, output.height) || 1;
  const aspect = `${output.width / divisor}:${output.height / divisor}`;
  const formats = output.formats.map((f) => f.toUpperCase()).join(' + ') || '—';
  const samples = output.samples === 0 ? 'auto' : t(lang, 'render.output.summary.samples', { n: output.samples });
  return t(lang, 'render.output.summary', {
    width: output.width,
    height: output.height,
    aspect,
    preset: t(lang, CAPTURE_KEYS[capture]),
    formats,
    samples,
    mp: mega(output.width, output.height),
  });
}
