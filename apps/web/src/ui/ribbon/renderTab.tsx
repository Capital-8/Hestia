/**
 * Faixa contextual da view Render (F1.13; `UI §3.2`). Quatro painéis — Navegação, Captura, Galeria e
 * Sessão — com os mesmos comandos do HUD. Panorama e Vídeo aparecem **desabilitados com o selo v2**
 * (roteiro visível, capacidade não prometida). Nenhuma ferramenta de modelagem aqui.
 */

import type { ReactElement } from 'react';
import { t, useT, type Lang } from '../../editor/i18n.ts';
import {
  alternarFaixaCenasRender,
  alternarGaleriaRender,
  alternarPausaRender,
  capturarRender,
  definirModoFaixaCenasRender,
  definirModoRender,
  enquadrarRender,
  reporCameraRender,
  useRenderView,
} from '../../editor/renderView.ts';
import { activateView, closeTab } from '../../editor/viewTabActions.ts';
import { renderHabilitado } from '../../editor/recursos.ts';
import { Icon } from '../Icon.tsx';
import type { ContextTab } from './context.ts';

/** Aba contextual Render; o conteúdo é desenhado por `RenderRibbonPanels`. */
export function renderRibbonTab(lang: Lang): ContextTab {
  return { key: 'render', tab: { id: 'ctx', label: t(lang, 'rv_tab_render'), panels: [] } };
}

/** Abre a view Render (singleton) já no modo galeria. */
export function abrirGaleriaDaFaixa(): void {
  if (!renderHabilitado()) return;
  activateView({ kind: 'render' });
  alternarGaleriaRender();
}

/** Painel mostrado quando outra aba da faixa é escolhida com a view Render ativa (U1). */
export function RenderBlockedPanel({ onBack }: { onBack: () => void }): ReactElement {
  const { t: tr } = useT();
  return (
    <div className="rb-panel" role="group" aria-label={tr('rv_ribbon_blocked_title')}>
      <div className="rb-cols">
        <div className="rb-stack">
          <strong>{tr('rv_ribbon_blocked_title')}</strong>
          <span className="rb-blocked-text">{tr('rv_ribbon_blocked_body')}</span>
          <button type="button" className="rb-btn rb-small" onClick={onBack}>
            {tr('rv_ribbon_back')}
          </button>
        </div>
      </div>
      <div className="rb-title">{tr('rv_ribbon_blocked_title')}</div>
    </div>
  );
}

