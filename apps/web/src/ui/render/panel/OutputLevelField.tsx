/**
 * Nível de qualidade da imagem final (0.2.8): Rápido / Bom / Alto / Máximo, cada um com o tempo
 * estimado em Full HD escalado pela resolução escolhida. Escolher um nível fixa o teto de amostras por
 * pixel; o número exato mora em "Avançado" (`OutputSection`). Valor digitado que não bate com nenhum
 * nível aparece como "Personalizado". O tempo é só estimativa (placa intermediária, 1080p) e o texto diz isso.
 */

import type { ReactElement } from 'react';
import { RENDER_OUTPUT_LEVELS, renderLevelSeconds, type RenderOutputLevel } from '@hestia/model';
import { useT, type Dict } from '../../../editor/i18n.ts';
import { Frame } from './Frame.tsx';

const LEVEL_KEYS: Record<RenderOutputLevel, keyof Dict> = {
  draft: 'render.output.quality.draft',
  good: 'render.output.quality.good',
  high: 'render.output.quality.high',
  max: 'render.output.quality.max',
  custom: 'render.output.quality.custom',
};

export interface OutputLevelFieldProps {
  /** Nível atual (já derivado das amostras). */
  level: RenderOutputLevel;
  samples: number;
  width: number;
  height: number;
  disabled?: boolean;
  disabledReason?: string;
  onSelect: (level: Exclude<RenderOutputLevel, 'custom'>, samples: number) => void;
  onReset?: () => void;
}

export function OutputLevelField(props: OutputLevelFieldProps): ReactElement {
  const { level, samples, width, height, disabled, disabledReason, onSelect, onReset } = props;
  const { t } = useT();
  const label = t('render.output.quality');
  return (
    <Frame
      id="rp-quality-level"
      label={label}
      scope="project"
      hint={t('render.output.quality.etaNote')}
      disabled={disabled}
      disabledReason={disabledReason}
      onReset={onReset}
    >
      <div id="rp-quality-level" className="rp-levels" role="radiogroup" aria-label={label}>
        {RENDER_OUTPUT_LEVELS.map((item) => {
          const checked = level === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              id={`rp-quality-${item.id}`}
              className={`rp-level${checked ? ' is-active' : ''}`}
              aria-checked={checked}
              disabled={disabled}
              data-level={item.id}
              onClick={() => onSelect(item.id, item.samples)}
            >
              <span className="rp-level-name">{t(LEVEL_KEYS[item.id])}</span>
              <span className="rp-level-eta">{t('render.output.quality.eta', { n: renderLevelSeconds(item.id, width, height) })}</span>
            </button>
          );
        })}
      </div>
      {level === 'custom' ? (
        <p className="rp-hint" id="rp-quality-custom" data-testid="quality-custom">
          {t('render.output.quality.customLine', { name: t(LEVEL_KEYS.custom), n: samples })}
        </p>
      ) : null}
    </Frame>
  );
}
