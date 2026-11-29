/**
 * Seção Terreno e contexto do painel Render (F2.7; `UI §7.8`).
 *
 * Grava em `Project.render.ground`. Cor e rugosidade só valem no plano neutro: fora de `plane` ficam
 * desabilitadas com motivo, e no modo `project` a seção lembra que a ausência de terreno cai no plano.
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_GROUND,
  RENDER_GROUND_MODES,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderGroundMode,
  type RenderGroundSettings,
} from '@hestia/model';
import { t, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
import { SelectField, TextField } from './fields.tsx';
import { colorProblem, type Choice } from './limits.ts';
import { groundPatch } from './projectSettings.ts';

/** Chaves i18n do modo de terreno (`UI §7.8`). */
export const GROUND_MODE_KEYS: Record<RenderGroundMode, keyof Dict> = {
  project: 'render.ground.mode.project',
  plane: 'render.ground.mode.plane',
  none: 'render.ground.mode.none',
};

export const groundModeOptions = (): Array<Choice<RenderGroundMode>> => {
  const lang = useI18n.getState().lang;
  return RENDER_GROUND_MODES.map((mode) => ({ value: mode, label: t(lang, GROUND_MODE_KEYS[mode]), disabled: false }));
};

const percent = (value: number): string => `${Math.round(value * 100)} %`;

/** Resumo de uma linha do cabeçalho da seção. */
export function groundSummary(ground: RenderGroundSettings): string {
  const lang = useI18n.getState().lang;
  const mode = t(lang, GROUND_MODE_KEYS[ground.mode]);
  return ground.mode === 'plane'
    ? t(lang, 'render.ground.summary.plane', { mode, color: ground.color, roughness: percent(ground.roughness) })
    : mode;
}

export interface GroundSectionProps {
  ground: RenderGroundSettings;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Prévia contínua do deslizador (nunca grava no projeto). */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const GroundSection = memo(function GroundSection({ ground, advanced, disabled, disabledReason, onCommit, onPreview }: GroundSectionProps): ReactElement {
  const { t: tr } = useT();
  const plane = ground.mode === 'plane';
  const onlyPlaneReason = disabled ? disabledReason : plane ? undefined : tr('render.ground.onlyPlane');

  return (
    <div className="rp-fields">
      <SelectField
        id="rp-ground-mode"
        label={tr('render.ground.mode')}
        scope="project"
        value={ground.mode}
        options={groundModeOptions()}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(mode) => onCommit(groundPatch({ mode }), 'render.undo.groundMode')}
        onReset={() => onCommit(groundPatch({ mode: DEFAULT_RENDER_GROUND.mode }), 'render.reset.ground')}
      />
      <TextField
        id="rp-ground-color"
        label={tr('render.ground.color')}
        scope="project"
        value={ground.color}
        placeholder={DEFAULT_RENDER_GROUND.color}
        hint={tr('render.ground.color.hint')}
        validate={colorProblem}
        disabled={disabled || !plane}
        disabledReason={onlyPlaneReason}
        onCommit={(color) => onCommit(groundPatch({ color }), 'render.undo.groundColor')}
        onReset={() => onCommit(groundPatch({ color: DEFAULT_RENDER_GROUND.color }), 'render.undo.resetGroundColor')}
      />
      {ground.mode === 'project' ? <p className="rp-hint">{tr('render.ground.project.note')}</p> : null}
      {advanced ? (
        <DecimalField
          id="rp-ground-roughness"
          label={tr('render.ground.roughness')}
          scope="project"
          value={ground.roughness}
          min={0}
          max={1}
          step={0.05}
          disabled={disabled || !plane}
          disabledReason={onlyPlaneReason}
          onCommit={(roughness) => onCommit(groundPatch({ roughness }), 'render.undo.groundRoughness')}
          onPreview={(roughness) => onPreview?.(groundPatch({ roughness }))}
          onReset={() => onCommit(groundPatch({ roughness: DEFAULT_RENDER_GROUND.roughness }), 'render.undo.resetGroundRoughness')}
        />
      ) : null}
    </div>
  );
});
