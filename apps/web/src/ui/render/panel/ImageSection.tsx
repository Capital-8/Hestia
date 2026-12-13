/**
 * Seção Imagem do painel Render (G-foto): tonemap local (HDR), balanço de branco automático,
 * curva tonal (ACES / AgX), estilos por LUT 3D e efeitos físicos sutis de lente.
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_RENDER_GRADE,
  DEFAULT_RENDER_PHOTO,
  RECOMMENDED_RENDER_PHOTO,
  RENDER_COLOR_LOOKS,
  RENDER_PHOTO_LIMITS,
  RENDER_SUN_FX_DEFAULTS,
  RENDER_TONE_CURVES,
  type ProjectRender,
  type RenderColorLook,
  type RenderDeepPartial,
  type RenderGradeSettings,
  type RenderPhotoSettings,
  type RenderToneCurve,
} from '@hestia/model';
import { fmtNum, t, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
import { Icon } from '../../Icon.tsx';
import { DecimalField } from './DecimalField.tsx';
import { SelectField, ToggleField } from './fields.tsx';
import { GRADE_LIMITS, type Choice } from './limits.ts';
import { atmospherePatch, photoPatch } from './projectSettings.ts';

export const TONE_CURVE_KEYS: Record<RenderToneCurve, keyof Dict> = {
  aces: 'render.image.toneCurve.aces',
  agx: 'render.image.toneCurve.agx',
};

export const COLOR_LOOK_KEYS: Record<RenderColorLook, keyof Dict> = {
  neutral: 'render.image.look.neutral',
  natural: 'render.image.look.natural',
  architectural: 'render.image.look.architectural',
  warm: 'render.image.look.warm',
  cool: 'render.image.look.cool',
};

export const toneCurveOptions = (): Array<Choice<RenderToneCurve>> => {
  const lang = useI18n.getState().lang;
  return RENDER_TONE_CURVES.map((curve) => ({
    value: curve,
    label: t(lang, TONE_CURVE_KEYS[curve]),
    disabled: false,
  }));
};

export const colorLookOptions = (): Array<Choice<RenderColorLook>> => {
  const lang = useI18n.getState().lang;
  return RENDER_COLOR_LOOKS.map((look) => ({
    value: look,
    label: t(lang, COLOR_LOOK_KEYS[look]),
    disabled: false,
  }));
};

/** Resumo de uma linha do cabeçalho da seção Imagem. */
export function imageSummary(photo: RenderPhotoSettings = DEFAULT_RENDER_PHOTO): string {
  const lang = useI18n.getState().lang;
  const curve = photo.toneCurve === 'agx' ? 'AgX' : 'ACES';
  const look = t(lang, COLOR_LOOK_KEYS[photo.colorLook]);
  const hdr = fmtNum(photo.localTonemap, 2, lang);
  return t(lang, 'render.image.summary', { curve, look, hdr });
}

function Group({ id, label }: { id: string; label: string }): ReactElement {
  return (
    <div className="rp-field-head" data-group={id}>
      <span className="rp-label">{label}</span>
    </div>
  );
}

