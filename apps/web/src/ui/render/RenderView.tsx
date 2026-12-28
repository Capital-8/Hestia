/**
 * Composição da view Render (F1.13/F1.14; `UI §2`/`§4`). Palco inteiro: canvas + HUD + painel de
 * settings, sem docks, sem barra de opções e sem gizmos. A aba é singleton (`editor/openViews.ts`).
 *
 * A sessão real (F1.12) é ligada por `render/integracao/sessaoView.ts`: abrir a aba sobe o
 * supervisor/backend, faz `hello`/`welcome`, envia snapshot/settings/câmera e espera o primeiro frame;
 * fechar manda `bye`. `sessao`/`capacidades` continuam aceitos por props para teste/override.
 *
 * Nenhum estilo inline: toda a folha é `renderView.css` (classes `rv-*`/`rp-*`; tokens do app).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import {
  RENDER_DESKTOP_LIMITS,
  localizacaoNaoDefinida,
  renderBlockStatus,
  renderOf,
  solDoProjeto,
  type ProjectRender,
  type RenderDeepPartial,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useI18n, useT } from '../../editor/i18n.ts';
import { useOptionalComponents } from '../../editor/optionalComponents.ts';
import { useUi } from '../../editor/state.ts';
import {
  alternarGaleriaRender,
  alternarPausaRender,
  capturarRender,
  definirAbaPainelRender,
  larguraPainel,
  useRenderView,
} from '../../editor/renderView.ts';
import { capacidadesDoStage, deveAbrirSessaoDaView, integracaoRenderView } from '../../render/integracao/sessaoView.ts';
import type { RenderHudBackend } from './RenderHud.tsx';
import { cameraInicial } from '../../render/camera/orbit.ts';
import { statusFfmpegHost } from '../../render/portaTauri.ts';
import { RenderCenasDock, montarPanelScenesProps } from './RenderCenasDock.tsx';
import { RenderStage, type RenderStageCapacidades, type RenderStageSessao } from './RenderStage.tsx';
import { ResultadoCaptura } from './ResultadoCaptura.tsx';
import { abrirBlenderRender } from '../dialogs/blenderRenderAberto.ts';
import { RenderPanel, type RenderPanelLuminarias, type RenderPanelRender, type RenderPanelResetSectionId, type RenderPanelStatus, type RenderPanelUiState } from './panel/RenderPanel.tsx';
import type { RenderPanelSession } from './panel/QualitySection.tsx';
import { agruparLuminarias } from './panel/luminarias.ts';
import { aplicarLuzDaInstancia } from '../componentFotometria.ts';
import type { RenderPanelCapabilities } from './panel/OutputSection.tsx';
import { GaleriaRender } from './galeria/GaleriaRender.tsx';
import { resetarSecaoRender, useRenderViewAtalhos, useRenderViewMaterials } from './useRenderViewMaterials.ts';
import { useRenderViewCenasCeu } from './useRenderViewCenasCeu.ts';
import { useRenderViewVideoPath } from './useRenderViewVideoPath.ts';
import './renderView.css';
import { AvisoCaixaCorte } from './AvisoCaixaCorte.tsx';
import { FalhaNoPalco } from './FalhaNoPalco.tsx';
import { textosDoHud } from './textosDoHud.ts';

/** O que a composição aceita de fora (teste/override); em produção a integração fornece tudo. */
export interface RenderViewProps {
  sessao?: RenderStageSessao;
  capacidades?: RenderStageCapacidades;
  painelStatus?: RenderPanelStatus;
  painelCapabilities?: RenderPanelCapabilities;
  /** A aba Render é a ativa? Inativa mantém sessão/backend e só pausa a prévia (`UI §3.4`). */
  ativa?: boolean;
  /** Força o modo galeria a partir de fora (teste/override); em produção vem da casca (`renderView.ts`). */
  galeria?: boolean;
}

const statusDoPainel = (state: RenderPanelStatus['state'], backend: RenderPanelStatus['backend'], message: string): RenderPanelStatus => ({ state, backend, message });

/** Só o primeiro paint, antes do efeito de abertura: nenhuma ação, nenhuma cena inventada. */
const SESSAO_PENDENTE: RenderStageSessao = {
  primeiroFrameApresentado: () => undefined,
  definirCamera: () => undefined,
  cameraAtual: () => cameraInicial(null),
  cameraInicialDaSessao: () => cameraInicial(null),
  caixaDaCenaAtual: () => null,
  definirModo: () => undefined,
};

