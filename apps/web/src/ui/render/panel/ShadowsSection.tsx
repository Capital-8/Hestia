/**
 * Seção Sombras do painel Render (F2.7; `UI §7.6`).
 *
 * Grava em `Project.render.shadows` por um patch único (`onProject`); não fala com a sessão. Com
 * `enabled` falso, qualidade e nitidez ficam desabilitadas com o motivo "Sombras desligadas" — sem
 * esconder o campo. A sombra das nuvens é da atmosfera física (F3) e aparece desabilitada com selo.
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_SHADOWS,
  RENDER_QUALITY_LEVELS,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderQualityLevel,
  type RenderShadowsSettings,
} from '@hestia/model';
import { t, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
import { SelectField, ToggleField } from './fields.tsx';
import type { Choice } from './limits.ts';
import { shadowsPatch } from './projectSettings.ts';

/** Chaves i18n da qualidade das sombras (`UI §7.6`). */
export const SHADOW_QUALITY_KEYS: Record<RenderQualityLevel, keyof Dict> = {
  draft: 'render.level.draft',
  medium: 'render.level.medium',
  high: 'render.level.high',
  ultra: 'render.level.ultra',
};

export const shadowQualityOptions = (): Array<Choice<RenderQualityLevel>> => {
  const lang = useI18n.getState().lang;
  return RENDER_QUALITY_LEVELS.map((quality) => ({ value: quality, label: t(lang, SHADOW_QUALITY_KEYS[quality]), disabled: false }));
};

/** Resumo de uma linha do cabeçalho da seção. */
export function shadowsSummary(shadows: RenderShadowsSettings): string {
  const lang = useI18n.getState().lang;
  return shadows.enabled
    ? t(lang, 'render.shadows.summary.on', { quality: t(lang, SHADOW_QUALITY_KEYS[shadows.quality]) })
    : t(lang, 'render.shadows.off');
}

export interface ShadowsSectionProps {
  shadows: RenderShadowsSettings;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Prévia contínua do deslizador (nunca grava no projeto). */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const ShadowsSection = memo(function ShadowsSection({ shadows, advanced, disabled, disabledReason, onCommit, onPreview }: ShadowsSectionProps): ReactElement {
  const { t: tr } = useT();
  const off = !shadows.enabled;
  const offReason = disabled ? disabledReason : off ? tr('render.shadows.off') : undefined;

  return (
    <div className="rp-fields">
      <ToggleField
        id="rp-shadows-enabled"
        label={tr('render.section.shadows')}
        scope="project"
        checked={shadows.enabled}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(enabled) => onCommit(shadowsPatch({ enabled }), enabled ? 'render.undo.shadowsOn' : 'render.undo.shadowsOff')}
        onReset={() => onCommit(shadowsPatch({ enabled: DEFAULT_RENDER_SHADOWS.enabled }), 'render.reset.shadows')}
      />
      <SelectField
        id="rp-shadow-quality"
        label={tr('render.section.quality')}
        scope="project"
        value={shadows.quality}
        options={shadowQualityOptions()}
        disabled={disabled || off}
        disabledReason={offReason}
        onCommit={(quality) => onCommit(shadowsPatch({ quality }), 'render.undo.shadowQuality')}
        onReset={() => onCommit(shadowsPatch({ quality: DEFAULT_RENDER_SHADOWS.quality }), 'render.undo.resetShadowQuality')}
      />
      {advanced ? (
        <>
          <DecimalField
            id="rp-shadow-sharpness"
            label={tr('render.shadows.sharpness')}
            scope="project"
            value={shadows.sharpness}
            min={0}
            max={1}
            step={0.05}
            hint={tr('render.shadows.sharpness.hint')}
            disabled={disabled || off}
            disabledReason={offReason}
            onCommit={(sharpness) => onCommit(shadowsPatch({ sharpness }), 'render.undo.shadowSharpness')}
            onPreview={(sharpness) => onPreview?.(shadowsPatch({ sharpness }))}
            onReset={() => onCommit(shadowsPatch({ sharpness: DEFAULT_RENDER_SHADOWS.sharpness }), 'render.undo.resetShadowSharpness')}
          />
          <ToggleField
            id="rp-cloud-shadow"
            label={tr('render.shadows.cloud')}
            scope="project"
            phase="F3"
            checked={shadows.cloudShadow}
            disabled
            disabledReason={tr('render.shadows.cloud.reason')}
            onCommit={() => undefined}
          />
        </>
      ) : null}
    </div>
  );
});
