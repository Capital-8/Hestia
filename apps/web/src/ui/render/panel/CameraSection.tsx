/**
 * Seção Câmera e exposição do painel Render (F2.7/W20e; `UI §7.9`).
 *
 * Só entra o que o renderer já entende: exposição automática, compensação em EV, saturação, vinheta,
 * bloom, temperatura de cor (kelvin + força) e a lente de pós (DOF: liga/desliga, distância de foco
 * e abertura; motion blur), gravando em `Project.render.atmosphere.exposure/grade` e
 * `Project.render.lens`. FOV, lens flare e aberração cromática continuam desabilitados (F7).
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_EXPOSURE,
  DEFAULT_RENDER_GRADE,
  DEFAULT_RENDER_LENS,
  type ProjectRender,
  type RenderAtmosphere,
  type RenderDeepPartial,
  type RenderExposureSettings,
  type RenderLensSettings,
} from '@hestia/model';
import { fmtNum, t, useI18n, useT } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
import { DisabledRow, SelectField, ToggleField } from './fields.tsx';
import { GRADE_LIMITS, LENS_LIMITS } from './limits.ts';
import { atmospherePatch, lensPatch } from './projectSettings.ts';

const evLabel = (value: number): string =>
  t(useI18n.getState().lang, 'render.camera.evLabel', { v: `${value > 0 ? '+' : ''}${fmtNum(value, 1, useI18n.getState().lang)}` });
const percent = (value: number): string => `${Math.round(value * 100)} %`;

/** Modo efetivo da exposição: o campo aditivo quando presente, senão o legado `auto` (W52). */
export function exposureModeOf(exposure: Pick<RenderExposureSettings, 'auto' | 'mode'>): 'auto' | 'interior' | 'manual' {
  return exposure.mode ?? (exposure.auto ? 'auto' : 'manual');
}

/** Resumo de uma linha do cabeçalho da seção. */
export function cameraSummary(atmosphere: Pick<RenderAtmosphere, 'exposure' | 'grade'>): string {
  const lang = useI18n.getState().lang;
  const mode = t(lang, `render.camera.exposure.${exposureModeOf(atmosphere.exposure)}`);
  return t(lang, 'render.camera.summary', { mode, ev: evLabel(atmosphere.exposure.ev), sat: percent(atmosphere.grade.saturation) });
}

export interface CameraSectionProps {
  atmosphere: Pick<RenderAtmosphere, 'exposure' | 'grade'>;
  lens: RenderLensSettings;
  advanced: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Prévia contínua do deslizador (nunca grava no projeto). */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const CameraSection = memo(function CameraSection({ atmosphere, lens, advanced, disabled, disabledReason, onCommit, onPreview }: CameraSectionProps): ReactElement {
  const { t: tr } = useT();
  const { exposure, grade } = atmosphere;
  const exposureMode = exposureModeOf(exposure);

  return (
    <div className="rp-fields">
      <SelectField
        id="rp-exposure-mode"
        label={tr('render.camera.exposure.mode')}
        scope="project"
        value={exposureMode}
        options={[
          { value: 'auto', label: tr('render.camera.exposure.auto'), disabled: false },
          { value: 'interior', label: tr('render.camera.exposure.interior'), disabled: false },
          { value: 'manual', label: tr('render.camera.exposure.manual'), disabled: false },
        ]}
        hint={tr('render.camera.exposure.mode.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(mode) => onCommit(atmospherePatch({ exposure: { auto: mode !== 'manual', mode } }), 'render.undo.exposureMode')}
        onReset={() =>
          onCommit(
            atmospherePatch({ exposure: { auto: DEFAULT_RENDER_EXPOSURE.auto, mode: DEFAULT_RENDER_EXPOSURE.mode } }),
            'render.undo.resetExposureAuto',
          )
        }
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
        onPreview={(ev) => onPreview?.(atmospherePatch({ exposure: { ev } }))}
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
            onPreview={(saturation) => onPreview?.(atmospherePatch({ grade: { saturation } }))}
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
            onPreview={(vignette) => onPreview?.(atmospherePatch({ grade: { vignette } }))}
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
            onPreview={(bloom) => onPreview?.(atmospherePatch({ grade: { bloom } }))}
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
            onPreview={(colorTemperature) => onPreview?.(atmospherePatch({ grade: { colorTemperature } }))}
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
            onPreview={(colorTemperatureStrength) =>
              onPreview?.(atmospherePatch({ grade: { colorTemperatureStrength } }))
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
          <ToggleField
            id="rp-dof-enabled"
            label={tr('render.camera.dof.label')}
            scope="project"
            checked={lens.dofEnabled}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(dofEnabled) => onCommit(lensPatch({ ...lens, dofEnabled }), 'render.undo.dof')}
            onReset={() => onCommit(lensPatch({ ...lens, dofEnabled: DEFAULT_RENDER_LENS.dofEnabled }), 'render.undo.resetDof')}
          />
          <DecimalField
            id="rp-dof-focus"
            label={tr('render.camera.dof.focus')}
            scope="project"
            value={lens.focusDistance}
            min={LENS_LIMITS.focusDistanceMin}
            max={LENS_LIMITS.focusDistanceMax}
            step={LENS_LIMITS.focusDistanceStep}
            // units-ok: distancia focal do painel de render exibida em metros
            unit="m"
            hint={tr('render.camera.dof.focus.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(focusDistance) => onCommit(lensPatch({ ...lens, focusDistance }), 'render.undo.focusDistance')}
            onPreview={(focusDistance) => onPreview?.(lensPatch({ ...lens, focusDistance }))}
            onReset={() =>
              onCommit(lensPatch({ ...lens, focusDistance: DEFAULT_RENDER_LENS.focusDistance }), 'render.undo.resetFocusDistance')
            }
          />
          <DecimalField
            id="rp-dof-aperture"
            label={tr('render.camera.dof.aperture')}
            scope="project"
            value={lens.aperture}
            min={LENS_LIMITS.apertureMin}
            max={LENS_LIMITS.apertureMax}
            step={LENS_LIMITS.apertureStep}
            unit="f/"
            hint={tr('render.camera.dof.aperture.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(aperture) => onCommit(lensPatch({ ...lens, aperture }), 'render.undo.aperture')}
            onPreview={(aperture) => onPreview?.(lensPatch({ ...lens, aperture }))}
            onReset={() => onCommit(lensPatch({ ...lens, aperture: DEFAULT_RENDER_LENS.aperture }), 'render.undo.resetAperture')}
          />
          <DecimalField
            id="rp-motion-blur"
            label={tr('render.camera.motionBlur')}
            scope="project"
            value={lens.motionBlur}
            min={LENS_LIMITS.motionBlurMin}
            max={LENS_LIMITS.motionBlurMax}
            step={LENS_LIMITS.motionBlurStep}
            hint={tr('render.camera.motionBlur.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(motionBlur) => onCommit(lensPatch({ ...lens, motionBlur }), 'render.undo.motionBlur')}
            onPreview={(motionBlur) => onPreview?.(lensPatch({ ...lens, motionBlur }))}
            onReset={() =>
              onCommit(lensPatch({ ...lens, motionBlur: DEFAULT_RENDER_LENS.motionBlur }), 'render.undo.resetMotionBlur')
            }
          />
        </>
      ) : null}
    </div>
  );
});