export interface ImageSectionProps {
  photo: RenderPhotoSettings;
  grade: RenderGradeSettings;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  onPreview?: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const ImageSection = memo(function ImageSection({
  photo,
  grade,
  disabled,
  disabledReason,
  onCommit,
  onPreview,
}: ImageSectionProps): ReactElement {
  const { t: tr } = useT();
  const neutralLook = photo.colorLook === 'neutral';
  return (
    <div className="rp-fields">
      <div className="rp-action-row">
        <button
          type="button"
          id="rp-photo-preset"
          className="rp-action-btn"
          disabled={disabled}
          title={disabledReason ?? tr('render.image.preset.hint')}
          onClick={() => onCommit(photoPatch({ ...RECOMMENDED_RENDER_PHOTO }), 'render.undo.photoPreset')}
        >
          <Icon name="sparkles" size={14} />
          <span>{tr('render.image.preset.label')}</span>
        </button>
      </div>

      <Group id="photo-hdr" label={tr('render.image.group.tone')} />
      <DecimalField
        id="rp-photo-local-tonemap"
        label={tr('render.image.localTonemap.label')}
        scope="project"
        value={photo.localTonemap}
        min={RENDER_PHOTO_LIMITS.localTonemapMin}
        max={RENDER_PHOTO_LIMITS.localTonemapMax}
        step={0.05}
        hint={tr('render.image.localTonemap.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(localTonemap) => onPreview?.(photoPatch({ localTonemap }))}
        onCommit={(localTonemap) => onCommit(photoPatch({ localTonemap }), 'render.undo.photoLocalTonemap')}
        onReset={() => onCommit(photoPatch({ localTonemap: DEFAULT_RENDER_PHOTO.localTonemap }), 'render.undo.resetPhotoLocalTonemap')}
      />
      <SelectField
        id="rp-photo-tone-curve"
        label={tr('render.image.toneCurve.label')}
        scope="project"
        value={photo.toneCurve}
        options={toneCurveOptions()}
        hint={tr('render.image.toneCurve.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(toneCurve) => onCommit(photoPatch({ toneCurve }), 'render.undo.photoToneCurve')}
        onReset={() => onCommit(photoPatch({ toneCurve: DEFAULT_RENDER_PHOTO.toneCurve }), 'render.undo.resetPhotoToneCurve')}
      />
      <SelectField
        id="rp-photo-color-look"
        label={tr('render.image.look.label')}
        scope="project"
        value={photo.colorLook}
        options={colorLookOptions()}
        hint={tr('render.image.look.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(colorLook) => onCommit(photoPatch({ colorLook }), 'render.undo.photoColorLook')}
        onReset={() => onCommit(photoPatch({ colorLook: DEFAULT_RENDER_PHOTO.colorLook }), 'render.undo.resetPhotoColorLook')}
      />
      <DecimalField
        id="rp-photo-look-strength"
        label={tr('render.image.lookStrength.label')}
        scope="project"
        value={photo.colorLookStrength}
        min={RENDER_PHOTO_LIMITS.lookStrengthMin}
        max={RENDER_PHOTO_LIMITS.lookStrengthMax}
        step={0.05}
        disabled={disabled || neutralLook}
        disabledReason={neutralLook ? tr('render.image.lookStrength.neutral') : disabledReason}
        onPreview={(colorLookStrength) => onPreview?.(photoPatch({ colorLookStrength }))}
        onCommit={(colorLookStrength) => onCommit(photoPatch({ colorLookStrength }), 'render.undo.photoLookStrength')}
        onReset={() => onCommit(photoPatch({ colorLookStrength: DEFAULT_RENDER_PHOTO.colorLookStrength }), 'render.undo.resetPhotoLookStrength')}
      />
      <ToggleField
        id="rp-grade-night-look"
        label={tr('render.image.nightLook.label')}
        scope="project"
        checked={grade.nightLook ?? true}
        hint={tr('render.image.nightLook.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(nightLook) => onCommit(atmospherePatch({ grade: { nightLook } }), 'render.undo.nightLook')}
        onReset={() => onCommit(atmospherePatch({ grade: { nightLook: true } }), 'render.undo.resetNightLook')}
      />

      <Group id="photo-wb" label={tr('render.image.group.whiteBalance')} />
      <ToggleField
        id="rp-photo-awb"
        label={tr('render.image.awb.label')}
        scope="project"
        checked={photo.autoWhiteBalance}
        hint={tr('render.image.awb.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(autoWhiteBalance) => onCommit(photoPatch({ autoWhiteBalance }), 'render.undo.photoAwb')}
        onReset={() => onCommit(photoPatch({ autoWhiteBalance: DEFAULT_RENDER_PHOTO.autoWhiteBalance }), 'render.undo.resetPhotoAwb')}
      />
      <DecimalField
        id="rp-image-temperature"
        label={tr('render.camera.temperature.label')}
        scope="project"
        value={grade.colorTemperature}
        min={GRADE_LIMITS.temperatureMin}
        max={GRADE_LIMITS.temperatureMax}
        step={GRADE_LIMITS.temperatureStep}
        unit="K"
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(colorTemperature) => onPreview?.(atmospherePatch({ grade: { colorTemperature } }))}
        onCommit={(colorTemperature) => onCommit(atmospherePatch({ grade: { colorTemperature } }), 'render.undo.temperature')}
        onReset={() =>
          onCommit(atmospherePatch({ grade: { colorTemperature: DEFAULT_RENDER_GRADE.colorTemperature } }), 'render.undo.resetTemperature')
        }
      />
      <DecimalField
        id="rp-image-temperature-strength"
        label={tr('render.camera.temperature.strength')}
        scope="project"
        value={grade.colorTemperatureStrength}
        min={GRADE_LIMITS.temperatureStrengthMin}
        max={GRADE_LIMITS.temperatureStrengthMax}
        step={GRADE_LIMITS.temperatureStrengthStep}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(colorTemperatureStrength) => onPreview?.(atmospherePatch({ grade: { colorTemperatureStrength } }))}
        onCommit={(colorTemperatureStrength) => onCommit(atmospherePatch({ grade: { colorTemperatureStrength } }), 'render.undo.temperatureStrength')}
        onReset={() =>
          onCommit(
            atmospherePatch({ grade: { colorTemperatureStrength: DEFAULT_RENDER_GRADE.colorTemperatureStrength } }),
            'render.undo.resetTemperatureStrength',
          )
        }
      />

      <Group id="photo-lens" label={tr('render.image.group.lens')} />
      <DecimalField
        id="rp-image-vignette"
        label={tr('render.camera.vignette')}
        scope="project"
        value={grade.vignette}
        min={0}
        max={1}
        step={0.05}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(vignette) => onPreview?.(atmospherePatch({ grade: { vignette } }))}
        onCommit={(vignette) => onCommit(atmospherePatch({ grade: { vignette } }), 'render.undo.vignette')}
        onReset={() => onCommit(atmospherePatch({ grade: { vignette: DEFAULT_RENDER_GRADE.vignette } }), 'render.undo.resetVignette')}
      />
      <DecimalField
        id="rp-photo-film-grain"
        label={tr('render.image.filmGrain.label')}
        scope="project"
        value={photo.filmGrain}
        min={RENDER_PHOTO_LIMITS.filmGrainMin}
        max={RENDER_PHOTO_LIMITS.filmGrainMax}
        step={0.05}
        hint={tr('render.image.filmGrain.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(filmGrain) => onPreview?.(photoPatch({ filmGrain }))}
        onCommit={(filmGrain) => onCommit(photoPatch({ filmGrain }), 'render.undo.photoFilmGrain')}
        onReset={() => onCommit(photoPatch({ filmGrain: DEFAULT_RENDER_PHOTO.filmGrain }), 'render.undo.resetPhotoFilmGrain')}
      />
      <DecimalField
        id="rp-photo-chromatic-aberration"
        label={tr('render.image.chromaticAberration.label')}
        scope="project"
        value={photo.chromaticAberration}
        min={RENDER_PHOTO_LIMITS.chromaticAberrationMin}
        max={RENDER_PHOTO_LIMITS.chromaticAberrationMax}
        step={0.05}
        hint={tr('render.image.chromaticAberration.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(chromaticAberration) => onPreview?.(photoPatch({ chromaticAberration }))}
        onCommit={(chromaticAberration) => onCommit(photoPatch({ chromaticAberration }), 'render.undo.photoChromaticAberration')}
        onReset={() =>
          onCommit(
            photoPatch({ chromaticAberration: DEFAULT_RENDER_PHOTO.chromaticAberration }),
            'render.undo.resetPhotoChromaticAberration',
          )
        }
      />
      <DecimalField
        id="rp-photo-lens-flare"
        label={tr('render.image.lensFlare.label')}
        scope="project"
        value={photo.lensFlare}
        min={RENDER_PHOTO_LIMITS.lensFlareMin}
        max={RENDER_PHOTO_LIMITS.lensFlareMax}
        step={0.05}
        hint={tr('render.image.lensFlare.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(lensFlare) => onPreview?.(photoPatch({ lensFlare }))}
        onCommit={(lensFlare) => onCommit(photoPatch({ lensFlare }), 'render.undo.photoLensFlare')}
        onReset={() => onCommit(photoPatch({ lensFlare: DEFAULT_RENDER_PHOTO.lensFlare }), 'render.undo.resetPhotoLensFlare')}
      />
      <DecimalField
        id="rp-photo-sun-glow"
        label={tr('render.image.sunGlow.label')}
        scope="project"
        value={photo.sunGlow ?? RENDER_SUN_FX_DEFAULTS.sunGlow}
        min={RENDER_PHOTO_LIMITS.sunFxMin}
        max={RENDER_PHOTO_LIMITS.sunFxMax}
        step={0.05}
        hint={tr('render.image.sunGlow.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(sunGlow) => onPreview?.(photoPatch({ sunGlow }))}
        onCommit={(sunGlow) => onCommit(photoPatch({ sunGlow }), 'render.undo.photoSunGlow')}
        onReset={() => onCommit(photoPatch({ sunGlow: RENDER_SUN_FX_DEFAULTS.sunGlow }), 'render.undo.resetPhotoSunGlow')}
      />
      <DecimalField
        id="rp-photo-sun-star"
        label={tr('render.image.sunStar.label')}
        scope="project"
        value={photo.sunStar ?? RENDER_SUN_FX_DEFAULTS.sunStar}
        min={RENDER_PHOTO_LIMITS.sunFxMin}
        max={RENDER_PHOTO_LIMITS.sunFxMax}
        step={0.05}
        hint={tr('render.image.sunStar.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(sunStar) => onPreview?.(photoPatch({ sunStar }))}
        onCommit={(sunStar) => onCommit(photoPatch({ sunStar }), 'render.undo.photoSunStar')}
        onReset={() => onCommit(photoPatch({ sunStar: RENDER_SUN_FX_DEFAULTS.sunStar }), 'render.undo.resetPhotoSunStar')}
      />
      <DecimalField
        id="rp-photo-sun-ghosts"
        label={tr('render.image.sunGhosts.label')}
        scope="project"
        value={photo.sunGhosts ?? RENDER_SUN_FX_DEFAULTS.sunGhosts}
        min={RENDER_PHOTO_LIMITS.sunFxMin}
        max={RENDER_PHOTO_LIMITS.sunFxMax}
        step={0.05}
        hint={tr('render.image.sunGhosts.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(sunGhosts) => onPreview?.(photoPatch({ sunGhosts }))}
        onCommit={(sunGhosts) => onCommit(photoPatch({ sunGhosts }), 'render.undo.photoSunGhosts')}
        onReset={() => onCommit(photoPatch({ sunGhosts: RENDER_SUN_FX_DEFAULTS.sunGhosts }), 'render.undo.resetPhotoSunGhosts')}
      />
      <DecimalField
        id="rp-photo-god-rays"
        label={tr('render.image.godRays.label')}
        scope="project"
        value={photo.godRays ?? 0}
        min={RENDER_PHOTO_LIMITS.godRaysMin}
        max={RENDER_PHOTO_LIMITS.godRaysMax}
        step={0.05}
        hint={tr('render.image.godRays.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(godRays) => onPreview?.(photoPatch({ godRays }))}
        onCommit={(godRays) => onCommit(photoPatch({ godRays }), 'render.undo.photoGodRays')}
        onReset={() => onCommit(photoPatch({ godRays: 0 }), 'render.undo.resetPhotoGodRays')}
      />
    </div>
  );
});
