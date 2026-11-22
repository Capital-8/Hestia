/**
 * Seção Saída do painel Render (F1.15; `UI §7.11`).
 *
 * Só o mínimo da F1: resolução, formatos, amostras 32/64, alpha e pasta. Valores são conferidos contra
 * os limites **anunciados** pelo host (`SCHEMAS §2.3`) e recusados com erro abaixo do campo — nunca
 * aproximados. Formato/amostra não anunciados aparecem desabilitados com motivo (`T-V1-051`). A escrita
 * é um patch de `Project.render` (`setRender`, F1.16); a seção não envia nada por conta própria.
 */

import { useState, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_OUTPUT,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderFormat,
  type RenderHostLimits,
  type RenderOutputDefaults,
  type RenderQualityPreset,
  type RenderSamples,
} from '@hestia/model';
import { FormatsField, NumberField, SelectField, TextField, ToggleField, DisabledRow } from './fields.tsx';
import {
  RESOLUTIONS,
  SAMPLES_F1,
  announcedFormats,
  formatOptions,
  formatProblem,
  outputProblem,
  outputSummary,
  resetFormats,
  resolutionPresetOf,
  sampleOptions,
  sideProblem,
  visibleFormats,
  type Choice,
} from './limits.ts';

/** O que o `welcome`/capacidades garante nesta máquina (`T-V1-050`/`T-V1-051`). */
export interface RenderPanelCapabilities {
  limits: RenderHostLimits;
  /** Formatos aceitos; ausente = todos os da v1. */
  formats?: readonly RenderFormat[];
  /** Amostras aceitas; ausente = auto/32/64 da F1. */
  samples?: readonly RenderSamples[];
  /** `false` no web: `output.dir` fica desabilitado com motivo. */
  outputDir: boolean;
}

export interface OutputSectionProps {
  output: RenderOutputDefaults;
  capture: RenderQualityPreset;
  capabilities: RenderPanelCapabilities;
  advanced: boolean;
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
  return /^(?:\/|[A-Za-z]:[\\/])/.test(value) ? null : 'Informe um caminho absoluto (ex.: /home/projeto/Renderizacoes).';
}

const resolutionChoices = (): Array<Choice<string>> => [
  ...RESOLUTIONS.map((resolution) => ({ value: resolution.value as string, label: resolution.label, disabled: false })),
  { value: 'custom', label: 'Personalizada', disabled: false },
];

export function OutputSection(props: OutputSectionProps): ReactElement {
  const { output, capture, capabilities, advanced, disabled, disabledReason, onCommit, onPreview, onResetField } = props;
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
    onCommit({ output: { formats } }, 'Alterar formatos de saída');
  };

  return (
    <div className="rp-fields">
      <SelectField
        id="rp-resolution"
        label="Resolução"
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
          if (resolution) commitSize(resolution.width, resolution.height, `Resolução ${resolution.label}`);
        }}
        onReset={
          onResetField
            ? () => onResetField({ output: { width: DEFAULT_RENDER_OUTPUT.width, height: DEFAULT_RENDER_OUTPUT.height } }, 'Restaurar resolução')
            : undefined
        }
      />
      <div className="rp-pair">
        <NumberField
          id="rp-width"
          label="Largura"
          scope="project"
          unit="px"
          min={320}
          max={limits.maxSide}
          value={output.width}
          disabled={disabled}
          disabledReason={disabledReason}
          invalid={sideInvalid}
          validate={(width) => sideProblem(width, 'largura', limits) ?? pairProblem(width, output.height)}
          onCommit={(width) => commitSize(width, output.height, 'Alterar largura da saída')}
          onPreview={onPreview ? (width) => onPreview({ output: { width } }) : undefined}
          onReset={onResetField ? () => onResetField({ output: { width: DEFAULT_RENDER_OUTPUT.width } }, 'Restaurar largura') : undefined}
        />
        <NumberField
          id="rp-height"
          label="Altura"
          scope="project"
          unit="px"
          min={320}
          max={limits.maxSide}
          value={output.height}
          disabled={disabled}
          disabledReason={disabledReason}
          invalid={sideInvalid}
          validate={(height) => sideProblem(height, 'altura', limits) ?? pairProblem(output.width, height)}
          onCommit={(height) => commitSize(output.width, height, 'Alterar altura da saída')}
          onPreview={onPreview ? (height) => onPreview({ output: { height } }) : undefined}
          onReset={onResetField ? () => onResetField({ output: { height: DEFAULT_RENDER_OUTPUT.height } }, 'Restaurar altura') : undefined}
        />
      </div>
      <FormatsField
        id="rp-formats"
        label="Formatos"
        formats={formats}
        options={formatOptions(announced)}
        error={formatsError}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={commitFormats}
        onReset={onResetField ? () => onResetField({ output: { formats: resetFormats(announced) } }, 'Restaurar formatos') : undefined}
      />
      <SelectField
        id="rp-samples"
        label="Amostras"
        scope="project"
        value={output.samples}
        options={sampleOptions(capabilities.samples ?? SAMPLES_F1)}
        hint="Auto deixa o preset de captura decidir."
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(samples) => onCommit({ output: { samples } }, 'Alterar amostras da saída')}
        onReset={onResetField ? () => onResetField({ output: { samples: DEFAULT_RENDER_OUTPUT.samples } }, 'Restaurar amostras') : undefined}
      />
      {advanced ? (
        <ToggleField
          id="rp-alpha"
          label="Alpha"
          scope="project"
          checked={output.alpha}
          disabled={disabled}
          disabledReason={disabledReason}
          onCommit={(alpha) => onCommit({ output: { alpha } }, 'Alterar alpha da saída')}
          onReset={onResetField ? () => onResetField({ output: { alpha: DEFAULT_RENDER_OUTPUT.alpha } }, 'Restaurar alpha') : undefined}
        />
      ) : null}
      <TextField
        id="rp-folder"
        label="Pasta de destino"
        scope="project"
        value={output.dir ?? ''}
        placeholder={DEFAULT_RENDER_OUTPUT.dir ?? '/home/projeto/Renderizacoes'}
        hint="Vazio usa a pasta padrão do app (Documentos/Hestia/Renderizacoes)."
        validate={outputDirProblem}
        disabled={disabled || !capabilities.outputDir}
        disabledReason={capabilities.outputDir ? disabledReason : 'A pasta de destino só existe no renderizador desktop.'}
        onCommit={(dir) => {
          const problem = outputDirProblem(dir);
          if (problem) return;
          onCommit({ output: { dir: dir === '' ? undefined : dir } }, 'Alterar pasta de saída');
        }}
        onReset={onResetField ? () => onResetField({ output: { dir: undefined } }, 'Restaurar pasta de saída') : undefined}
      />
      {advanced ? (
        <>
          <DisabledRow id="rp-layers" label="Camadas (profundidade/IDs)" reason="Camadas — F4." />
          <DisabledRow id="rp-jpeg" label="JPEG" reason="JPEG — v2." />
          <DisabledRow id="rp-denoise-output" label="Denoise" reason="Qualidade alta (F6)." />
        </>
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
}
