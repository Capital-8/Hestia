/**
 * Faixa inferior recolhível de **Cenas salvas** e **Modo vídeo** (`G-video`).
 *
 * Acoplada abaixo do `<RenderStage />` dentro de `.rv-main` (não sobrepõe o HUD nem o botão "i").
 * Mostra miniatura capturada da prévia, nome, data/hora, atalho Ctrl+1…9 nos 9 primeiros slots,
 * botão `+ Nova cena` no início, arrastar para reordenar e menu de contexto (renomear, regravar,
 * duplicar, excluir) até 24 cenas.
 */

import { useState, type ReactElement } from 'react';
import { DEFAULT_RENDER_VIDEO, RENDER_MAX_SAVED_VIEWS, type RenderSavedView, type RenderVideoSettings } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { VideoStrip } from './VideoStrip.tsx';

export type FaixaCenasModo = 'scenes' | 'video';

export interface CenasListaProps {
  cenas: readonly RenderSavedView[];
  modo?: FaixaCenasModo;
  recolhida?: boolean;
  transicaoSuave?: boolean;
  video?: RenderVideoSettings;
  videoBloqueado?: boolean;
  ffmpegAvailable?: boolean;
  videoNotice?: string | null;
  cameraAtual?: () => SceneCamera | null;
  horaAtual?: number;
  focoAtual?: number;
  selectedKeyframeId?: string | null;
  onSelectKeyframe?: (id: string | null) => void;
  irPara: (slot: number) => void;
  salvarNova: () => void;
  regravar: (slot: number) => void;
  renomear: (slot: number, nome: string) => void;
  duplicar?: (slot: number) => void;
  reordenar?: (origemSlot: number, destinoSlot: number) => void;
  excluir: (slot: number) => void;
  aoAlternarModo?: (modo: FaixaCenasModo) => void;
  aoAlternarRecolhida?: () => void;
  aoAlternarTransicaoSuave?: (suave: boolean) => void;
  aoMudarVideo?: (video: RenderVideoSettings) => void;
  aoPreverFrameVideo?: (camera: SceneCamera, hour?: number, focusDistanceM?: number, apertureFStop?: number) => void;
  aoGerarVideo?: () => void;
  aoAbrirComponentes?: () => void;
  aoLimparAvisoVideo?: () => void;
}

