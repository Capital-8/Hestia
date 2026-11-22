/**
 * Seção Câmera e exposição do painel Render (F2.7; `UI §7.9`).
 *
 * Só entra o que o renderer já entende: exposição automática, compensação em EV, saturação e vinheta,
 * gravando em `Project.render.atmosphere.exposure/grade`. Bloom, lente, temperatura, DOF e FOV aparecem
 * como linhas desabilitadas com a fase F7 (`T-V1-051`).
 */

import type { ReactElement } from 'react';
import {
  DEFAULT_RENDER_EXPOSURE,
  DEFAULT_RENDER_GRADE,
  type ProjectRender,
  type RenderAtmosphere,
  type RenderDeepPartial,
} from '@hestia/model';
import { DecimalField } from './DecimalField.tsx';
import { DisabledRow, ToggleField } from './fields.tsx';
import { atmospherePatch } from './projectSettings.ts';

const evLabel = (value: number): string => `EV ${value > 0 ? '+' : ''}${value.toFixed(1).replace('.', ',')}`;
const percent = (value: number): string => `${Math.round(value * 100)} %`;

/** Resumo de uma linha do cabeçalho da seção. */
export function cameraSummary(atmosphere: Pick<RenderAtmosphere, 'exposure' | 'grade'>): string {
  const mode = atmosphere.exposure.auto ? 'Automática' : 'Manual';
  return `${mode} · ${evLabel(atmosphere.exposure.ev)} · saturação ${percent(atmosphere.grade.saturation)}`;
}

export interface CameraSectionProps {
  atmosphere: Pick<RenderAtmosphere, 'exposure' | 'grade'>;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
}

export function CameraSection({ atmosphere, advanced, disabled, disabledReason, onCommit }: CameraSectionProps): ReactElement {
  const { exposure, grade } = atmosphere;

  return (
    <div className="rp-fields">
      <ToggleField
        id="rp-exposure-auto"
        label="Exposição automática"
        scope="project"
        checked={exposure.auto}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(auto) => onCommit(atmospherePatch({ exposure: { auto } }), 'Alterar exposição automática')}
        onReset={() => onCommit(atmospherePatch({ exposure: { auto: DEFAULT_RENDER_EXPOSURE.auto } }), 'Restaurar exposição automática')}
      />
      <DecimalField
        id="rp-exposure-ev"
        label="Compensação (EV)"
        scope="project"
        value={exposure.ev}
        min={-5}
        max={5}
        step={0.1}
        unit="EV"
        hint="Compensa o alvo no modo automático e desloca a exposição no manual."
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(ev) => onCommit(atmospherePatch({ exposure: { ev } }), 'Alterar compensação de exposição')}
        onReset={() => onCommit(atmospherePatch({ exposure: { ev: DEFAULT_RENDER_EXPOSURE.ev } }), 'Restaurar compensação de exposição')}
      />
      {advanced ? (
        <>
          <DecimalField
            id="rp-grade-saturation"
            label="Saturação"
            scope="project"
            value={grade.saturation}
            min={0}
            max={2}
            step={0.05}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(saturation) => onCommit(atmospherePatch({ grade: { saturation } }), 'Alterar saturação')}
            onReset={() => onCommit(atmospherePatch({ grade: { saturation: DEFAULT_RENDER_GRADE.saturation } }), 'Restaurar saturação')}
          />
          <DecimalField
            id="rp-grade-vignette"
            label="Vinheta"
            scope="project"
            value={grade.vignette}
            min={0}
            max={1}
            step={0.05}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(vignette) => onCommit(atmospherePatch({ grade: { vignette } }), 'Alterar vinheta')}
            onReset={() => onCommit(atmospherePatch({ grade: { vignette: DEFAULT_RENDER_GRADE.vignette } }), 'Restaurar vinheta')}
          />
          <DisabledRow id="rp-fov" label="Campo de visão (FOV)" phase="F7" reason="Campo de visão — F7." />
          <DisabledRow id="rp-color-temperature" label="Temperatura de cor" phase="F7" reason="Temperatura de cor — F7." />
          <DisabledRow id="rp-bloom" label="Bloom" phase="F7" reason="Bloom — F7." />
          <DisabledRow id="rp-lens-flare" label="Lens flare" phase="F7" reason="Lens flare — F7." />
          <DisabledRow id="rp-chromatic-aberration" label="Aberração cromática" phase="F7" reason="Aberração cromática — F7." />
          <DisabledRow id="rp-dof" label="Profundidade de campo (DOF)" phase="F7" reason="Profundidade de campo — F7." />
        </>
      ) : null}
    </div>
  );
}