export function RenderRibbonPanels(): ReactElement {
  const { t: tr } = useT();
  const navMode = useRenderView((s) => s.navMode);
  const paused = useRenderView((s) => s.paused);
  const gallery = useRenderView((s) => s.gallery);
  const scenesStripOpen = useRenderView((s) => s.scenesStripOpen);
  const scenesStripMode = useRenderView((s) => s.scenesStripMode);
  const backend = useRenderView((s) => s.backend);
  const state = useRenderView((s) => s.state);
  const capturaBloqueada = backend !== 'ready'
    ? tr('rv_capture_blocked_backend')
    : state === 'rendering-still' ? tr('rv_capture_blocked_rendering') : null;

  return (
    <>
      <div className="rb-panel" role="group" aria-label={tr('rv_ribbon_nav')}>
        <div className="rb-cols">
          <div className="rb-stack">
            <button type="button" className={`rb-btn rb-small rb-iconly${navMode === 'orbit' ? ' on' : ''}`} aria-pressed={navMode === 'orbit'} title={tr('rv_nav_orbit')} aria-label={tr('rv_nav_orbit')} onClick={() => definirModoRender('orbit')}>
              <Icon name="rotate" size={16} />
            </button>
            <button type="button" className={`rb-btn rb-small rb-iconly${navMode === 'fly' ? ' on' : ''}`} aria-pressed={navMode === 'fly'} title={tr('rv_nav_fly')} aria-label={tr('rv_nav_fly')} onClick={() => definirModoRender('fly')}>
              <Icon name="move" size={16} />
            </button>
          </div>
          <div className="rb-stack">
            <button type="button" className="rb-btn rb-small rb-iconly" title={tr('rv_nav_fit')} aria-label={tr('rv_nav_fit')} onClick={enquadrarRender}>
              <Icon name="fit" size={16} />
            </button>
            <button type="button" className="rb-btn rb-small rb-iconly" title={tr('rv_nav_reset')} aria-label={tr('rv_nav_reset')} onClick={reporCameraRender}>
              <Icon name="home" size={16} />
            </button>
          </div>
        </div>
        <div className="rb-title">{tr('rv_ribbon_nav')}</div>
      </div>

      <div className="rb-panel" role="group" aria-label={tr('rv_ribbon_capture')}>
        <div className="rb-cols">
          <button type="button" className="rb-btn rb-large" title={capturaBloqueada ?? tr('rv_capture_still')} aria-label={tr('rv_capture_still')} disabled={!!capturaBloqueada} onClick={capturarRender}>
            <Icon name="render" size={28} />
            <span className="rb-lbl">{tr('rv_capture_still')}</span>
          </button>
          <div className="rb-stack">
            <button type="button" className="rb-btn rb-small rb-iconly rb-soon" disabled title={`${tr('rv_capture_panorama')} — ${tr('rv_badge_v2')}`} aria-label={`${tr('rv_capture_panorama')} (${tr('rv_badge_v2')})`}>
              <Icon name="cube" size={16} />
              <em className="rb-v2">{tr('rv_badge_v2')}</em>
            </button>
            <button
              type="button"
              className={`rb-btn rb-small rb-iconly${scenesStripOpen && scenesStripMode === 'video' ? ' on' : ''}`}
              aria-pressed={scenesStripOpen && scenesStripMode === 'video'}
              title={tr('rv_video_mode')}
              aria-label={tr('rv_capture_video')}
              onClick={() => definirModoFaixaCenasRender('video')}
            >
              <Icon name="play" size={16} />
            </button>
          </div>
        </div>
        <div className="rb-title">{tr('rv_ribbon_capture')}</div>
      </div>

      <div className="rb-panel" role="group" aria-label={tr('rv_ribbon_gallery')}>
        <div className="rb-cols">
          <button type="button" className={`rb-btn rb-large${gallery ? ' on' : ''}`} aria-pressed={gallery} title={tr('rv_gallery_open')} aria-label={tr('rv_gallery_open')} onClick={abrirGaleriaDaFaixa}>
            <Icon name="sheet" size={28} />
            <span className="rb-lbl">{tr('rv_ribbon_gallery')}</span>
          </button>
          <div className="rb-stack">
            <button
              type="button"
              className={`rb-btn rb-small rb-iconly${scenesStripOpen ? ' on' : ''}`}
              aria-pressed={scenesStripOpen}
              title={tr('rv_scenes_strip_toggle')}
              aria-label={tr('rv_scenes_strip_toggle')}
              onClick={() => alternarFaixaCenasRender()}
            >
              <Icon name="render" size={16} />
            </button>
          </div>
        </div>
        <div className="rb-title">{tr('rv_ribbon_gallery')}</div>
      </div>

      <div className="rb-panel" role="group" aria-label={tr('rv_ribbon_session')}>
        <div className="rb-cols">
          <div className="rb-stack">
            <button type="button" className={`rb-btn rb-small rb-iconly${paused ? ' on' : ''}`} aria-pressed={paused} title={tr(paused ? 'rv_session_resume' : 'rv_session_pause')} aria-label={tr(paused ? 'rv_session_resume' : 'rv_session_pause')} onClick={alternarPausaRender}>
              <Icon name={paused ? 'play' : 'pause'} size={16} />
            </button>
            <button type="button" className="rb-btn rb-small rb-iconly" title={tr('rv_session_close')} aria-label={tr('rv_session_close')} onClick={() => closeTab({ kind: 'render' })}>
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
        <div className="rb-title">{tr('rv_ribbon_session')}</div>
      </div>
    </>
  );
}
