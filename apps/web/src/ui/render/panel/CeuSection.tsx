/**
 * Seção Céu e atmosfera do painel Render (W20b; `UI §7.1`, `SPEC-ATMOSFERA-V2 §7`).
 *
 * Grava em `Project.render.atmosphere` (`clouds`, `wind` e `fog`) pelo mesmo patch único do painel
 * (`atmospherePatch`) e pelo mesmo caminho de commit/undo das demais seções; nada aqui fala com sessão,
 * backend ou rede. Faixas e padrões vêm do modelo (`SKY_LIMITS` espelha a normalização de
 * `renderSettings.ts`; os padrões são os `DEFAULT_*`). Básico mostra o que molda a imagem (nuvens e
 * vento); Avançado revela geometria da camada de nuvens e a névoa, como na §7.2 da spec. “Lua e
 * estrelas” fica oculto até haver consumidor no renderizador (r13/FP-18), com os campos mantidos no
 * modelo e as chaves i18n preservadas.
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_CLOUDS,
  DEFAULT_RENDER_FOG,
  DEFAULT_RENDER_VOLUMETRIC,
  DEFAULT_RENDER_WIND,
  RENDER_VOLUMETRIC_LIMITS,
  type ProjectRender,
  type RenderAtmosphere,
  type RenderDeepPartial,
} from '@hestia/model';
import {
  LAYERED_HAZE_DEFAULT,
  LAYERED_SKY_BOOST_DEFAULT,
  RENDER_CLOUD_PRESETS,
  RENDER_SKY_SCENE_PRESETS,
  type RenderCloudPreset,
  type RenderSkyScenePresetId,
} from '@hestia/model';
import { t, useI18n, useT } from '../../../editor/i18n.ts';
import { Botao } from '../../kit/index.ts';
import { DecimalField } from './DecimalField.tsx';
import { NumberField, ToggleField } from './fields.tsx';
import { fogStepsProblem, SKY_LIMITS } from './limits.ts';
import { atmospherePatch, cloudPresetPatch, skyScenePresetPatch } from './projectSettings.ts';

/** Campos da atmosfera usados pela seção (o resto do bloco não é tocado). */
export type SkyAtmosphere = Pick<RenderAtmosphere, 'clouds' | 'wind' | 'fog' | 'sun' | 'volumetric'>;

const percent = (value: number): string => `${Math.round(value * 100)} %`;

/** Resumo de uma linha do cabeçalho da seção (cobertura, vento e névoa). */
export function skySummary(atmosphere: SkyAtmosphere): string {
  const lang = useI18n.getState().lang;
  return t(lang, 'render.sky.summary', {
    clouds: percent(atmosphere.clouds.density),
    wind: percent(atmosphere.wind.strength),
    fog: percent(atmosphere.fog.density),
  });
}

/** Cabeçalho de grupo dentro da seção (Nuvens, Vento, Névoa, Lua e estrelas). */
function Group({ id, label }: { id: string; label: string }): ReactElement {
  return (
    <div className="rp-field-head" data-group={id}>
      <span className="rp-label">{label}</span>
    </div>
  );
}

