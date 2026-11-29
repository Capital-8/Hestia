/**
 * Conector da faixa inferior de Cenas/Vídeo (`CenasLista`) na `RenderView`.
 */

import type { ReactElement } from 'react';
import {
  DEFAULT_RENDER_VIDEO,
  renderOf,
  type ProjectRender,
  type RenderSavedView,
  type RenderVideoSettings,
} from '@hestia/model';
import type { RenderCamera } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import {
  alternarFaixaCenasRender,
  definirModoFaixaCenasRender,
  gerarVideoRender,
  limparAvisoVideoRender,
  type RenderScenesStripMode,
} from '../../editor/renderView.ts';
import {
  duplicarVista,
  removerVista,
  renomearVista,
  reordenarVistas,
  slotLivre,
  vistasDoProjeto,
} from '../../render/camera/vistas.ts';
import { CenasLista, type FaixaCenasModo } from './CenasLista.tsx';
import type { RenderPanelScenesProps } from './panel/ScenesPanelSection.tsx';

export function montarPanelScenesProps(opts: {
  views: readonly RenderSavedView[] | undefined;
  stripOpen: boolean;
  stripMode: RenderScenesStripMode;
  readOnly: boolean;
  videoBlocked: boolean;
  ffmpegAvailable: boolean;
  lerVistaSlot: (slot: number) => RenderCamera | null;
  irParaCenaSuave: (camera: RenderCamera) => void;
  salvarVistaSlot: (slot: number) => void;
}): RenderPanelScenesProps {
  const { views, stripOpen, stripMode, readOnly, videoBlocked, ffmpegAvailable, lerVistaSlot, irParaCenaSuave, salvarVistaSlot } = opts;
  return {
    cenas: vistasDoProjeto(views),
    stripOpen,
    stripMode,
    readOnly,
    videoBlocked,
    ffmpegAvailable,
    onGoTo: (slot) => {
      const camera = lerVistaSlot(slot);
      if (camera) irParaCenaSuave(camera);
    },
    onSaveNew: () => {
      if (readOnly) return;
      const slot = slotLivre(views);
      if (slot) salvarVistaSlot(slot);
    },
    onToggleStrip: () => alternarFaixaCenasRender(),
    onSetStripMode: (mode) => definirModoFaixaCenasRender(mode),
    onGenerateVideo: gerarVideoRender,
  };
}

export interface RenderCenasDockProps {
  render: ProjectRender;
  scenesStripMode: FaixaCenasModo;
  scenesStripOpen: boolean;
  videoBloqueado: boolean;
  ffmpegAvailable: boolean;
  videoNotice: string | null;
  somenteLeitura: boolean;
  transicaoSuave: boolean;
  setTransicaoSuave: (v: boolean) => void;
  lerVistaSlot: (slot: number) => RenderCamera | null;
  irParaCenaSuave: (camera: RenderCamera) => void;
  salvarVistaSlot: (slot: number) => void;
  onDefinirCamera: (camera: RenderCamera) => void;
  onPreverAtmosphereHour: (hour: number) => void;
  onPreverFocusDof?: (focusDistanceM?: number, apertureFStop?: number) => void;
  cameraAtual?: () => RenderCamera | null;
  horaAtual?: number;
  focoAtual?: number;
  selectedKeyframeId?: string | null;
  onSelectKeyframe?: (id: string | null) => void;
  onAbrirComponentes: () => void;
}

export function RenderCenasDock(props: RenderCenasDockProps): ReactElement {
  const {
    render,
    scenesStripMode,
    scenesStripOpen,
    videoBloqueado,
    ffmpegAvailable,
    videoNotice,
    somenteLeitura,
    transicaoSuave,
    setTransicaoSuave,
    lerVistaSlot,
    irParaCenaSuave,
    salvarVistaSlot,
    onDefinirCamera,
    onPreverAtmosphereHour,
    onPreverFocusDof,
    cameraAtual,
    horaAtual,
    focoAtual,
    selectedKeyframeId,
    onSelectKeyframe,
    onAbrirComponentes,
  } = props;

  return (
    <CenasLista
      cenas={vistasDoProjeto(render.views)}
      modo={scenesStripMode}
      recolhida={!scenesStripOpen}
      transicaoSuave={transicaoSuave}
      video={render.video ?? DEFAULT_RENDER_VIDEO}
      videoBloqueado={videoBloqueado}
      ffmpegAvailable={ffmpegAvailable}
      videoNotice={videoNotice}
      cameraAtual={cameraAtual}
      horaAtual={horaAtual}
      focoAtual={focoAtual}
      selectedKeyframeId={selectedKeyframeId}
      onSelectKeyframe={onSelectKeyframe}
      irPara={(slot) => {
        const camera = lerVistaSlot(slot);
        if (camera) irParaCenaSuave(camera);
      }}
      salvarNova={() => {
        if (somenteLeitura) return;
        const slot = slotLivre(render.views);
        if (slot) salvarVistaSlot(slot);
      }}
      regravar={(slot) => salvarVistaSlot(slot)}
      renomear={(slot, nome) => {
        if (somenteLeitura) return;
        editor.store.exec({ type: 'setRender', patch: { views: renomearVista(renderOf(editor.project).views, slot, nome) } }, 'rv_view_save');
      }}
      duplicar={(slot) => {
        if (somenteLeitura) return;
        editor.store.exec({ type: 'setRender', patch: { views: duplicarVista(renderOf(editor.project).views, slot) } }, 'rv_view_save');
      }}
      reordenar={(origemSlot, destinoSlot) => {
        if (somenteLeitura) return;
        editor.store.exec({ type: 'setRender', patch: { views: reordenarVistas(renderOf(editor.project).views, origemSlot, destinoSlot) } }, 'rv_view_save');
      }}
      excluir={(slot) => {
        if (somenteLeitura) return;
        editor.store.exec({ type: 'setRender', patch: { views: removerVista(renderOf(editor.project).views, slot) } }, 'rv_view_save');
      }}
      aoAlternarModo={(m) => definirModoFaixaCenasRender(m)}
      aoAlternarRecolhida={() => alternarFaixaCenasRender()}
      aoAlternarTransicaoSuave={setTransicaoSuave}
      aoMudarVideo={(video: RenderVideoSettings) => {
        if (somenteLeitura) return;
        editor.store.exec({ type: 'setRender', patch: { video } }, 'rv_video_mode');
      }}
      aoPreverFrameVideo={(camera, hour, focusDistanceM, apertureFStop) => {
        onDefinirCamera(camera);
        if (hour !== undefined) onPreverAtmosphereHour(hour);
        if (focusDistanceM !== undefined || apertureFStop !== undefined) {
          onPreverFocusDof?.(focusDistanceM, apertureFStop);
        }
      }}
      aoGerarVideo={gerarVideoRender}
      aoAbrirComponentes={onAbrirComponentes}
      aoLimparAvisoVideo={limparAvisoVideoRender}
    />
  );
}
