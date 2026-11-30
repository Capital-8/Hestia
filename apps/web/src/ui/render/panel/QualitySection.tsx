/**
 * Seção Qualidade do painel Render (F1.15; `UI §7.10`).
 *
 * Tudo aqui é **sessão**: não vai para `Project.render` e não cria undo no projeto. O envio ao backend
 * é da sessão (F1.12); este componente só entrega o patch tipado ao painel. `rtGi` e `denoise` são F6
 * e aparecem desabilitados com motivo (`T-V1-051`).
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_SESSION_QUALITY,
  DEFAULT_RENDER_SHARPNESS,
  RENDER_EDGES_LIMITS,
  RENDER_IDLE_REFINEMENT_LEVELS,
  RENDER_MAX_FPS,
  RENDER_MOVING_SCALE_LIMITS,
  RENDER_PREVIEW_PRESETS,
  RENDER_SHARPNESS_LIMITS,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderEdgesSettings,
  type RenderIdleRefinementLevel,
  type RenderIdleRefinementSettings,
  type RenderMaxFps,
  type RenderPreviewPreset,
  type RenderSharpnessSettings,
} from '@hestia/model';
import { t, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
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
const IDLE_LEVEL_KEYS: Record<RenderIdleRefinementLevel, keyof Dict> = {
  preview: 'render.quality.idleRefinement.level.preview',
  high: 'render.level.high',
  capture: 'render.level.capture',
  pathtrace: 'render.quality.idleRefinement.level.pathtrace',
};
const SCALE_LABELS: Record<RenderPreviewScale, string> = { 50: '50 %', 75: '75 %', 100: '100 %' };

export const idleRefinementLevelOptions = (): Array<Choice<RenderIdleRefinementLevel>> => {
  const lang = useI18n.getState().lang;
  return RENDER_IDLE_REFINEMENT_LEVELS.map((level) => ({ value: level, label: t(lang, IDLE_LEVEL_KEYS[level]), disabled: false }));
};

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

/** Cabeçalho de subgrupo dentro da seção (ex.: Arestas arredondadas, W69). */
function Group({ id, label }: { id: string; label: string }): ReactElement {
  return (
    <div className="rp-field-head" data-group={id}>
      <span className="rp-label">{label}</span>
    </div>
  );
}