/** "HH:MM" da hora decimal. */
export function horaDaCena(hora: number | undefined): string {
  if (hora === undefined || !Number.isFinite(hora)) return '—';
  const h = Math.floor(((hora % 24) + 24) % 24);
  const m = Math.round((hora - Math.floor(hora)) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Nome exibido (o salvo ou "Cena N"). */
export function nomeDaCena(cena: RenderSavedView, padrao: (slot: number) => string): string {
  return cena.name ?? padrao(cena.slot);
}

export function CenasLista(props: CenasListaProps): ReactElement {
  const {
    cenas,
    modo = 'scenes',
    recolhida = false,
    transicaoSuave = true,
    video,
    videoBloqueado = false,
    ffmpegAvailable = false,
    videoNotice = null,
    cameraAtual,
    horaAtual,
    focoAtual,
    selectedKeyframeId,
    onSelectKeyframe,
    irPara,
    salvarNova,
    regravar,
    renomear,
    duplicar,
    reordenar,
    excluir,
    aoAlternarModo,
    aoAlternarRecolhida,
    aoAlternarTransicaoSuave,
    aoMudarVideo,
    aoPreverFrameVideo,
    aoGerarVideo,
    aoAbrirComponentes,
    aoLimparAvisoVideo,
  } = props;
  const { t } = useT();
  const [menuSlot, setMenuSlot] = useState<number | null>(null);
  const [dragSlot, setDragSlot] = useState<number | null>(null);

  const padrao = (slot: number): string => t('rv_cena_padrao', { n: String(slot) });
  const podeAdicionar = cenas.length < RENDER_MAX_SAVED_VIEWS;

  const abrirRenomear = (cena: RenderSavedView): void => {
    setMenuSlot(null);
    const nome = globalThis.prompt?.(t('rv_cenas_renomear'), nomeDaCena(cena, padrao));
    if (nome !== null && nome !== undefined) renomear(cena.slot, nome);
  };

  if (recolhida) {
    return (
      <section className="rv-cenas-strip rv-cenas-strip-collapsed" aria-label={t('rv_cenas_titulo')} data-testid="scenes-strip">
        <div className="rv-cenas-bar">
          <button type="button" className="rv-cenas-btn" aria-expanded={false} onClick={aoAlternarRecolhida}>
            <span>{t('rv_cenas_titulo')} ({cenas.length})</span>
            <Icon name="chevronRight" size={13} />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rv-cenas-strip" aria-label={t('rv_cenas_titulo')} data-testid="scenes-strip" data-mode={modo}>
      <header className="rv-cenas-bar">
        <div className="rv-cenas-tabs">
          <button
            type="button"
            className={`rv-cenas-tab${modo === 'scenes' ? ' on' : ''}`}
            aria-pressed={modo === 'scenes'}
            onClick={() => aoAlternarModo?.('scenes')}
          >
            {t('rv_cenas_titulo')} ({cenas.length})
          </button>
          <button
            type="button"
            id="rv-tab-video-mode"
            className={`rv-cenas-tab${modo === 'video' ? ' on' : ''}`}
            aria-pressed={modo === 'video'}
            onClick={() => aoAlternarModo?.('video')}
          >
            <Icon name="film" size={13} />
            <span>{t('rv_video_mode')}</span>
          </button>
        </div>

        <div className="rv-cenas-tools">
          {modo === 'scenes' && aoAlternarTransicaoSuave ? (
            <label className="rv-cenas-smooth">
              <input
                type="checkbox"
                checked={transicaoSuave}
                onChange={(e) => aoAlternarTransicaoSuave(e.target.checked)}
              />
              <span>{t('rv_cenas_transicao_suave')}</span>
            </label>
          ) : null}
          {aoAlternarRecolhida ? (
            <button
              type="button"
              className="rv-cenas-btn"
              aria-expanded
              title={t('rv_scenes_strip_toggle')}
              aria-label={t('rv_scenes_strip_toggle')}
              onClick={aoAlternarRecolhida}
            >
              <Icon name="chevronDown" size={14} />
            </button>
          ) : null}
        </div>
      </header>

      {modo === 'video' ? (
        <VideoStrip
          cenas={cenas}
          video={video ?? DEFAULT_RENDER_VIDEO}
          disabled={videoBloqueado}
          ffmpegAvailable={ffmpegAvailable}
          videoNotice={videoNotice}
          cameraAtual={cameraAtual}
          horaAtual={horaAtual}
          focoAtual={focoAtual}
          selectedKeyframeId={selectedKeyframeId}
          onSelectKeyframe={onSelectKeyframe}
          onChangeVideo={(next) => aoMudarVideo?.(next)}
          onPreverFrame={(cam, hour, focusDistanceM, apertureFStop) =>
            aoPreverFrameVideo?.(cam, hour, focusDistanceM, apertureFStop)
          }
          onGerarVideo={() => aoGerarVideo?.()}
          onOpenOptionalComponents={aoAbrirComponentes}
          onDismissNotice={aoLimparAvisoVideo}
        />
      ) : (
        <ol className="rv-cenas-track">
          <li className="rv-cenas-add-item">
            <button
              type="button"
              id="rv-cenas-add"
              className="rv-cenas-add-card"
              onClick={salvarNova}
              disabled={!podeAdicionar}
              title={t('rv_cenas_nova_dica')}
            >
              <span className="rv-cenas-add-plus"><Icon name="plus" size={15} /></span>
              <span>{t('rv_cenas_nova').replace(/^\+\s*/, '')}</span>
            </button>
          </li>

          {cenas.length === 0 ? <li className="rv-cenas-vazia">{t('rv_cenas_vazia')}</li> : null}

          {cenas.map((cena) => {
            const titulo = nomeDaCena(cena, padrao);
            const quando = cena.atmosphere
              ? `${cena.atmosphere.date} ${horaDaCena(cena.atmosphere.timeOfDay)}`
              : t('rv_cenas_so_camera');
            const menuAberto = menuSlot === cena.slot;
            return (
              <li
                key={cena.slot}
                className={`rv-cenas-card${dragSlot === cena.slot ? ' dragging' : ''}`}
                data-slot={cena.slot}
                draggable={Boolean(reordenar)}
                onDragStart={() => setDragSlot(cena.slot)}
                onDragOver={(e) => {
                  if (reordenar) e.preventDefault();
                }}
                onDrop={() => {
                  if (dragSlot !== null && dragSlot !== cena.slot) {
                    reordenar?.(dragSlot, cena.slot);
                  }
                  setDragSlot(null);
                }}
                onDragEnd={() => setDragSlot(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenuSlot(menuAberto ? null : cena.slot);
                }}
              >
                <button
                  type="button"
                  className="rv-cenas-ir"
                  onClick={() => {
                    setMenuSlot(null);
                    irPara(cena.slot);
                  }}
                  title={t('rv_cenas_ir')}
                >
                  <div className="rv-cenas-thumb-wrap">
                    {cena.thumb ? (
                      <img className="rv-cenas-thumb" src={cena.thumb} alt={titulo} />
                    ) : (
                      <span className="rv-cenas-thumb-empty" aria-hidden="true">
                        {cena.slot}
                      </span>
                    )}
                    <span className="rv-cenas-slot" title={cena.slot <= 9 ? `Ctrl+${cena.slot}` : undefined}>
                      {cena.slot}
                    </span>
                  </div>
                  <div className="rv-cenas-meta">
                    <span className="rv-cenas-nome">{titulo}</span>
                    <span className="rv-cenas-quando">{quando}</span>
                  </div>
                </button>

                <button
                  type="button"
                  className="rv-cenas-more"
                  aria-label={t('rv_cenas_menu_acoes')}
                  aria-expanded={menuAberto}
                  onClick={() => setMenuSlot(menuAberto ? null : cena.slot)}
                >
                  ⋯
                </button>

                {menuAberto ? (
                  <div className="rv-cenas-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => abrirRenomear(cena)}>
                      {t('rv_cenas_renomear')}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuSlot(null);
                        regravar(cena.slot);
                      }}
                    >
                      {t('rv_cenas_regravar')}
                    </button>
                    {duplicar ? (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={!podeAdicionar}
                        onClick={() => {
                          setMenuSlot(null);
                          duplicar(cena.slot);
                        }}
                      >
                        {t('rv_cenas_duplicar')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuSlot(null);
                        excluir(cena.slot);
                      }}
                    >
                      {t('rv_cenas_excluir')}
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
