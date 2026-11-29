/**
 * Seção Saída do painel Render (F1.15; `UI §7.11`).
 *
 * Só o mínimo da F1: resolução, formatos, amostras 32/64, alpha e pasta. Valores são conferidos contra
 * os limites **anunciados** pelo host (`SCHEMAS §2.3`) e recusados com erro abaixo do campo — nunca
 * aproximados. Formato/amostra não anunciados aparecem desabilitados com motivo (`T-V1-051`). A escrita
 * é um patch de `Project.render` (`setRender`, F1.16); a seção não envia nada por conta própria.
 */

import { memo, useState, type ReactElement } from 'react';
import { t, useI18n, useT } from '../../../editor/i18n.ts';
import {
  DEFAULT_RENDER_OUTPUT,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderFormat,
  type RenderHostLimits,
  type RenderOutputDefaults,
  type RenderQualityPreset,
} from '@hestia/model';
import { FormatsField, NumberField, SelectField, TextField, ToggleField, DisabledRow } from './fields.tsx';
import {
  RESOLUTIONS,
  SAMPLES_LIMITS,
  announcedFormats,
  formatOptions,
  formatProblem,
  outputProblem,
  outputSummary,
  resetFormats,
  resolutionPresetOf,
  samplesProblem,
  sideProblem,
  visibleFormats,
  type Choice,
} from './limits.ts';

/** O que o `welcome`/capacidades garante nesta máquina (`T-V1-050`/`T-V1-051`). */
export interface RenderPanelCapabilities {
  limits: RenderHostLimits;
  /** Formatos aceitos; ausente = todos os da v1. */
  formats?: readonly RenderFormat[];
  /** `false` no web: `output.dir` fica desabilitado com motivo. */
  outputDir: boolean;
}

export interface OutputSectionProps {
  output: RenderOutputDefaults;
  capture: RenderQualityPreset;
  capabilities: RenderPanelCapabilities;
  advanced: boolean;
  /** `true` quando Intel OIDN está instalado (`G-ia-denoise`). */
  aiDenoiseInstalled?: boolean;
  /** Abre `Configurações › Componentes opcionais` quando o OIDN ainda não está instalado. */
  onOpenOptionalComponents?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
  /** Reset de um campo: um patch com o padrão, um passo de desfazer. */
  onResetField?: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
}

/** Caminho de pasta de saída: absoluto (`SCHEMAS §2.3`); vazio remove a chave e deixa o host decidir. */
export function outputDirProblem(value: string): string | null {
  if (value === '') return null;
  return /^(?:\/|[A-Za-z]:[\\/])/.test(value) ? null : t(useI18n.getState().lang, 'render.output.dir.error');
}

/** Presets de resolução + opção personalizada (rótulo i18n; os presets são invariantes). */
const resolutionChoices = (): Array<Choice<string>> => [
  ...RESOLUTIONS.map((resolution) => ({ value: resolution.value as string, label: resolution.label, disabled: false })),
  { value: 'custom', label: t(useI18n.getState().lang, 'render.output.resolution.custom'), disabled: false },
];

