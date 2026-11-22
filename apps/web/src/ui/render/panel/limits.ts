/**
 * Regras de valor da Saída (F1.15; `UI §7.11`, `SCHEMAS §2.3`) — puras e sem DOM.
 *
 * Nenhuma função aqui arredonda, limita ou “corrige” um valor: quando o número não serve, devolve a
 * mensagem de erro e quem chama **não aplica** (`T-V1-009`). As opções refletem só o que o host
 * anunciou; o que não foi anunciado fica desabilitado com motivo (`T-V1-051`).
 */

import { fmtNum, useI18n } from '../../../editor/i18n.ts';
import {
  RENDER_FORMATS,
  RENDER_SAMPLES,
  type RenderFormat,
  type RenderHostLimits,
  type RenderOutputDefaults,
  type RenderQualityPreset,
  type RenderSamples,
} from '@hestia/model';

/** Menor lado aceito pelo schema (`SCHEMAS §2.3`). */
export const MIN_OUTPUT_SIDE = 320;
/** Acima disto a UI avisa, mas ainda aplica (aviso amarelo de `UI §7.11`). */
export const WARN_MEGAPIXELS = 32;
/** Amostras habilitadas na F1: auto, 32 e 64. */
export const SAMPLES_F1: readonly RenderSamples[] = [0, 32, 64];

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

/** Megapixels com uma casa, no idioma da UI (`units-ok`: formatação centralizada em `fmtNum`). */
const mega = (width: number, height: number): string => fmtNum((width * height) / 1_000_000, 1, useI18n.getState().lang);

/** Problema de tamanho do par largura×altura: nunca ajusta o valor, só explica a recusa. */
export function outputProblem(size: { width: number; height: number }, limits: RenderHostLimits): LimitMessage | null {
  const { width, height } = size;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < MIN_OUTPUT_SIDE || height < MIN_OUTPUT_SIDE) {
    return { level: 'error', message: `A resolução precisa ter lados inteiros a partir de ${MIN_OUTPUT_SIDE} px.` };
  }
  if (width > limits.maxSide || height > limits.maxSide) {
    return {
      level: 'error',
      message: `Este host limita ${limits.maxSide} px por lado. O valor não foi ajustado; reduza para continuar.`,
    };
  }
  const pixels = width * height;
  if (pixels > limits.maxMegapixels * 1_000_000) {
    return {
      level: 'error',
      message: `${width}×${height} passa de ${limits.maxMegapixels} MP deste host. O valor não foi ajustado; reduza para continuar.`,
    };
  }
  if (pixels > WARN_MEGAPIXELS * 1_000_000) {
    return { level: 'warning', message: `${width}×${height} usa ${mega(width, height)} MP; acima de ${WARN_MEGAPIXELS} MP o still demora mais.` };
  }
  return null;
}

/** Erro de um lado isolado (o par é conferido por `outputProblem`). */
export function sideProblem(value: number, label: 'largura' | 'altura', limits: RenderHostLimits): string | null {
  if (!Number.isInteger(value)) return `A ${label} precisa ser um número inteiro.`;
  if (value < MIN_OUTPUT_SIDE) return `A ${label} mínima é ${MIN_OUTPUT_SIDE} px.`;
  if (value > limits.maxSide) return `Este host limita ${limits.maxSide} px de ${label}; o valor não foi ajustado.`;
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

const decimalLabel = (value: number): string => String(value).replace('.', ',');

/** Texto → valor + erro, sem clamp: fora da faixa devolve `value: null` (nunca aproxima). */
export function decimalProblem(
  text: string,
  min: number | undefined,
  max: number | undefined,
  label: string,
  validate?: (value: number) => string | null,
): DecimalParseResult {
  const value = parseDecimal(text);
  if (value === null) return { value: null, error: 'Informe um número.' };
  if (min !== undefined && value < min) return { value: null, error: `${label}: o valor mínimo é ${decimalLabel(min)}.` };
  if (max !== undefined && value > max) return { value: null, error: `${label}: o valor máximo é ${decimalLabel(max)}.` };
  const custom = validate?.(value) ?? null;
  if (custom) return { value: null, error: custom };
  return { value, error: null };
}

/** Cor sRGB no formato `#rrggbb` (`SCHEMAS §1.1`); o `#` é obrigatório. */
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function colorProblem(value: string): string | null {
  return COLOR_RE.test(value.trim()) ? null : 'Informe a cor no formato #rrggbb (ex.: #9d9c96).';
}

/** Pelo menos um formato (`UI §7.11`). */
export function formatProblem(formats: readonly RenderFormat[]): string | null {
  return formats.length === 0 ? 'Escolha pelo menos um formato.' : null;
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
  return RENDER_FORMATS.map((format) => {
    if (announced.includes(format)) return { value: format, label: format.toUpperCase(), disabled: false };
    const phase = FORMAT_PHASE[format];
    return {
      value: format,
      label: format.toUpperCase(),
      disabled: true,
      reason: phase
        ? `${format.toUpperCase()} — ${phase}: formato ainda não produzido nesta fase.`
        : `${format.toUpperCase()} não é anunciado por este host.`,
    };
  });
}

/** Amostras da F1 habilitadas; 128/256 aparecem, mas desabilitadas com a fase (`T-V1-051`). */
export function sampleOptions(announced: readonly RenderSamples[] = SAMPLES_F1): Array<Choice<RenderSamples>> {
  return RENDER_SAMPLES.map((samples) => {
    const label = samples === 0 ? 'Auto' : String(samples);
    if (announced.includes(samples)) return { value: samples, label, disabled: false };
    return samples === 0 || samples === 32 || samples === 64
      ? { value: samples, label, disabled: true, reason: 'Amostra não anunciada por este host.' }
      : { value: samples, label, disabled: true, reason: 'Amostras altas — F4.' };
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

/** Rótulos PT do preset de captura no resumo (`UI §7.11`; o valor cru é inglês). */
const CAPTURE_LABELS: Record<RenderQualityPreset, string> = {
  draft: 'Rascunho',
  medium: 'Média',
  high: 'Alta',
  ultra: 'Ultra',
  capture: 'Captura',
};

/** Resumo abaixo dos campos com o preset efetivo (`UI §7.11`). */
export function outputSummary(output: RenderOutputDefaults, capture: RenderQualityPreset): string {
  const divisor = mdc(output.width, output.height) || 1;
  const aspect = `${output.width / divisor}:${output.height / divisor}`;
  const formats = output.formats.map((f) => f.toUpperCase()).join(' + ') || '—';
  const samples = output.samples === 0 ? 'auto' : `${output.samples} amostras`;
  return `${output.width}×${output.height} · ${aspect} · ${CAPTURE_LABELS[capture]} · ${formats} · ${samples} · ${mega(output.width, output.height)} MP`;
}
