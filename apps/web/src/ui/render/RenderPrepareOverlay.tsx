/**
 * Sobreposição "Preparando render…" sobre o palco até o primeiro quadro estável (Pilar 3).
 *
 * Exibe etapas reais (enviando cena → materiais e shaders → iluminação) e bloqueia interação de
 * câmera sobre o canvas até que a prévia esteja pronta. Zero estilos inline (`RenderStage.test.ts`).
 */

import type { ReactElement, SyntheticEvent } from 'react';
import { useT } from '../../editor/i18n.ts';
import type { RenderPrepareStep } from '../../render/session/types.ts';

export type EstadoEtapaPreparo = 'done' | 'active' | 'pending';

export interface EtapaPreparoVisual {
  id: 'scene' | 'shaders' | 'lighting';
  labelKey: 'rv_prepare_step_scene' | 'rv_prepare_step_shaders' | 'rv_prepare_step_lighting';
  state: EstadoEtapaPreparo;
}

/** Mapeia `RenderPrepareStep` nas 3 etapas exibidas ao usuário. */
export function etapasVisuaisDoPreparo(step: RenderPrepareStep | null): EtapaPreparoVisual[] {
  let activeIdx = 0;
  if (step === 'materiais-shaders') activeIdx = 1;
  else if (step === 'iluminacao' || step === 'primeiro-frame') activeIdx = 2;

  const estado = (idx: number): EstadoEtapaPreparo =>
    idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : 'pending';

  return [
    { id: 'scene', labelKey: 'rv_prepare_step_scene', state: estado(0) },
    { id: 'shaders', labelKey: 'rv_prepare_step_shaders', state: estado(1) },
    { id: 'lighting', labelKey: 'rv_prepare_step_lighting', state: estado(2) },
  ];
}

export interface RenderPrepareOverlayProps {
  step: RenderPrepareStep | null;
}

function bloquearEvento(e: SyntheticEvent): void {
  e.preventDefault();
  e.stopPropagation();
}

export function RenderPrepareOverlay({ step }: RenderPrepareOverlayProps): ReactElement {
  const { t } = useT();
  const etapas = etapasVisuaisDoPreparo(step);
  return (
    <div
      className="rv-prepare-overlay"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={t('rv_prepare_title')}
      tabIndex={-1}
      onPointerDown={bloquearEvento}
      onPointerMove={bloquearEvento}
      onPointerUp={bloquearEvento}
      onWheel={bloquearEvento}
      onKeyDown={bloquearEvento}
      onContextMenu={bloquearEvento}
    >
      <div className="rv-prepare-card">
        <div className="rv-prepare-head">
          <span className="rv-prepare-spinner" aria-hidden="true" />
          <strong className="rv-prepare-title">{t('rv_prepare_title')}</strong>
        </div>
        <ol className="rv-prepare-steps">
          {etapas.map((etapa) => (
            <li key={etapa.id} className="rv-prepare-step" data-step={etapa.id} data-state={etapa.state}>
              <span className="rv-prepare-dot" aria-hidden="true" />
              <span className="rv-prepare-label">{t(etapa.labelKey)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