export function RenderView({ sessao, capacidades: capacidadesProp, painelStatus, painelCapabilities, ativa = true, galeria }: RenderViewProps): ReactElement {
  const { t } = useT();
  const lang = useI18n((st) => st.lang);
  const projeto = useProject();
  const s = useRenderView();
  // OIDN embutido no instalador conta como presente: sem o aviso "instalar IA" (o filtro roda ligado por padrão).
  const aiDenoiseInstalled = useOptionalComponents((st) => st.oidn.installed || st.oidn.bundled === true);
  const ffmpegInstalled = useOptionalComponents((st) => st.ffmpeg.installed);
  const refreshOptionalComponents = useOptionalComponents((st) => st.refresh);
  const [systemFfmpeg, setSystemFfmpeg] = useState(false);
  const [transicaoSuave, setTransicaoSuave] = useState(true);
  const galeriaAberta = galeria ?? s.gallery;

  const integracao = useMemo(() => integracaoRenderView(), []);
  const render = useMemo(() => renderOf(projeto), [projeto]);
  const somenteLeitura = renderBlockStatus(projeto) === 'newer';
  const activeTab = s.panel.activeTab ?? 'quality';
  const { handlePickPixel, handleDropMaterial, panelMaterials } = useRenderViewMaterials({
    integracao,
    projeto,
    lang,
    s,
    materialsTabAtiva: activeTab === 'materials',
    somenteLeitura,
  });

  useRenderViewAtalhos(ativa);

  useEffect(() => {
    void refreshOptionalComponents();
  }, [refreshOptionalComponents]);

  useEffect(() => {
    let cancelado = false;
    void statusFfmpegHost()
      .then((st) => {
        if (!cancelado) setSystemFfmpeg(st.available);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, []);

  const ffmpegAvailable = ffmpegInstalled || systemFfmpeg;
  const capacidades = capacidadesProp ?? capacidadesDoStage(s.capacidades);
  const sessaoEfetiva = sessao ?? integracao.sessaoOuNula();
  // M3: puxador do painel; a largura vive na casca e é salva junto com a sessão (280–420 px).
  const arrastePainel = useRef<{ x: number; width: number } | null>(null);
  const definirLarguraPainel = (width: number): void => {
    useRenderView.setState((cur) => ({ panel: { ...cur.panel, width: larguraPainel(width) } }));
  };
  const puxarPainel = (e: ReactPointerEvent<HTMLDivElement>): void => {
    arrastePainel.current = { x: e.clientX, width: s.panel.width };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const moverPuxador = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const inicio = arrastePainel.current;
    if (!inicio) return;
    definirLarguraPainel(inicio.width + (inicio.x - e.clientX));
  };
  const soltarPuxador = (e: ReactPointerEvent<HTMLDivElement>): void => {
    arrastePainel.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const estiloRaiz = { '--rp-width': `${s.panel.width}px` } as CSSProperties;

  // Abre a sessão ao entrar na aba; trocar de vista **não** fecha (`UI §3.4`): a prévia só pausa.
  // A galeria não monta palco, então ali a sessão nem começa (M4: `preparing` → timeout de 60 s).
  useEffect(() => {
    if (!deveAbrirSessaoDaView({ gallery: s.gallery })) {
      integracao.abaInativa();
      return;
    }
    integracao.abrir();
    if (ativa) integracao.abaAtiva();
    else integracao.abaInativa();
    return () => integracao.abaInativa();
  }, [integracao, s.gallery, ativa]);

  const acoes = useMemo(() => integracao.acoes(), [integracao]);
  const registrarAcoes = useRenderView((state) => state.registrarAcoes);
  useEffect(() => {
    registrarAcoes(acoes);
    return () => useRenderView.getState().registrarAcoes(null);
  }, [acoes, registrarAcoes]);

  const mensagem = s.captureError
    ?? s.message
    ?? (s.gallery
      ? t('rv_status_gallery')
      : s.state === 'preparing'
        ? t('rv_status_preparing')
        : s.state === 'rendering-still'
          ? t('rv_status_rendering')
          : s.state === 'paused'
            ? t('rv_status_paused')
            : s.state === 'preview'
              ? t('rv_status_live')
              : t('rv_status_idle'));

  // Backend do HUD vem das capacidades reais (perfil), não de um rótulo fixo (M1/F1.13).
  const backendHud: RenderHudBackend = s.backend === 'ready'
    ? capacidades.perfil === 'web' ? 'wasm' : 'nativo'
    : 'indisponivel';
  const capturaBloqueada = s.backend !== 'ready'
    ? t('rv_capture_blocked_backend')
    : s.state === 'rendering-still' ? t('rv_capture_blocked_rendering') : null;

  const textosHud = textosDoHud(t);

  const onProject = useCallback((patch: RenderDeepPartial<ProjectRender>, label: string): void => {
    editor.store.exec({ type: 'setRender', patch }, label);
    integracao.atualizarSettings();
  }, [integracao]);
  const onPreview = useCallback((patch: RenderDeepPartial<ProjectRender>): void => {
    integracao.previaSettings(patch);
  }, [integracao]);

  const { salvarVistaSlot, lerVistaSlot, irParaCenaSuave, acoesPalco, ceu } = useRenderViewCenasCeu({
    integracao,
    sessao: sessaoEfetiva ?? SESSAO_PENDENTE,
    acoes,
    transicaoSuave,
  });
  const onUi = useCallback((patch: Partial<RenderPanelUiState>): void => {
    if (patch.activeTab) definirAbaPainelRender(patch.activeTab);
    useRenderView.setState((cur) => ({
      panel: {
        ...cur.panel,
        ...patch,
        openSections: patch.openSections ? [...patch.openSections] : cur.panel.openSections,
      },
    }));
  }, []);
  const onSession = useCallback((patch: Partial<RenderPanelSession>): void => {
    useRenderView.setState((cur) => ({ panelSession: { ...cur.panelSession, ...patch } }));
    integracao.atualizarSettings();
  }, [integracao]);
  const onResetSection = useCallback((section: RenderPanelResetSectionId): void => {
    resetarSecaoRender(section, integracao);
  }, [integracao]);
  const onResetAll = useCallback((): void => {
    editor.store.exec({ type: 'resetRender' });
    useRenderView.setState({ panelSession: { preview: 'balanced', temporalAA: true, maxFps: 60 } });
    integracao.atualizarSettings();
  }, [integracao]);
  const onOpenOptionalComponents = useCallback(() => useUi.setState({ dialog: 'optionalComponents', dialogArg: null }), []);

  const painelRender: RenderPanelRender = useMemo(() => ({
    output: render.output,
    quality: render.quality,
    shadows: render.shadows,
    ground: render.ground,
    atmosphere: render.atmosphere,
    lens: render.lens,
    lighting: render.lighting,
    textures: render.textures,
    photo: render.photo,
    sol: solDoProjeto(projeto, render.atmosphere),
    localizacaoNaoDefinida: localizacaoNaoDefinida(projeto),
  }), [render, projeto]);
  const gruposLuminarias = useMemo(() => agruparLuminarias(projeto), [projeto]);
  const onGrupoLuz = useCallback(
    (ids: readonly string[], campo: Parameters<typeof aplicarLuzDaInstancia>[2], valor: Parameters<typeof aplicarLuzDaInstancia>[3]) => {
      aplicarLuzDaInstancia(editor.store, ids, campo, valor);
    },
    [],
  );
  const luminarias: RenderPanelLuminarias = useMemo(
    () => ({ grupos: gruposLuminarias, onGrupoLuz }),
    [gruposLuminarias, onGrupoLuz],
  );
  const status = useMemo(
    () => painelStatus ?? statusDoPainel(s.state, s.backend, mensagem),
    [painelStatus, s.state, s.backend, mensagem],
  );
  const capabilities = useMemo(
    () => painelCapabilities ?? { limits: RENDER_DESKTOP_LIMITS, outputDir: true },
    [painelCapabilities],
  );
  const ui: RenderPanelUiState = useMemo(
    () => ({ advanced: s.panel.advanced, activeTab, openSections: s.panel.openSections }),
    [s.panel.advanced, activeTab, s.panel.openSections],
  );
  const videoBlocked = somenteLeitura || s.backend !== 'ready' || s.state === 'rendering-still';
  const { selectedVideoKfId, setSelectedVideoKfId, stageCameraPath } = useRenderViewVideoPath({
    render,
    scenesStripOpen: s.scenesStripOpen,
    scenesStripMode: s.scenesStripMode,
    somenteLeitura,
    irParaCenaSuave,
    previaSettings: integracao.previaSettings,
  });

  const panelScenes = useMemo(
    () => montarPanelScenesProps({
      views: render.views,
      stripOpen: s.scenesStripOpen,
      stripMode: s.scenesStripMode,
      readOnly: somenteLeitura,
      videoBlocked,
      ffmpegAvailable,
      lerVistaSlot,
      irParaCenaSuave,
      salvarVistaSlot,
    }),
    [render.views, s.scenesStripOpen, s.scenesStripMode, somenteLeitura, videoBlocked, ffmpegAvailable, lerVistaSlot, irParaCenaSuave, salvarVistaSlot],
  );

  if (galeriaAberta) {
    return <GaleriaRender />;
  }

  const preparando = !galeriaAberta && s.state === 'preparing';
  const dicaModo = { livre: 'rv_hud_tip_livre', fly: 'rv_hud_tip_fly', caminhada: 'rv_hud_tip_caminhada', orbit: 'rv_hud_tip_orbit' } as const;
  const dicas = { contexto: t(dicaModo[s.navMode] ?? 'rv_hud_tip_orbit'), atalhos: t('rv_hud_shortcuts') };

  return (
    <section
      className={preparando ? 'rv-root rv-preparing-locked' : 'rv-root'}
      style={estiloRaiz}
      data-preparing={preparando ? 'true' : undefined}
      aria-label={t('rv_aria_stage')}
      role="region"
    >
      <div className="rv-main">
        <RenderStage
          sessao={sessaoEfetiva ?? SESSAO_PENDENTE}
          capacidades={capacidades}
          ativa={ativa}
          previa={integracao.previa()}
          ceu={ceu}
          captura={s.capture}
          preparando={preparando}
          etapaPreparo={s.prepareStep}
          eyedropperActive={s.eyedropperActive && !preparando}
          onPickPixel={(nx, ny) => {
            void handlePickPixel(nx, ny);
          }}
          onDropMaterial={(materialId, nx, ny) => {
            void handleDropMaterial(materialId, nx, ny);
          }}
          cameraPath={stageCameraPath}
          acoes={acoesPalco}
          hud={{
            modo: s.navMode,
            fps: 0,
            largura: capacidades.largura,
            altura: capacidades.altura,
            backend: backendHud,
            dicas,
            dicasVisiveis: true,
            pausado: s.paused,
            textos: textosHud,
            onPausar: alternarPausaRender,
            onGaleria: alternarGaleriaRender,
            onCapturar: capturarRender,
            capturaBloqueada,
          }}
        />
        <AvisoCaixaCorte />
        {s.state === 'error' ? <FalhaNoPalco mensagem={mensagem} rotulo={t('rv_gallery_retry')} onTentar={() => integracao.tentarDeNovo()} /> : null}
        {!s.gallery && s.completedCapture ? <ResultadoCaptura capture={s.completedCapture} /> : null}
        <RenderCenasDock
          render={render}
          scenesStripMode={s.scenesStripMode}
          scenesStripOpen={s.scenesStripOpen}
          videoBloqueado={somenteLeitura || preparando || s.backend !== 'ready' || s.state === 'rendering-still'}
          ffmpegAvailable={ffmpegAvailable}
          videoNotice={s.videoNotice}
          somenteLeitura={somenteLeitura || preparando}
          transicaoSuave={transicaoSuave}
          setTransicaoSuave={setTransicaoSuave}
          lerVistaSlot={lerVistaSlot}
          irParaCenaSuave={irParaCenaSuave}
          salvarVistaSlot={salvarVistaSlot}
          onDefinirCamera={(camera) => (sessaoEfetiva ?? SESSAO_PENDENTE).definirCamera(camera)}
          onPreverAtmosphereHour={(timeOfDay) => integracao.previaSettings({ atmosphere: { timeOfDay } })}
          onPreverFocusDof={(focusDistanceM, apertureFStop) =>
            integracao.previaSettings({
              lens: {
                dofEnabled: true,
                ...(focusDistanceM !== undefined ? { focusDistance: focusDistanceM } : {}),
                ...(apertureFStop !== undefined ? { aperture: apertureFStop } : {}),
              },
            })
          }
          cameraAtual={() => (sessaoEfetiva ?? SESSAO_PENDENTE).cameraAtual()}
          horaAtual={render.atmosphere.timeOfDay}
          focoAtual={render.lens?.focusDistance ?? 10}
          selectedKeyframeId={selectedVideoKfId}
          onSelectKeyframe={setSelectedVideoKfId}
          onAbrirComponentes={() => useUi.setState({ dialog: 'optionalComponents', dialogArg: null })}
        />
      </div>
      <div
        className="rp-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('rv_panel_resize')}
        aria-valuemin={280}
        aria-valuemax={420}
        aria-valuenow={s.panel.width}
        tabIndex={0}
        onPointerDown={puxarPainel}
        onPointerMove={moverPuxador}
        onPointerUp={soltarPuxador}
        onPointerCancel={soltarPuxador}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          definirLarguraPainel(s.panel.width + (e.key === 'ArrowLeft' ? 10 : -10));
        }}
      />
      <RenderPanel
        render={painelRender}
        session={s.panelSession}
        status={status}
        capabilities={capabilities}
        ui={ui}
        readOnly={somenteLeitura || preparando}
        luminarias={luminarias}
        materials={panelMaterials}
        scenes={panelScenes}
        aiDenoiseInstalled={aiDenoiseInstalled}
        onOpenOptionalComponents={onOpenOptionalComponents}
        onOpenBlenderRender={abrirBlenderRender}
        onProject={onProject}
        onSession={onSession}
        onPreview={onPreview}
        onUi={onUi}
        onResetSection={onResetSection}
        onResetAll={onResetAll}
      />
    </section>
  );
}