export interface QualitySectionProps {
  session: RenderPanelSession;
  advanced: boolean;
  /** Arestas arredondadas (W69): campo de projeto, não de sessão. */
  edges: RenderEdgesSettings;
  /** Refino em repouso (G-repouso): campo de projeto com padrão ligado até captura. */
  idleRefinement: RenderIdleRefinementSettings;
  /** Escala interna de render em movimento (`50..=100 %`; padrão `67 %`, `G-upscale`). */
  movingRenderScale?: number;
  /** Nitidez adaptativa (W76): campo de projeto, default ligado com força 0,4. */
  sharpness: RenderSharpnessSettings;
  /** Remoção de ruído com IA (`G-ia-denoise`): campo de projeto (`undefined` = ligado quando instalado). */
  aiDenoise?: boolean;
  /** `true` quando Intel OIDN está instalado no desktop. */
  aiDenoiseInstalled?: boolean;
  /** Abre `Configurações › Componentes opcionais` pelo painel do render. */
  onOpenOptionalComponents?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  onChange: (patch: Partial<RenderPanelSession>) => void;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Prévia contínua dos deslizadores (nunca grava no projeto). */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const QualitySection = memo(function QualitySection({
  session,
  advanced,
  edges,
  idleRefinement,
  movingRenderScale,
  sharpness,
  aiDenoise,
  aiDenoiseInstalled,
  onOpenOptionalComponents,
  disabled,
  disabledReason,
  onChange,
  onCommit,
  onPreview,
}: QualitySectionProps): ReactElement {
  const { t: tr } = useT();
  const effectiveMovingScale = movingRenderScale ?? RENDER_MOVING_SCALE_LIMITS.defaultPct;
  const aiInstalled = Boolean(aiDenoiseInstalled);
  const aiChecked = aiInstalled && (aiDenoise ?? true);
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
          {/* Termos técnicos invariantes: "Ray tracing / GI". */}
          <DisabledRow id="rp-rt-gi" label="Ray tracing / GI" reason={tr('render.reason.qualityF6')} />
        </>
      ) : null}
      <Group id="edges" label={tr('render.quality.edges.group')} />
      <ToggleField
        id="rp-edges-enabled"
        label={tr('render.quality.edges.enabled')}
        scope="project"
        checked={edges.enabled}
        hint={tr('render.quality.edges.enabled.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(enabled) => onCommit({ quality: { edges: { enabled } } }, 'render.undo.edgesEnabled')}
        onReset={() =>
          onCommit({ quality: { edges: { enabled: DEFAULT_RENDER_EDGES.enabled } } }, 'render.undo.resetEdgesEnabled')
        }
      />
      <DecimalField
        id="rp-edges-radius"
        label={tr('render.quality.edges.radius')}
        scope="project"
        value={edges.radiusMm}
        min={RENDER_EDGES_LIMITS.radiusMmMin}
        max={RENDER_EDGES_LIMITS.radiusMmMax}
        step={0.5}
        // units-ok: raio de chanfro de bordas do render em milimetros
        unit="mm"
        hint={tr('render.quality.edges.radius.hint')}
        disabled={disabled || !edges.enabled}
        disabledReason={!edges.enabled ? tr('render.quality.edges.disabled') : disabledReason}
        onCommit={(radiusMm) => onCommit({ quality: { edges: { radiusMm } } }, 'render.undo.edgesRadius')}
        onPreview={(radiusMm) => onPreview?.({ quality: { edges: { radiusMm } } })}
        onReset={() =>
          onCommit({ quality: { edges: { radiusMm: DEFAULT_RENDER_EDGES.radiusMm } } }, 'render.undo.resetEdgesRadius')
        }
      />
      <DecimalField
        id="rp-moving-render-scale"
        label={tr('render.quality.movingRenderScale')}
        scope="project"
        value={effectiveMovingScale}
        min={RENDER_MOVING_SCALE_LIMITS.min}
        max={RENDER_MOVING_SCALE_LIMITS.max}
        step={1}
        // units-ok: fator de escala de resolucao em movimento em porcentagem
        unit="%"
        hint={tr('render.quality.movingRenderScale.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(value) => onCommit({ quality: { movingRenderScale: Math.round(value) } }, 'render.undo.movingRenderScale')}
        onPreview={(value) => onPreview?.({ quality: { movingRenderScale: Math.round(value) } })}
        onReset={() =>
          onCommit(
            { quality: { movingRenderScale: RENDER_MOVING_SCALE_LIMITS.defaultPct } },
            'render.undo.resetMovingRenderScale',
          )
        }
      />
      <Group id="idle-refinement" label={tr('render.quality.idleRefinement.group')} />
      <ToggleField
        id="rp-idle-refinement-enabled"
        label={tr('render.quality.idleRefinement.enabled')}
        scope="project"
        checked={idleRefinement.enabled}
        hint={tr('render.quality.idleRefinement.enabled.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(enabled) => onCommit({ quality: { idleRefinement: { enabled } } }, 'render.undo.idleRefinementEnabled')}
        onReset={() =>
          onCommit(
            { quality: { idleRefinement: { enabled: DEFAULT_RENDER_IDLE_REFINEMENT.enabled } } },
            'render.undo.resetIdleRefinementEnabled',
          )
        }
      />
      <SelectField
        id="rp-idle-refinement-max-level"
        label={tr('render.quality.idleRefinement.maxLevel')}
        scope="project"
        value={idleRefinement.maxLevel}
        options={idleRefinementLevelOptions()}
        hint={tr('render.quality.idleRefinement.maxLevel.hint')}
        disabled={disabled || !idleRefinement.enabled}
        disabledReason={!idleRefinement.enabled ? tr('render.quality.idleRefinement.disabled') : disabledReason}
        onCommit={(maxLevel) => onCommit({ quality: { idleRefinement: { maxLevel } } }, 'render.undo.idleRefinementMaxLevel')}
        onReset={() =>
          onCommit(
            { quality: { idleRefinement: { maxLevel: DEFAULT_RENDER_IDLE_REFINEMENT.maxLevel } } },
            'render.undo.resetIdleRefinementMaxLevel',
          )
        }
      />
      <Group id="sharpness" label={tr('render.quality.sharpness.group')} />
      <ToggleField
        id="rp-sharpness-enabled"
        label={tr('render.quality.sharpness.enabled')}
        scope="project"
        checked={sharpness.enabled}
        hint={tr('render.quality.sharpness.enabled.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(enabled) => onCommit({ quality: { sharpness: { enabled } } }, 'render.undo.sharpnessEnabled')}
        onReset={() =>
          onCommit({ quality: { sharpness: { enabled: DEFAULT_RENDER_SHARPNESS.enabled } } }, 'render.undo.resetSharpnessEnabled')
        }
      />
      <DecimalField
        id="rp-sharpness-strength"
        label={tr('render.quality.sharpness.strength')}
        scope="project"
        value={sharpness.strength}
        min={RENDER_SHARPNESS_LIMITS.strengthMin}
        max={RENDER_SHARPNESS_LIMITS.strengthMax}
        step={0.05}
        hint={tr('render.quality.sharpness.strength.hint')}
        disabled={disabled || !sharpness.enabled}
        disabledReason={!sharpness.enabled ? tr('render.quality.sharpness.disabled') : disabledReason}
        onCommit={(strength) => onCommit({ quality: { sharpness: { strength } } }, 'render.undo.sharpnessStrength')}
        onPreview={(strength) => onPreview?.({ quality: { sharpness: { strength } } })}
        onReset={() =>
          onCommit({ quality: { sharpness: { strength: DEFAULT_RENDER_SHARPNESS.strength } } }, 'render.undo.resetSharpnessStrength')
        }
      />
      <ToggleField
        id="rp-ai-denoise"
        label={tr('render.quality.aiDenoise.label')}
        scope="project"
        checked={aiChecked}
        hint={tr('render.quality.aiDenoise.hint')}
        disabled={disabled || !aiInstalled}
        disabledReason={disabledReason ?? (!aiInstalled ? tr('render.quality.aiDenoise.notInstalled') : undefined)}
        onCommit={(enabled) => onCommit({ quality: { aiDenoise: enabled } }, 'render.undo.aiDenoise')}
        onReset={() => onCommit({ quality: { aiDenoise: true } }, 'render.undo.aiDenoise')}
      />
      {!aiInstalled && onOpenOptionalComponents ? (
        <div className="rp-action-row">
          <button
            type="button"
            id="rp-ai-denoise-install"
            className="rp-action-btn"
            onClick={onOpenOptionalComponents}
          >
            {tr('render.quality.aiDenoise.installHint')}
          </button>
        </div>
      ) : null}
    </div>
  );
});
