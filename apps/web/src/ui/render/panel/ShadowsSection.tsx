/**
 * Seção Sombras do painel Render (F2.7; `UI §7.6`).
 *
 * Grava em `Project.render.shadows` por um patch único (`onProject`); não fala com a sessão. Com
 * `enabled` falso, qualidade e nitidez ficam desabilitadas com o motivo "Sombras desligadas" — sem
 * esconder o campo. A sombra das nuvens é da atmosfera física (F3) e aparece desabilitada com selo.
 */

import type { ReactElement } from 'react';
import {
  DEFAULT_RENDER_SHADOWS,
  RENDER_QUALITY_LEVELS,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderQualityLevel,
  type RenderShadowsSettings,
} from '@hestia/model';
import { DecimalField } from './DecimalField.tsx';
import { SelectField, ToggleField } from './fields.tsx';
import type { Choice } from './limits.ts';
import { shadowsPatch } from './projectSettings.ts';

/** Rótulos PT da qualidade das sombras (`UI §7.6`). */
export const SHADOW_QUALITY_LABELS: Record<RenderQualityLevel, string> = {
  draft: 'Rascunho',
  medium: 'Média',
  high: 'Alta',
  ultra: 'Ultra',
};

export const shadowQualityOptions = (): Array<Choice<RenderQualityLevel>> =>
  RENDER_QUALITY_LEVELS.map((quality) => ({ value: quality, label: SHADOW_QUALITY_LABELS[quality], disabled: false }));

/** Resumo de uma linha do cabeçalho da seção. */
export function shadowsSummary(shadows: RenderShadowsSettings): string {
  return shadows.enabled ? `Ligadas · ${SHADOW_QUALITY_LABELS[shadows.quality]}` : 'Sombras desligadas';
}

export interface ShadowsSectionProps {
  shadows: RenderShadowsSettings;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
}

export function ShadowsSection({ shadows, advanced, disabled, disabledReason, onCommit }: ShadowsSectionProps): ReactElement {
  const off = !shadows.enabled;
  const offReason = disabled ? disabledReason : off ? 'Sombras desligadas' : undefined;

  return (
    <div className="rp-fields">
      <ToggleField
        id="rp-shadows-enabled"
        label="Sombras"
        scope="project"
        checked={shadows.enabled}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(enabled) => onCommit(shadowsPatch({ enabled }), enabled ? 'Ligar sombras' : 'Desligar sombras')}
        onReset={() => onCommit(shadowsPatch({ enabled: DEFAULT_RENDER_SHADOWS.enabled }), 'Restaurar sombras')}
      />
      <SelectField
        id="rp-shadow-quality"
        label="Qualidade"
        scope="project"
        value={shadows.quality}
        options={shadowQualityOptions()}
        disabled={disabled || off}
        disabledReason={offReason}
        onCommit={(quality) => onCommit(shadowsPatch({ quality }), 'Alterar qualidade das sombras')}
        onReset={() => onCommit(shadowsPatch({ quality: DEFAULT_RENDER_SHADOWS.quality }), 'Restaurar qualidade das sombras')}
      />
      {advanced ? (
        <>
          <DecimalField
            id="rp-shadow-sharpness"
            label="Nitidez"
            scope="project"
            value={shadows.sharpness}
            min={0}
            max={1}
            step={0.05}
            hint="0 suaviza a borda; 1 deixa a sombra dura."
            disabled={disabled || off}
            disabledReason={offReason}
            onCommit={(sharpness) => onCommit(shadowsPatch({ sharpness }), 'Alterar nitidez das sombras')}
            onReset={() => onCommit(shadowsPatch({ sharpness: DEFAULT_RENDER_SHADOWS.sharpness }), 'Restaurar nitidez das sombras')}
          />
          <ToggleField
            id="rp-cloud-shadow"
            label="Sombra das nuvens"
            scope="project"
            phase="F3"
            checked={shadows.cloudShadow}
            disabled
            disabledReason="Sombra de nuvem entra com a atmosfera física (F3)"
            onCommit={() => undefined}
          />
        </>
      ) : null}
    </div>
  );
}
