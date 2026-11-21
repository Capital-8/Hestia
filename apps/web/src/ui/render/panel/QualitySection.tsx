/**
 * Seção Qualidade do painel Render (F1.15; `UI §7.10`).
 *
 * Tudo aqui é **sessão**: não vai para `Project.render` e não cria undo no projeto. O envio ao backend
 * é da sessão (F1.12); este componente só entrega o patch tipado ao painel. `rtGi` e `denoise` são F6
 * e aparecem desabilitados com motivo (`T-V1-051`).
 */

import type { ReactElement } from 'react';
import {
  DEFAULT_RENDER_SESSION_QUALITY,
  RENDER_MAX_FPS,
  RENDER_PREVIEW_PRESETS,
  type RenderMaxFps,
  type RenderPreviewPreset,
} from '@hestia/model';
import { DisabledRow, SelectField, ToggleField } from './fields.tsx';
import type { Choice } from './limits.ts';

/** Escala de render da prévia (`UI §7.10`): só a sessão conhece; 100 % = 1:1. */
export type RenderPreviewScale = 50 | 75 | 100;

/** Campos de qualidade que vivem apenas na `RenderSession`. */
export interface RenderPanelSession {
  preview: RenderPreviewPreset;
  previewScale: RenderPreviewScale;
  temporalAA: boolean;
  maxFps: RenderMaxFps;
}

export const DEFAULT_PANEL_SESSION: RenderPanelSession = {
  preview: DEFAULT_RENDER_SESSION_QUALITY.preview,
  previewScale: 100,
  temporalAA: DEFAULT_RENDER_SESSION_QUALITY.temporalAA,
  maxFps: DEFAULT_RENDER_SESSION_QUALITY.maxFps,
};

const PREVIEW_LABELS: Record<RenderPreviewPreset, string> = { draft: 'Rascunho', balanced: 'Equilibrada', high: 'Alta' };
const SCALE_LABELS: Record<RenderPreviewScale, string> = { 50: '50 %', 75: '75 %', 100: '100 %' };
const FPS_LABELS: Record<RenderMaxFps, string> = { 0: 'Ilimitado', 30: '30 fps', 60: '60 fps' };

export const previewQualityOptions = (): Array<Choice<RenderPreviewPreset>> =>
  RENDER_PREVIEW_PRESETS.map((preset) => ({ value: preset, label: PREVIEW_LABELS[preset], disabled: false }));

export const previewScaleOptions = (): Array<Choice<RenderPreviewScale>> =>
  ([100, 75, 50] as const).map((scale) => ({ value: scale, label: SCALE_LABELS[scale], disabled: false }));

export const maxFpsOptions = (): Array<Choice<RenderMaxFps>> =>
  RENDER_MAX_FPS.map((fps) => ({ value: fps, label: FPS_LABELS[fps], disabled: false }));

export interface QualitySectionProps {
  session: RenderPanelSession;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onChange: (patch: Partial<RenderPanelSession>) => void;
}

export function QualitySection({ session, advanced, disabled, disabledReason, onChange }: QualitySectionProps): ReactElement {
  return (
    <div className="rp-fields">
      <SelectField
        id="rp-preview"
        label="Qualidade da prévia"
        scope="session"
        value={session.preview}
        options={previewQualityOptions()}
        hint="Afeta só a interação; o still usa o preset de captura e as amostras de Saída."
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(preview) => onChange({ preview })}
        onReset={() => onChange({ preview: DEFAULT_PANEL_SESSION.preview })}
      />
      {advanced ? (
        <>
          <SelectField
            id="rp-preview-scale"
            label="Escala da prévia"
            scope="session"
            value={session.previewScale}
            options={previewScaleOptions()}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(previewScale) => onChange({ previewScale })}
            onReset={() => onChange({ previewScale: DEFAULT_PANEL_SESSION.previewScale })}
          />
          <ToggleField
            id="rp-temporal-aa"
            label="Acumulação temporal"
            scope="session"
            checked={session.temporalAA}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(temporalAA) => onChange({ temporalAA })}
            onReset={() => onChange({ temporalAA: DEFAULT_PANEL_SESSION.temporalAA })}
          />
          <SelectField
            id="rp-max-fps"
            label="Limite de fps"
            scope="session"
            value={session.maxFps}
            options={maxFpsOptions()}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(maxFps) => onChange({ maxFps })}
            onReset={() => onChange({ maxFps: DEFAULT_PANEL_SESSION.maxFps })}
          />
        </>
      ) : null}
      {advanced ? (
        <>
          <DisabledRow id="rp-rt-gi" label="Ray tracing / GI" reason="Qualidade alta (F6)." />
          <DisabledRow id="rp-denoise" label="Denoise" reason="Qualidade alta (F6)." />
        </>
      ) : null}
    </div>
  );
}
