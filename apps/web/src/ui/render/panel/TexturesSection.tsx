/**
 * Seção Texturas do painel Render (G-materiais).
 *
 * Grava em `Project.render.quality.textures` (teto de resolução ao carregar texturas) e
 * `Project.render.textures` (intensidade global do mapa normal e anti-repetição).
 */

import { memo, type ReactElement } from 'react';
import {
  DEFAULT_PROJECT_RENDER_QUALITY,
  DEFAULT_RENDER_TEXTURES,
  RENDER_TEXTURES_LIMITS,
  RENDER_TEXTURE_QUALITIES,
  type ProjectRender,
  type RenderDeepPartial,
  type RenderTextureQuality,
  type RenderTexturesSettings,
} from '@hestia/model';
import { fmtNum, t, useI18n, useT, type Dict } from '../../../editor/i18n.ts';
import { DecimalField } from './DecimalField.tsx';
import { SelectField, ToggleField } from './fields.tsx';
import type { Choice } from './limits.ts';
import { qualityTexturesPatch, texturesPatch } from './projectSettings.ts';

/** Chaves i18n da qualidade máxima das texturas. */
export const TEXTURE_QUALITY_KEYS: Record<RenderTextureQuality, keyof Dict> = {
  auto: 'render.textures.quality.auto',
  '2k': 'render.textures.quality.2k',
  '4k': 'render.textures.quality.4k',
  '8k': 'render.textures.quality.8k',
};

export const textureQualityOptions = (): Array<Choice<RenderTextureQuality>> => {
  const lang = useI18n.getState().lang;
  return RENDER_TEXTURE_QUALITIES.map((quality) => ({
    value: quality,
    label: t(lang, TEXTURE_QUALITY_KEYS[quality]),
    disabled: false,
  }));
};

/** Resumo de uma linha do cabeçalho da seção Texturas. */
export function texturesSummary(
  textureQuality: RenderTextureQuality,
  textures: RenderTexturesSettings = DEFAULT_RENDER_TEXTURES,
): string {
  const lang = useI18n.getState().lang;
  const quality = t(lang, TEXTURE_QUALITY_KEYS[textureQuality]);
  const normal = fmtNum(textures.normalStrength, 2, lang);
  const variation = t(lang, textures.antiTiling ? 'render.textures.variation.on' : 'render.textures.variation.off');
  return t(lang, 'render.textures.summary', { quality, normal, variation });
}

export interface TexturesSectionProps {
  textureQuality: RenderTextureQuality;
  textures: RenderTexturesSettings;
  disabled?: boolean;
  disabledReason?: string;
  onCommit: (patch: RenderDeepPartial<ProjectRender>, label: string) => void;
  onPreview: (patch: RenderDeepPartial<ProjectRender>) => void;
}

export const TexturesSection = memo(function TexturesSection({
  textureQuality,
  textures,
  disabled,
  disabledReason,
  onCommit,
  onPreview,
}: TexturesSectionProps): ReactElement {
  const { t: tr } = useT();
  return (
    <div className="rp-fields">
      <SelectField
        id="rp-textures-quality"
        label={tr('render.textures.quality.label')}
        scope="project"
        value={textureQuality}
        options={textureQualityOptions()}
        hint={tr('render.textures.quality.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(next) => onCommit(qualityTexturesPatch(next), 'render.undo.texturesQuality')}
        onReset={() => onCommit(qualityTexturesPatch(DEFAULT_PROJECT_RENDER_QUALITY.textures), 'render.undo.resetTexturesQuality')}
      />
      <DecimalField
        id="rp-textures-normal"
        label={tr('render.textures.normal.label')}
        scope="project"
        value={textures.normalStrength}
        min={RENDER_TEXTURES_LIMITS.normalStrengthMin}
        max={RENDER_TEXTURES_LIMITS.normalStrengthMax}
        step={0.05}
        unit="×"
        hint={tr('render.textures.normal.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onPreview={(normalStrength) => onPreview(texturesPatch({ normalStrength }))}
        onCommit={(normalStrength) => onCommit(texturesPatch({ normalStrength }), 'render.undo.texturesNormal')}
        onReset={() => onCommit(texturesPatch({ normalStrength: DEFAULT_RENDER_TEXTURES.normalStrength }), 'render.undo.resetTexturesNormal')}
      />
      <ToggleField
        id="rp-textures-antitiling"
        label={tr('render.textures.antiTiling.label')}
        scope="project"
        checked={textures.antiTiling}
        hint={tr('render.textures.antiTiling.hint')}
        disabled={disabled}
        disabledReason={disabledReason}
        onCommit={(antiTiling) => onCommit(texturesPatch({ antiTiling }), 'render.undo.texturesAntiTiling')}
        onReset={() => onCommit(texturesPatch({ antiTiling: DEFAULT_RENDER_TEXTURES.antiTiling }), 'render.undo.resetTexturesAntiTiling')}
      />
    </div>
  );
});