export const OutputSection = memo(function OutputSection(props: OutputSectionProps): ReactElement {
  const { output, capture, capabilities, advanced, aiDenoiseInstalled, onOpenOptionalComponents, disabled, disabledReason, onCommit, onPreview, onResetField } = props;
  const { t: tr } = useT();
  const [formatsError, setFormatsError] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const limits = capabilities.limits;
  const preset = resolutionPresetOf(output.width, output.height);
  const resolutionValue = custom || preset === 'custom' ? 'custom' : preset;
  const sizeProblem = outputProblem(output, limits);
  // Fonte única de formatos (A2/M2): interseção das capacidades com os limites e com a fase.
  const announced = announcedFormats(capabilities);
  const formats = visibleFormats(output.formats, announced);
  const sideInvalid = sizeProblem?.level === 'error';

  const pairProblem = (width: number, height: number): string | null => {
    const problem = outputProblem({ width, height }, limits);
    return problem?.level === 'error' ? problem.message : null;
  };

  const commitSize = (width: number, height: number, label: string): void => {
    setCustom(false);
    onCommit({ output: { width, height } }, label);
  };

  const commitFormats = (formats: RenderFormat[]): void => {
    if (formats.length === 0) {
      setFormatsError(formatProblem(formats));
      return;
    }
    setFormatsError(null);
    onCommit({ output: { formats } }, 'render.undo.outputFormats');
  };

  return (
    <div className="rp-fields">
      <SelectField
        id="rp-resolution"
        label={tr('render.output.resolution')}
        scope="project"
        value={resolutionValue}
        options={resolutionChoices()}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(value) => {
          if (value === 'custom') {
            setCustom(true);
            return;
          }
          const resolution = RESOLUTIONS.find((r) => r.value === value);
          if (resolution) commitSize(resolution.width, resolution.height, tr('render.undo.resolution', { label: resolution.label }));
        }}
        onReset={
          onResetField
            ? () => onResetField({ output: { width: DEFAULT_RENDER_OUTPUT.width, height: DEFAULT_RENDER_OUTPUT.height } }, 'render.undo.resetResolution')
            : undefined
        }
      />
      <div className="rp-pair">
        <NumberField
          id="rp-width"
          label={tr('render.output.width')}
          scope="project"
          unit="px"
          min={320}
          max={limits.maxSide}
          value={output.width}
          disabled={disabled}
          disabledReason={disabledReason}
          invalid={sideInvalid}
          validate={(width) => sideProblem(width, 'largura', limits) ?? pairProblem(width, output.height)}
          onCommit={(width) => commitSize(width, output.height, 'render.undo.width')}
          onPreview={onPreview ? (width) => onPreview({ output: { width } }) : undefined}
          onReset={onResetField ? () => onResetField({ output: { width: DEFAULT_RENDER_OUTPUT.width } }, 'render.undo.resetWidth') : undefined}
        />
        <NumberField
          id="rp-height"
          label={tr('render.output.height')}
          scope="project"
          unit="px"
          min={320}
          max={limits.maxSide}
          value={output.height}
          disabled={disabled}
          disabledReason={disabledReason}
          invalid={sideInvalid}
          validate={(height) => sideProblem(height, 'altura', limits) ?? pairProblem(output.width, height)}
          onCommit={(height) => commitSize(output.width, height, 'render.undo.height')}
          onPreview={onPreview ? (height) => onPreview({ output: { height } }) : undefined}
          onReset={onResetField ? () => onResetField({ output: { height: DEFAULT_RENDER_OUTPUT.height } }, 'render.undo.resetHeight') : undefined}
        />
      </div>
      <FormatsField
        id="rp-formats"
        label={tr('render.output.formats')}
        formats={formats}
        options={formatOptions(announced)}
        error={formatsError}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={commitFormats}
        onReset={onResetField ? () => onResetField({ output: { formats: resetFormats(announced) } }, 'render.undo.resetFormats') : undefined}
      />
      <NumberField
        id="rp-samples"
        label={tr('render.output.samples')}
        scope="project"
        value={output.samples === 0 ? SAMPLES_LIMITS.padrao : output.samples}
        min={SAMPLES_LIMITS.min}
        max={SAMPLES_LIMITS.max}
        step={1}
        hint={tr('render.output.samples.hint', { min: SAMPLES_LIMITS.min, max: SAMPLES_LIMITS.max })}
        disabled={disabled || output.untilStopped === true}
        disabledReason={output.untilStopped ? tr('render.output.samples.untilStopped.on') : disabledReason}
        validate={samplesProblem}
        onCommit={(samples) => onCommit({ output: { samples, untilStopped: false } }, 'render.undo.samples')}
        onReset={onResetField ? () => onResetField({ output: { samples: DEFAULT_RENDER_OUTPUT.samples } }, 'render.undo.resetSamples') : undefined}
      />
      <ToggleField
        id="rp-samples-until"
        label={tr('render.output.samples.untilStopped')}
        scope="project"
        checked={output.untilStopped === true}
        hint={tr('render.output.samples.untilStopped.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(untilStopped) => onCommit({ output: { untilStopped } }, 'render.undo.samples')}
        onReset={onResetField ? () => onResetField({ output: { untilStopped: false } }, 'render.undo.resetSamples') : undefined}
      />
      {advanced ? (
        <ToggleField
          id="rp-alpha"
          /* Canal alfa: termo técnico invariável nos 7 idiomas (como Denoise/Bloom/JPEG). */
          label="Alpha"
          scope="project"
          checked={output.alpha}
          disabled={disabled}
          disabledReason={disabledReason}
          onCommit={(alpha) => onCommit({ output: { alpha } }, 'render.undo.alpha')}
          onReset={onResetField ? () => onResetField({ output: { alpha: DEFAULT_RENDER_OUTPUT.alpha } }, 'render.undo.resetAlpha') : undefined}
        />
      ) : null}
      <TextField
        id="rp-folder"
        label={tr('render.output.dir.label')}
        scope="project"
        value={output.dir ?? ''}
        placeholder={DEFAULT_RENDER_OUTPUT.dir ?? '/home/projeto/Renderizacoes'}
        hint={tr('render.output.dir.hint')}
        validate={outputDirProblem}
        disabled={disabled || !capabilities.outputDir}
        disabledReason={capabilities.outputDir ? disabledReason : tr('render.output.dir.desktop')}
        onCommit={(dir) => {
          const problem = outputDirProblem(dir);
          if (problem) return;
          onCommit({ output: { dir: dir === '' ? undefined : dir } }, 'render.undo.dir');
        }}
        onReset={onResetField ? () => onResetField({ output: { dir: undefined } }, 'render.undo.resetDir') : undefined}
      />
      {advanced ? (
        <>
          <DisabledRow id="rp-layers" label={tr('render.output.layers.label')} reason={tr('render.output.layers.reason')} />
          <DisabledRow id="rp-jpeg" label="JPEG" reason={tr('render.output.jpeg.reason')} />
        </>
      ) : null}
      {!aiDenoiseInstalled && onOpenOptionalComponents ? (
        <div className="rp-action-row">
          <button
            type="button"
            id="rp-output-ai-denoise-install"
            className="rp-action-btn"
            onClick={onOpenOptionalComponents}
          >
            {tr('render.quality.aiDenoise.installHint')}
          </button>
        </div>
      ) : null}
      <p className="rp-summary" aria-live="polite">
        {outputSummary({ ...output, formats }, capture)}
      </p>
      {sizeProblem?.level === 'error' ? (
        <p className="rp-error" role="alert">
          {sizeProblem.message}
        </p>
      ) : sizeProblem?.level === 'warning' ? (
        <p className="rp-warn">{sizeProblem.message}</p>
      ) : null}
    </div>
  );
});
