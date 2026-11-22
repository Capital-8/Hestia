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
import { t, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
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

const PREVIEW_KEYS: Record<RenderPreviewPreset, keyof Dict> = { draft: 'render.level.draft', balanced: 'render.level.balanced', high: 'render.level.high' };
const SCALE_LABELS: Record<RenderPreviewScale, string> = { 50: '50 %', 75: '75 %', 100: '100 %' };

export const previewQualityOptions = (): Array<Choice<RenderPreviewPreset>> => {
  const lang = useI18n.getState().lang;
  return RENDER_PREVIEW_PRESETS.map((preset) => ({ value: preset, label: t(lang, PREVIEW_KEYS[preset]), disabled: false }));
};

export const previewScaleOptions = (): Array<Choice<RenderPreviewScale>> =>
  ([100, 75, 50] as const).map((scale) => ({ value: scale, label: SCALE_LABELS[scale], disabled: false }));

/** Limite de fps: `0` é traduzido; `30/60 fps` é formatação numérica invariante. */
export const maxFpsOptions = (): Array<Choice<RenderMaxFps>> => {
  const lang = useI18n.getState().lang;
  return RENDER_MAX_FPS.map((fps) => ({
    value: fps,
    label: fps === 0 ? t(lang, 'render.quality.fps.unlimited') : `${fps} fps`,
    disabled: false,
  }));
};

export interface QualitySectionProps {
  session: RenderPanelSession;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onChange: (patch: Partial<RenderPanelSession>) => void;
}

export function QualitySection({ session, advanced, disabled, disabledReason, onChange }: QualitySectionProps): ReactElement {
  const { t: tr } = useT();
  return (
    <div className="rp-fields">
      <SelectField
        id="rp-preview"
        label={tr('render.quality.preview.label')}
        scope="session"
        value={session.preview}
        options={previewQualityOptions()}
        hint={tr('render.quality.preview.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(preview) => onChange({ preview })}
        onReset={() => onChange({ preview: DEFAULT_PANEL_SESSION.preview })}
      />
      {advanced ? (
        <>
          <SelectField
            id="rp-preview-scale"
            label={tr('render.quality.scale.label')}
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
            label={tr('render.quality.taa.label')}
            scope="session"
            checked={session.temporalAA}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(temporalAA) => onChange({ temporalAA })}
            onReset={() => onChange({ temporalAA: DEFAULT_PANEL_SESSION.temporalAA })}
          />
          <SelectField
            id="rp-max-fps"
            label={tr('render.quality.fps.label')}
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
          {/* Termos técnicos invariantes: "Ray tracing / GI" e "Denoise". */}
          <DisabledRow id="rp-rt-gi" label="Ray tracing / GI" reason={tr('render.reason.qualityF6')} />
          <DisabledRow id="rp-denoise" label="Denoise" reason={tr('render.reason.qualityF6')} />
        </>
      ) : null}
    </div>
  );
}
