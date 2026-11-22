/**
 * Seção Terreno e contexto do painel Render (F2.7; `UI §7.8`).
 *
 * Grava em `Project.render.ground`. Cor e rugosidade só valem no plano neutro: fora de `plane` ficam
 * desabilitadas com motivo, e no modo `project` a seção lembra que a ausência de terreno cai no plano.
 */

import type { ReactElement } from 'react';
import {
  DEFAULT_RENDER_GROUND,
  RENDER_GROUND_MODES,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderGroundMode,
  type RenderGroundSettings,
} from '@hestia/model';
import { DecimalField } from './DecimalField.tsx';
import { SelectField, TextField } from './fields.tsx';
import { colorProblem, type Choice } from './limits.ts';
import { groundPatch } from './projectSettings.ts';

/** Rótulos PT do modo de terreno (`UI §7.8`). */
export const GROUND_MODE_LABELS: Record<RenderGroundMode, string> = {
  project: 'Projeto',
  plane: 'Plano neutro',
  none: 'Nenhum',
};

export const groundModeOptions = (): Array<Choice<RenderGroundMode>> =>
  RENDER_GROUND_MODES.map((mode) => ({ value: mode, label: GROUND_MODE_LABELS[mode], disabled: false }));

const percent = (value: number): string => `${Math.round(value * 100)} %`;

/** Resumo de uma linha do cabeçalho da seção. */
export function groundSummary(ground: RenderGroundSettings): string {
  const mode = GROUND_MODE_LABELS[ground.mode];
  return ground.mode === 'plane' ? `${mode} · ${ground.color} · rugosidade ${percent(ground.roughness)}` : mode;
}

export interface GroundSectionProps {
  ground: RenderGroundSettings;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
}

export function GroundSection({ ground, advanced, disabled, disabledReason, onCommit }: GroundSectionProps): ReactElement {
  const plane = ground.mode === 'plane';
  const onlyPlaneReason = disabled ? disabledReason : plane ? undefined : 'Só vale com o plano neutro';

  return (
    <div className="rp-fields">
      <SelectField
        id="rp-ground-mode"
        label="Terreno"
        scope="project"
        value={ground.mode}
        options={groundModeOptions()}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(mode) => onCommit(groundPatch({ mode }), 'Alterar terreno')}
        onReset={() => onCommit(groundPatch({ mode: DEFAULT_RENDER_GROUND.mode }), 'Restaurar terreno')}
      />
      <TextField
        id="rp-ground-color"
        label="Cor do piso"
        scope="project"
        value={ground.color}
        placeholder={DEFAULT_RENDER_GROUND.color}
        hint="Cor sRGB do plano neutro, no formato #rrggbb."
        validate={colorProblem}
        disabled={disabled || !plane}
        disabledReason={onlyPlaneReason}
        onCommit={(color) => onCommit(groundPatch({ color }), 'Alterar cor do piso')}
        onReset={() => onCommit(groundPatch({ color: DEFAULT_RENDER_GROUND.color }), 'Restaurar cor do piso')}
      />
      {ground.mode === 'project' ? <p className="rp-hint">Sem terreno no projeto, cai no plano neutro</p> : null}
      {advanced ? (
        <DecimalField
          id="rp-ground-roughness"
          label="Rugosidade do piso"
          scope="project"
          value={ground.roughness}
          min={0}
          max={1}
          step={0.05}
          disabled={disabled || !plane}
          disabledReason={onlyPlaneReason}
          onCommit={(roughness) => onCommit(groundPatch({ roughness }), 'Alterar rugosidade do piso')}
          onReset={() => onCommit(groundPatch({ roughness: DEFAULT_RENDER_GROUND.roughness }), 'Restaurar rugosidade do piso')}
        />
      ) : null}
    </div>
  );
}
