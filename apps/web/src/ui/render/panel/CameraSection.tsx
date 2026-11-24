/**
 * Seção Câmera e exposição do painel Render (F2.7; `UI §7.9`).
 *
 * Só entra o que o renderer já entende: exposição automática, compensação em EV, saturação, vinheta,
 * bloom e temperatura de cor (kelvin + força), gravando em `Project.render.atmosphere.exposure/grade`.
 * Lente, DOF e FOV continuam como linhas desabilitadas com a fase F7 (`T-V1-051`).
 */

import type { ReactElement } from 'react';
import {
  DEFAULT_RENDER_EXPOSURE,
  DEFAULT_RENDER_GRADE,
  type ProjectRender,
  type RenderAtmosphere,
  type RenderDeepPartial,
} from '@hestia/model';
import { fmtNum, t, useI18n, useT } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
import { DisabledRow, ToggleField } from './fields.tsx';
import { GRADE_LIMITS } from './limits.ts';
import { atmospherePatch } from './projectSettings.ts';

const evLabel = (value: number): string =>
  t(useI18n.getState().lang, 'render.camera.evLabel', { v: `${value > 0 ? '+' : ''}${fmtNum(value, 1, useI18n.getState().lang)}` });
const percent = (value: number): string => `${Math.round(value * 100)} %`;

/** Resumo de uma linha do cabeçalho da seção. */
export function cameraSummary(atmosphere: Pick<RenderAtmosphere, 'exposure' | 'grade'>): string {
  const lang = useI18n.getState().lang;
  const mode = t(lang, atmosphere.exposure.auto ? 'render.camera.exposure.auto' : 'render.camera.exposure.manual');
  return t(lang, 'render.camera.summary', { mode, ev: evLabel(atmosphere.exposure.ev), sat: percent(atmosphere.grade.saturation) });
}

export interface CameraSectionProps {
  atmosphere: Pick<RenderAtmosphere, 'exposure' | 'grade'>;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
}

export function CameraSection({ atmosphere, advanced, disabled, disabledReason, onCommit }: CameraSectionProps): ReactElement {
  const { t: tr } = useT();
  const { exposure, grade } = atmosphere;

  return (
    <div className="rp-fields">
      <ToggleField
        id="rp-exposure-auto"
        label={tr('render.camera.auto')}
        scope="project"
        checked={exposure.auto}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(auto) => onCommit(atmospherePatch({ exposure: { auto } }), 'render.undo.exposureAuto')}
        onReset={() => onCommit(atmospherePatch({ exposure: { auto: DEFAULT_RENDER_EXPOSURE.auto } }), 'render.undo.resetExposureAuto')}
      />
      <DecimalField
        id="rp-exposure-ev"
        label={tr('render.camera.ev')}
        scope="project"
        value={exposure.ev}
        min={-5}
        max={5}
        step={0.1}
        unit="EV"
        hint={tr('render.camera.ev.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(ev) => onCommit(atmospherePatch({ exposure: { ev } }), 'render.undo.ev')}
        onReset={() => onCommit(atmospherePatch({ exposure: { ev: DEFAULT_RENDER_EXPOSURE.ev } }), 'render.undo.resetEv')}
      />
      {advanced ? (
        <>
          <DecimalField
            id="rp-grade-saturation"
            label={tr('render.camera.saturation')}
            scope="project"
            value={grade.saturation}
            min={0}
            max={2}
            step={0.05}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(saturation) => onCommit(atmospherePatch({ grade: { saturation } }), 'render.undo.saturation')}
            onReset={() => onCommit(atmospherePatch({ grade: { saturation: DEFAULT_RENDER_GRADE.saturation } }), 'render.undo.resetSaturation')}
          />
          <DecimalField
            id="rp-grade-vignette"
            label={tr('render.camera.vignette')}
            scope="project"
            value={grade.vignette}
            min={0}
            max={1}
            step={0.05}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(vignette) => onCommit(atmospherePatch({ grade: { vignette } }), 'render.undo.vignette')}
            onReset={() => onCommit(atmospherePatch({ grade: { vignette: DEFAULT_RENDER_GRADE.vignette } }), 'render.undo.resetVignette')}
          />
          <DecimalField
            id="rp-grade-bloom"
            label={tr('render.camera.bloom')}
            scope="project"
            value={grade.bloom}
            min={GRADE_LIMITS.bloomMin}
            max={GRADE_LIMITS.bloomMax}
            step={GRADE_LIMITS.bloomStep}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(bloom) => onCommit(atmospherePatch({ grade: { bloom } }), 'render.undo.bloom')}
            onReset={() => onCommit(atmospherePatch({ grade: { bloom: DEFAULT_RENDER_GRADE.bloom } }), 'render.undo.resetBloom')}
          />
          <DecimalField
            id="rp-grade-temperature"
            label={tr('render.camera.temperature.label')}
            scope="project"
            value={grade.colorTemperature}
            min={GRADE_LIMITS.temperatureMin}
            max={GRADE_LIMITS.temperatureMax}
            step={GRADE_LIMITS.temperatureStep}
            unit="K"
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(colorTemperature) => onCommit(atmospherePatch({ grade: { colorTemperature } }), 'render.undo.temperature')}
            onReset={() =>
              onCommit(atmospherePatch({ grade: { colorTemperature: DEFAULT_RENDER_GRADE.colorTemperature } }), 'render.undo.resetTemperature')
            }
          />
          <DecimalField
            id="rp-grade-temperature-strength"
            label={tr('render.camera.temperature.strength')}
            scope="project"
            value={grade.colorTemperatureStrength}
            min={GRADE_LIMITS.temperatureStrengthMin}
            max={GRADE_LIMITS.temperatureStrengthMax}
            step={GRADE_LIMITS.temperatureStrengthStep}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(colorTemperatureStrength) =>
              onCommit(atmospherePatch({ grade: { colorTemperatureStrength } }), 'render.undo.temperatureStrength')
            }
            onReset={() =>
              onCommit(
                atmospherePatch({ grade: { colorTemperatureStrength: DEFAULT_RENDER_GRADE.colorTemperatureStrength } }),
                'render.undo.resetTemperatureStrength',
              )
            }
          />
          <DisabledRow id="rp-fov" label={tr('render.camera.fov.label')} phase="F7" reason={tr('render.camera.fov.reason')} />
          <DisabledRow id="rp-lens-flare" label="Lens flare" phase="F7" reason={tr('render.camera.flare.reason')} />
          <DisabledRow id="rp-chromatic-aberration" label={tr('render.camera.chromatic.label')} phase="F7" reason={tr('render.camera.chromatic.reason')} />
          <DisabledRow id="rp-dof" label={tr('render.camera.dof.label')} phase="F7" reason={tr('render.camera.dof.reason')} />
        </>
      ) : null}
    </div>
  );
}