export interface CeuSectionProps {
  atmosphere: SkyAtmosphere;
  advanced?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  /** Prévia contínua dos deslizadores (nunca grava no projeto). */
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const CeuSection = memo(function CeuSection({ atmosphere, advanced, disabled, disabledReason, onCommit, onPreview }: CeuSectionProps): ReactElement {
  const { t: tr } = useT();
  const { clouds, wind, fog, volumetric } = atmosphere;
  const volumetricEnabled = volumetric?.enabled ?? DEFAULT_RENDER_VOLUMETRIC.enabled;
  const volumetricIntensity = volumetric?.intensity ?? DEFAULT_RENDER_VOLUMETRIC.intensity;

  return (
    <div className="rp-fields">
      <Group id="cloud-presets" label={tr('render.sky.preset.group')} />
      <div className="rp-field rp-presets" role="group" aria-label={tr('render.sky.preset.label')} title={tr('render.sky.preset.hint')}>
        {RENDER_CLOUD_PRESETS.map((preset: RenderCloudPreset) => (
          <Botao
            key={preset}
            variante="small"
            ligado={clouds.preset === preset}
            disabled={disabled}
            title={disabled ? disabledReason : tr('render.sky.preset.hint')}
            data-preset={preset}
            onClick={() => onCommit(cloudPresetPatch(preset), 'render.undo.cloudPreset')}
          >
            {tr(`render.sky.preset.${preset}`)}
          </Botao>
        ))}
      </div>
      <Group id="sky-scene-presets" label={tr('render.sky.scenePreset.group')} />
      <div className="rp-field rp-presets" role="group" aria-label={tr('render.sky.scenePreset.label')} title={tr('render.sky.scenePreset.hint')}>
        {RENDER_SKY_SCENE_PRESETS.map((id: RenderSkyScenePresetId) => (
          <Botao
            key={id}
            variante="small"
            disabled={disabled}
            title={disabled ? disabledReason : tr('render.sky.scenePreset.hint')}
            data-sky-preset={id}
            onClick={() => onCommit(skyScenePresetPatch(id), 'render.undo.skyScenePreset')}
          >
            {tr(`render.sky.scenePreset.${id}`)}
          </Botao>
        ))}
      </div>
      {clouds.style === 'layered' ? (
        <>
          <DecimalField
            id="rp-sky-haze"
            label={tr('render.sky.haze')}
            scope="project"
            value={clouds.haze ?? LAYERED_HAZE_DEFAULT}
            min={0}
            max={1}
            step={0.01}
            hint={tr('render.sky.haze.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(haze) => onCommit(atmospherePatch({ clouds: { haze } }), 'render.undo.skyHaze')}
            onPreview={(haze) => onPreview?.(atmospherePatch({ clouds: { haze } }))}
            onReset={() => onCommit(atmospherePatch({ clouds: { haze: undefined } }), 'render.undo.resetSkyHaze')}
          />
          <DecimalField
            id="rp-sky-boost"
            label={tr('render.sky.boost')}
            scope="project"
            value={clouds.skyBoost ?? LAYERED_SKY_BOOST_DEFAULT}
            min={0}
            max={1}
            step={0.01}
            hint={tr('render.sky.boost.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(skyBoost) => onCommit(atmospherePatch({ clouds: { skyBoost } }), 'render.undo.skyBoost')}
            onPreview={(skyBoost) => onPreview?.(atmospherePatch({ clouds: { skyBoost } }))}
            onReset={() => onCommit(atmospherePatch({ clouds: { skyBoost: undefined } }), 'render.undo.resetSkyBoost')}
          />
        </>
      ) : null}
      <Group id="clouds" label={tr('render.sky.group.clouds')} />
      <ToggleField
        id="rp-sky-cloud-auto"
        label={tr('render.sky.clouds.auto')}
        scope="project"
        checked={clouds.auto === true}
        hint={tr('render.sky.clouds.auto.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(auto) => onCommit(atmospherePatch({ clouds: { auto } }), 'render.undo.cloudAuto')}
        onReset={() => onCommit(atmospherePatch({ clouds: { auto: DEFAULT_RENDER_CLOUDS.auto } }), 'render.undo.resetCloudAuto')}
      />
      <DecimalField
        id="rp-sky-cloud-density"
        label={tr('render.sky.clouds.density')}
        scope="project"
        value={clouds.density}
        min={SKY_LIMITS.cloudDensityMin}
        max={SKY_LIMITS.cloudDensityMax}
        step={0.01}
        hint={tr('render.sky.clouds.density.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(density) => onCommit(atmospherePatch({ clouds: { density } }), 'render.undo.cloudDensity')}
        onPreview={(density) => onPreview?.(atmospherePatch({ clouds: { density } }))}
        onReset={() =>
          onCommit(atmospherePatch({ clouds: { density: DEFAULT_RENDER_CLOUDS.density } }), 'render.undo.resetCloudDensity')
        }
      />
      <DecimalField
        id="rp-sky-cloud-variety"
        label={tr('render.sky.clouds.variety')}
        scope="project"
        value={clouds.variety}
        min={SKY_LIMITS.cloudVarietyMin}
        max={SKY_LIMITS.cloudVarietyMax}
        step={0.01}
        hint={tr('render.sky.clouds.variety.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(variety) => onCommit(atmospherePatch({ clouds: { variety } }), 'render.undo.cloudVariety')}
        onPreview={(variety) => onPreview?.(atmospherePatch({ clouds: { variety } }))}
        onReset={() =>
          onCommit(atmospherePatch({ clouds: { variety: DEFAULT_RENDER_CLOUDS.variety } }), 'render.undo.resetCloudVariety')
        }
      />
      <DecimalField
        id="rp-sky-cloud-cirrus"
        label={tr('render.sky.clouds.cirrus')}
        scope="project"
        value={clouds.cirrus}
        min={SKY_LIMITS.cloudCirrusMin}
        max={SKY_LIMITS.cloudCirrusMax}
        step={0.01}
        hint={tr('render.sky.clouds.cirrus.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(cirrus) => onCommit(atmospherePatch({ clouds: { cirrus } }), 'render.undo.cloudCirrus')}
        onPreview={(cirrus) => onPreview?.(atmospherePatch({ clouds: { cirrus } }))}
        onReset={() =>
          onCommit(atmospherePatch({ clouds: { cirrus: DEFAULT_RENDER_CLOUDS.cirrus } }), 'render.undo.resetCloudCirrus')
        }
      />
      {advanced ? (
        <>
          {/* units-ok: altitude em metros, valor cru do projeto */}
          <DecimalField id="rp-sky-cloud-base-height" unit="m"
            label={tr('render.sky.clouds.baseHeight')}
            scope="project"
            value={clouds.baseHeight}
            min={SKY_LIMITS.cloudBaseHeightMin}
            max={SKY_LIMITS.cloudBaseHeightMax}
            step={SKY_LIMITS.cloudBaseHeightStep}
            hint={tr('render.sky.clouds.baseHeight.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(baseHeight) => onCommit(atmospherePatch({ clouds: { baseHeight } }), 'render.undo.cloudBaseHeight')}
            onPreview={(baseHeight) => onPreview?.(atmospherePatch({ clouds: { baseHeight } }))}
            onReset={() =>
              onCommit(
                atmospherePatch({ clouds: { baseHeight: DEFAULT_RENDER_CLOUDS.baseHeight } }),
                'render.undo.resetCloudBaseHeight',
              )
            }
          />
          {/* units-ok: espessura em metros, valor cru do projeto */}
          <DecimalField id="rp-sky-cloud-thickness" unit="m"
            label={tr('render.sky.clouds.thickness')}
            scope="project"
            value={clouds.thickness}
            min={SKY_LIMITS.cloudThicknessMin}
            max={SKY_LIMITS.cloudThicknessMax}
            step={SKY_LIMITS.cloudThicknessStep}
            hint={tr('render.sky.clouds.thickness.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(thickness) => onCommit(atmospherePatch({ clouds: { thickness } }), 'render.undo.cloudThickness')}
            onPreview={(thickness) => onPreview?.(atmospherePatch({ clouds: { thickness } }))}
            onReset={() =>
              onCommit(
                atmospherePatch({ clouds: { thickness: DEFAULT_RENDER_CLOUDS.thickness } }),
                'render.undo.resetCloudThickness',
              )
            }
          />
          {/* units-ok: deslocamento em metros do mundo, valor cru do projeto */}
          <DecimalField id="rp-sky-cloud-offset-x" unit="m"
            label={tr('render.sky.clouds.offsetX')}
            scope="project"
            value={clouds.offsetX}
            min={SKY_LIMITS.cloudOffsetMin}
            max={SKY_LIMITS.cloudOffsetMax}
            step={SKY_LIMITS.cloudOffsetStep}
            hint={tr('render.sky.clouds.offsetX.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(offsetX) => onCommit(atmospherePatch({ clouds: { offsetX } }), 'render.undo.cloudOffsetX')}
            onPreview={(offsetX) => onPreview?.(atmospherePatch({ clouds: { offsetX } }))}
            onReset={() =>
              onCommit(atmospherePatch({ clouds: { offsetX: DEFAULT_RENDER_CLOUDS.offsetX } }), 'render.undo.resetCloudOffsetX')
            }
          />
          {/* units-ok: deslocamento em metros do mundo, valor cru do projeto */}
          <DecimalField id="rp-sky-cloud-offset-z" unit="m"
            label={tr('render.sky.clouds.offsetZ')}
            scope="project"
            value={clouds.offsetZ}
            min={SKY_LIMITS.cloudOffsetMin}
            max={SKY_LIMITS.cloudOffsetMax}
            step={SKY_LIMITS.cloudOffsetStep}
            hint={tr('render.sky.clouds.offsetZ.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(offsetZ) => onCommit(atmospherePatch({ clouds: { offsetZ } }), 'render.undo.cloudOffsetZ')}
            onPreview={(offsetZ) => onPreview?.(atmospherePatch({ clouds: { offsetZ } }))}
            onReset={() =>
              onCommit(atmospherePatch({ clouds: { offsetZ: DEFAULT_RENDER_CLOUDS.offsetZ } }), 'render.undo.resetCloudOffsetZ')
            }
          />
        </>
      ) : null}

      <Group id="wind" label={tr('render.sky.group.wind')} />
      <DecimalField
        id="rp-sky-wind-strength"
        label={tr('render.sky.wind.strength')}
        scope="project"
        value={wind.strength}
        min={SKY_LIMITS.windStrengthMin}
        max={SKY_LIMITS.windStrengthMax}
        step={0.01}
        hint={tr('render.sky.wind.strength.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(strength) => onCommit(atmospherePatch({ wind: { strength } }), 'render.undo.windStrength')}
        onPreview={(strength) => onPreview?.(atmospherePatch({ wind: { strength } }))}
        onReset={() =>
          onCommit(atmospherePatch({ wind: { strength: DEFAULT_RENDER_WIND.strength } }), 'render.undo.resetWindStrength')
        }
      />
      {/* units-ok: direção do vento em graus, valor cru do projeto */}
      <DecimalField id="rp-sky-wind-direction" unit="°"
        label={tr('render.sky.wind.direction')}
        scope="project"
        value={wind.direction}
        min={SKY_LIMITS.windDirectionMin}
        max={SKY_LIMITS.windDirectionMax}
        step={SKY_LIMITS.windDirectionStep}
        hint={tr('render.sky.wind.direction.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(direction) => onCommit(atmospherePatch({ wind: { direction } }), 'render.undo.windDirection')}
        onPreview={(direction) => onPreview?.(atmospherePatch({ wind: { direction } }))}
        onReset={() =>
          onCommit(atmospherePatch({ wind: { direction: DEFAULT_RENDER_WIND.direction } }), 'render.undo.resetWindDirection')
        }
      />

      {advanced ? (
        <>
          <Group id="fog" label={tr('render.sky.group.fog')} />
          <DecimalField
            id="rp-sky-fog-density"
            label={tr('render.sky.fog.density')}
            scope="project"
            value={fog.density}
            min={SKY_LIMITS.fogDensityMin}
            max={SKY_LIMITS.fogDensityMax}
            step={0.01}
            hint={tr('render.sky.fog.density.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(density) => onCommit(atmospherePatch({ fog: { density } }), 'render.undo.fogDensity')}
            onPreview={(density) => onPreview?.(atmospherePatch({ fog: { density } }))}
            onReset={() =>
              onCommit(atmospherePatch({ fog: { density: DEFAULT_RENDER_FOG.density } }), 'render.undo.resetFogDensity')
            }
          />
          {/* units-ok: altura da camada em metros, valor cru do projeto */}
          <DecimalField id="rp-sky-fog-height" unit="m"
            label={tr('render.sky.fog.height')}
            scope="project"
            value={fog.height}
            min={SKY_LIMITS.fogHeightMin}
            max={SKY_LIMITS.fogHeightMax}
            step={SKY_LIMITS.fogHeightStep}
            hint={tr('render.sky.fog.height.hint')}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(height) => onCommit(atmospherePatch({ fog: { height } }), 'render.undo.fogHeight')}
            onPreview={(height) => onPreview?.(atmospherePatch({ fog: { height } }))}
            onReset={() =>
              onCommit(atmospherePatch({ fog: { height: DEFAULT_RENDER_FOG.height } }), 'render.undo.resetFogHeight')
            }
          />
          <NumberField
            id="rp-sky-fog-steps"
            label={tr('render.sky.fog.steps')}
            scope="project"
            value={fog.steps}
            min={SKY_LIMITS.fogStepsAuto}
            max={SKY_LIMITS.fogStepsMax}
            step={SKY_LIMITS.fogStepsStep}
            hint={tr('render.sky.fog.steps.hint')}
            validate={fogStepsProblem}
            disabled={disabled}
            disabledReason={disabledReason}
            onCommit={(steps) => onCommit(atmospherePatch({ fog: { steps } }), 'render.undo.fogSteps')}
            onPreview={(steps) => onPreview?.(atmospherePatch({ fog: { steps } }))}
            onReset={() =>
              onCommit(atmospherePatch({ fog: { steps: DEFAULT_RENDER_FOG.steps } }), 'render.undo.resetFogSteps')
            }
          />
        </>
      ) : null}

      {/*
        r13/FP-18 — “Lua e estrelas” oculto até haver consumidor no renderizador.
        Os campos continuam no modelo (`atmosphere.sun.moonIntensity/moonSize/starBrightness`) e as
        chaves i18n seguem nos 7 idiomas; reative este bloco quando o render consumir os valores.
      <Group id="night" label={tr('render.sky.group.night')} />
      <DecimalField
        id="rp-sky-moon-intensity"
        label={tr('render.sky.moon.intensity')}
        scope="project"
        value={sun.moonIntensity}
        min={SKY_LIMITS.moonIntensityMin}
        max={SKY_LIMITS.moonIntensityMax}
        step={0.05}
        hint={tr('render.sky.moon.intensity.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(moonIntensity) => onCommit(atmospherePatch({ sun: { moonIntensity } }), 'render.undo.moonIntensity')}
        onPreview={(moonIntensity) => onPreview?.(atmospherePatch({ sun: { moonIntensity } }))}
        onReset={() =>
          onCommit(
            atmospherePatch({ sun: { moonIntensity: DEFAULT_RENDER_SUN.moonIntensity } }),
            'render.undo.resetMoonIntensity',
          )
        }
      />
      <DecimalField
        id="rp-sky-moon-size"
        label={tr('render.sky.moon.size')}
        scope="project"
        value={sun.moonSize}
        min={SKY_LIMITS.moonSizeMin}
        max={SKY_LIMITS.moonSizeMax}
        step={SKY_LIMITS.moonSizeStep}
        hint={tr('render.sky.moon.size.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(moonSize) => onCommit(atmospherePatch({ sun: { moonSize } }), 'render.undo.moonSize')}
        onPreview={(moonSize) => onPreview?.(atmospherePatch({ sun: { moonSize } }))}
        onReset={() =>
          onCommit(atmospherePatch({ sun: { moonSize: DEFAULT_RENDER_SUN.moonSize } }), 'render.undo.resetMoonSize')
        }
      />
      <DecimalField
        id="rp-sky-star-brightness"
        label={tr('render.sky.stars.brightness')}
        scope="project"
        value={sun.starBrightness}
        min={SKY_LIMITS.starBrightnessMin}
        max={SKY_LIMITS.starBrightnessMax}
        step={0.05}
        hint={tr('render.sky.stars.brightness.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(starBrightness) => onCommit(atmospherePatch({ sun: { starBrightness } }), 'render.undo.starBrightness')}
        onPreview={(starBrightness) => onPreview?.(atmospherePatch({ sun: { starBrightness } }))}
        onReset={() =>
          onCommit(
            atmospherePatch({ sun: { starBrightness: DEFAULT_RENDER_SUN.starBrightness } }),
            'render.undo.resetStarBrightness',
          )
        }
      />
      */}

      <Group id="volumetric" label={tr('render.sky.group.volumetric')} />
      <ToggleField
        id="rp-sky-volumetric-enabled"
        label={tr('render.sky.volumetric.enabled')}
        scope="project"
        checked={volumetricEnabled}
        hint={tr('render.sky.volumetric.enabled.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(enabled) => onCommit(atmospherePatch({ volumetric: { enabled } }), 'render.undo.volumetricEnabled')}
        onReset={() =>
          onCommit(
            atmospherePatch({ volumetric: { enabled: DEFAULT_RENDER_VOLUMETRIC.enabled } }),
            'render.undo.resetVolumetricEnabled',
          )
        }
      />
      <DecimalField
        id="rp-sky-volumetric-intensity"
        label={tr('render.sky.volumetric.intensity')}
        scope="project"
        value={volumetricIntensity}
        min={RENDER_VOLUMETRIC_LIMITS.intensityMin}
        max={RENDER_VOLUMETRIC_LIMITS.intensityMax}
        step={0.05}
        hint={tr('render.sky.volumetric.intensity.hint')}
        disabled={disabled || !volumetricEnabled}
        disabledReason={!volumetricEnabled ? tr('render.sky.volumetric.disabled') : disabledReason}
        onCommit={(intensity) => onCommit(atmospherePatch({ volumetric: { intensity } }), 'render.undo.volumetricIntensity')}
        onPreview={(intensity) => onPreview?.(atmospherePatch({ volumetric: { intensity } }))}
        onReset={() =>
          onCommit(
            atmospherePatch({ volumetric: { intensity: DEFAULT_RENDER_VOLUMETRIC.intensity } }),
            'render.undo.resetVolumetricIntensity',
          )
        }
      />
    </div>
  );
});
