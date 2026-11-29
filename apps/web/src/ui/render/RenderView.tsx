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
import type { RenderCamera } from '@hestia/plugin-api';
import {
  DEFAULT_RENDER_EDGES,
  DEFAULT_RENDER_IDLE_REFINEMENT,
  DEFAULT_RENDER_OUTPUT,
  DEFAULT_RENDER_SHARPNESS,
  RENDER_DESKTOP_LIMITS,
  comandosAplicarMaterialNoElemento,
  comandosTornarMaterialUnico,
  hashCacheEsferaMaterial,
  listarMateriaisNaCena,
  localizacaoNaoDefinida,
  materials as catalogMaterialsOf,
  normalizarMaterial,
  renderBlockStatus,
  renderOf,
  type AlvoMaterialElemento,
  type Material,
  type ProjectRender,
  type RenderDeepPartial,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { t as translate, useI18n, useT } from '../../editor/i18n.ts';
import { capturarMiniaturaDaPrevia } from '../../editor/miniaturaCena.ts';
import { useOptionalComponents } from '../../editor/optionalComponents.ts';
import { useUi } from '../../editor/state.ts';
import {
  alternarContaGotasRender,
  alternarGaleriaRender,
  alternarPausaRender,
  capturarRender,
  definirAbaPainelRender,
  larguraPainel,
  selecionarMaterialRender,
  useRenderView,
} from '../../editor/renderView.ts';
import { capacidadesDoStage, deveAbrirSessaoDaView, integracaoRenderView } from '../../render/integracao/sessaoView.ts';
import type { RenderHudBackend, RenderHudTextos } from './RenderHud.tsx';
import { emCampoEditavel } from '../../render/camera/input.ts';
import { cameraInicial } from '../../render/camera/orbit.ts';
import { criarLimitadorEsferaEditor, type PedidoEsferaMaterial } from '../../render/materiais/filaEsferas.ts';
import { converterMaterialParaScene } from '../../render/materiais/paraSceneMaterial.ts';
import {
  cameraDaVista,
  salvarVista,
} from '../../render/camera/vistas.ts';
import { statusFfmpegHost } from '../../render/portaTauri.ts';
import { interpolarTransicaoCamera } from '../../render/video/interpolacao.ts';
import { RenderCenasDock } from './RenderCenasDock.tsx';
import { RenderStage, type RenderStageAcoes, type RenderStageCapacidades, type RenderStageSessao } from './RenderStage.tsx';
import { RenderPanel, type RenderPanelLuminarias, type RenderPanelRender, type RenderPanelResetSectionId, type RenderPanelStatus, type RenderPanelUiState } from './panel/RenderPanel.tsx';
import type { RenderPanelSession } from './panel/QualitySection.tsx';
import type { RenderPanelMaterialsProps } from './panel/MaterialsTab.tsx';
import type { RenderPanelScenesProps } from './panel/ScenesPanelSection.tsx';
import { tabFromShortcut } from './panel/panelTabs.ts';
import { sectionResetPatch } from './panel/projectSettings.ts';
import { agruparLuminarias } from './panel/luminarias.ts';
import { aplicarLuzDaInstancia } from '../componentFotometria.ts';
import type { RenderPanelCapabilities } from './panel/OutputSection.tsx';
import { GaleriaRender } from './galeria/GaleriaRender.tsx';
import {
  aplicarPatchCeu,
  atalhoDoTipo,
  formatarValorCeu,
  GestoCeu,
  type AcoesCeuPalco,
  type TipoCeu,
} from '../../render/camera/atalhosCeu.ts';
import './renderView.css';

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
  const aiDenoiseInstalled = useOptionalComponents((st) => st.oidn.installed);
  const ffmpegInstalled = useOptionalComponents((st) => st.ffmpeg.installed);
  const refreshOptionalComponents = useOptionalComponents((st) => st.refresh);
  const [systemFfmpeg, setSystemFfmpeg] = useState(false);
  const [transicaoSuave, setTransicaoSuave] = useState(true);
  const animTransicao = useRef<number | null>(null);
  const galeriaAberta = galeria ?? s.gallery;

  const integracao = useMemo(() => integracaoRenderView(), []);
  const [sphereUrls, setSphereUrls] = useState<ReadonlyMap<string, string>>(() =>
    integracao.filaEsferas().snapshotUrls(),
  );
  const limitadorEsferaRef = useRef<ReturnType<typeof criarLimitadorEsferaEditor> | null>(null);
  if (!limitadorEsferaRef.current) {
    limitadorEsferaRef.current = criarLimitadorEsferaEditor((pedido) =>
      integracao.filaEsferas().solicitar(pedido),
    );
  }
  useEffect(() => {
    const fila = integracao.filaEsferas();
    const unsub = fila.assinar(() => setSphereUrls(fila.snapshotUrls()));
    return () => {
      unsub();
      limitadorEsferaRef.current?.descartar();
    };
  }, [integracao]);

  useEffect(() => {
    if (!ativa) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (emCampoEditavel(e.target)) return;
      const tab = tabFromShortcut(e);
      if (tab) {
        e.preventDefault();
        definirAbaPainelRender(tab);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        const next = !useRenderView.getState().eyedropperActive;
        alternarContaGotasRender(next);
        if (next) definirAbaPainelRender('materials');
        return;
      }
      if (e.key === 'Escape' && useRenderView.getState().eyedropperActive) {
        alternarContaGotasRender(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ativa]);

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

  useEffect(() => () => {
    if (animTransicao.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(animTransicao.current);
      animTransicao.current = null;
    }
  }, []);

  const ffmpegAvailable = ffmpegInstalled || systemFfmpeg;
  const render = useMemo(() => renderOf(projeto), [projeto]);
  const somenteLeitura = renderBlockStatus(projeto) === 'newer';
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

  const textosHud: RenderHudTextos = {
    modos: { livre: t('rv_nav_livre'), orbit: t('rv_nav_orbit'), fly: t('rv_nav_fly'), caminhada: t('rv_nav_caminhada') },
    backends: { nativo: t('rv_status_backend_native'), wasm: t('rv_status_backend_wasm'), indisponivel: t('rv_status_backend_absent') },
    pausar: t('rv_session_pause'),
    retomar: t('rv_session_resume'),
    galeria: t('rv_gallery_open'),
    capturar: t('rv_capture_still'),
    hud: t('rv_aria_hud'),
    acoes: t('rv_aria_hud_actions'),
    norte: t('rv_aria_north'),
    palco: t('rv_aria_stage'),
    canvas: t('rv_aria_canvas'),
  };

  const onProject = (patch: RenderDeepPartial<ProjectRender>, label: string): void => {
    editor.store.exec({ type: 'setRender', patch }, label);
    integracao.atualizarSettings();
  };
  // W34: prévia contínua do deslizador — mesmo patch do commit, mas só na sessão (sem undo).
  const onPreview = (patch: RenderDeepPartial<ProjectRender>): void => {
    integracao.previaSettings(patch);
  };

  // W28-C3b + G-video: vistas da câmera. Ctrl+1…9 grava no bloco do projeto (fora do contrato do fio),
  // captura miniatura da prévia e 1…9 devolve a pose; a transição suave interpola câmera via SLERP.
  const salvarVistaSlot = (slot: number): void => {
    if (renderBlockStatus(editor.project) === 'newer') return;
    const camera = (sessaoEfetiva ?? SESSAO_PENDENTE).cameraAtual();
    const render = renderOf(editor.project);
    const thumb = capturarMiniaturaDaPrevia();
    const views = salvarVista(render.views, slot, camera, {
      atmosphere: render.atmosphere,
      savedAt: new Date().toISOString(),
      ...(thumb ? { thumb } : {}),
    });
    editor.store.exec({ type: 'setRender', patch: { views } }, 'rv_view_save');
    integracao.atualizarSettings();
  };
  const irParaCenaSuave = (destino: RenderCamera): void => {
    const alvo = sessaoEfetiva ?? SESSAO_PENDENTE;
    if (animTransicao.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(animTransicao.current);
      animTransicao.current = null;
    }
    if (!transicaoSuave || typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
      alvo.definirCamera(destino);
      return;
    }
    const origem = alvo.cameraAtual();
    const inicio = performance.now();
    const duracaoMs = 450;
    const passo = (agora: number): void => {
      const u = Math.min(1, (agora - inicio) / duracaoMs);
      alvo.definirCamera(interpolarTransicaoCamera(origem, destino, u));
      if (u < 1) {
        animTransicao.current = requestAnimationFrame(passo);
      } else {
        animTransicao.current = null;
      }
    };
    animTransicao.current = requestAnimationFrame(passo);
  };
  // Restaurar a cena aplica também o céu guardado (data, hora, nuvens…) além da câmera.
  const lerVistaSlot = (slot: number): RenderCamera | null => {
    const views = renderOf(editor.project).views;
    const ceu = views?.find((vista) => vista.slot === slot)?.atmosphere;
    if (ceu && renderBlockStatus(editor.project) !== 'newer') {
      editor.store.exec({ type: 'setRender', patch: { atmosphere: ceu } }, 'rv_view_restore');
      integracao.atualizarSettings();
    }
    return cameraDaVista(views, slot);
  };
  const acoesPalco: RenderStageAcoes = {
    salvarVista: salvarVistaSlot,
    lerVista: lerVistaSlot,
    aoCancelarCaptura: () => acoes.cancelarCaptura?.(),
    aoPararSalvar: () => acoes.pararSalvarCaptura?.(),
    aoPausarVideo: () => acoes.pausarVideo?.(),
    aoRetomarVideo: () => acoes.retomarVideo?.(),
  };

  // W16c: gesto de céu no palco. A base é lida do projeto no pointerdown; cada atualização passa
  // pelo mesmo `setRender` do painel, dentro de uma transação com a sessão do gesto (≈30 Hz), então
  // o gesto inteiro é um único passo de desfazer.
  const gestoRef = useRef<GestoCeu | null>(null);
  if (gestoRef.current === null) {
    gestoRef.current = new GestoCeu({
      estado: () => renderOf(editor.project).atmosphere,
      aplicar: (patch, rotulo, sessao) => {
        // Bloco de versão mais nova: o painel está em somente leitura, nada a gravar.
        if (renderBlockStatus(editor.project) === 'newer') return;
        aplicarPatchCeu(editor.store, patch, rotulo, sessao);
        integracao.atualizarSettings();
      },
    });
  }
  const rotuloCeu = (tipo: TipoCeu, valor: number | string | null): string => {
    const chave = atalhoDoTipo(tipo)?.rotulo;
    if (!chave || valor === null) return '';
    const lang = useI18n.getState().lang;
    return translate(lang, chave, { valor: formatarValorCeu(tipo, valor, lang) });
  };
  const ceu: AcoesCeuPalco = {
    iniciar: (tipo) => {
      gestoRef.current!.iniciar(tipo);
      return rotuloCeu(tipo, gestoRef.current!.valor());
    },
    ajustar: (tipo, px) => {
      gestoRef.current!.ajustar(px);
      return rotuloCeu(tipo, gestoRef.current!.valor());
    },
    encerrar: (_tipo, px) => {
      gestoRef.current!.encerrar(px);
    },
  };
  const onUi = (patch: Partial<RenderPanelUiState>): void => {
    if (patch.activeTab) definirAbaPainelRender(patch.activeTab);
    useRenderView.setState((cur) => ({
      panel: {
        ...cur.panel,
        ...patch,
        openSections: patch.openSections ? [...patch.openSections] : cur.panel.openSections,
      },
    }));
  };
  const onSession = (patch: Partial<RenderPanelSession>): void => {
    useRenderView.setState((cur) => ({ panelSession: { ...cur.panelSession, ...patch } }));
    integracao.atualizarSettings();
  };
  const onResetSection = (section: RenderPanelResetSectionId): void => {
    if (section === 'quality') {
      useRenderView.setState({ panelSession: { preview: 'balanced', previewScale: 100, temporalAA: true, maxFps: 60 } });
      // W69: o ↺ da seção também restaura o subgrupo de arestas arredondadas (projeto), sem sujar
      // o arquivo quando ele já está no padrão.
      const edges = renderOf(editor.project).quality.edges;
      if (edges && (edges.enabled !== DEFAULT_RENDER_EDGES.enabled || edges.radiusMm !== DEFAULT_RENDER_EDGES.radiusMm)) {
        editor.store.exec({ type: 'setRender', patch: { quality: { edges: { ...DEFAULT_RENDER_EDGES } } } }, 'rv_panel_title');
      }
      const idle = renderOf(editor.project).quality.idleRefinement;
      if (idle && (idle.enabled !== DEFAULT_RENDER_IDLE_REFINEMENT.enabled || idle.maxLevel !== DEFAULT_RENDER_IDLE_REFINEMENT.maxLevel)) {
        editor.store.exec({ type: 'setRender', patch: { quality: { idleRefinement: { ...DEFAULT_RENDER_IDLE_REFINEMENT } } } }, 'rv_panel_title');
      }
      // W76: o ↺ também restaura a nitidez adaptativa; ausente já é o padrão (ligada/0,4).
      const sharpness = renderOf(editor.project).quality.sharpness;
      if (
        sharpness &&
        (sharpness.enabled !== DEFAULT_RENDER_SHARPNESS.enabled || sharpness.strength !== DEFAULT_RENDER_SHARPNESS.strength)
      ) {
        editor.store.exec({ type: 'setRender', patch: { quality: { sharpness: { ...DEFAULT_RENDER_SHARPNESS } } } }, 'rv_panel_title');
      }
      if (renderOf(editor.project).quality.aiDenoise === false) {
        editor.store.exec({ type: 'setRender', patch: { quality: { aiDenoise: true } } }, 'rv_panel_title');
      }
      integracao.atualizarSettings();
      return;
    }
    if (section === 'output') {
      editor.store.exec({ type: 'setRender', patch: { output: { ...DEFAULT_RENDER_OUTPUT, formats: [...DEFAULT_RENDER_OUTPUT.formats] } } }, 'rv_panel_title');
      integracao.atualizarSettings();
      return;
    }
    editor.store.exec({ type: 'setRender', patch: sectionResetPatch(section) }, 'rv_panel_title');
    integracao.atualizarSettings();
  };
  const onResetAll = (): void => {
    editor.store.exec({ type: 'resetRender' });
    useRenderView.setState({ panelSession: { preview: 'balanced', previewScale: 100, temporalAA: true, maxFps: 60 } });
    integracao.atualizarSettings();
  };

  if (galeriaAberta) {
    // W10c: galeria completa (grade da pasta de saída, abrir, excluir e comparar lado a lado).
    return <GaleriaRender />;
  }

  const painelRender: RenderPanelRender = { output: render.output, quality: render.quality, shadows: render.shadows, ground: render.ground, atmosphere: render.atmosphere, lens: render.lens, lighting: render.lighting, textures: render.textures, photo: render.photo, localizacaoNaoDefinida: localizacaoNaoDefinida(projeto) };
  // W68: grupos de luminárias por tipo; o painel só recebe os ids e o chamador grava (W67).
  const gruposLuminarias = agruparLuminarias(projeto);
  const luminarias: RenderPanelLuminarias = {
    grupos: gruposLuminarias,
    onGrupoLuz: (ids, campo, valor) => {
      aplicarLuzDaInstancia(editor.store, ids, campo, valor);
    },
  };
  const sceneMaterials = useMemo(() => listarMateriaisNaCena(projeto), [projeto]);
  const catalogMaterials = useMemo(() => catalogMaterialsOf(lang), [lang]);

  const requestSphere = useCallback(
    (mat: Material, size: 96 | 256): void => {
      const hash = hashCacheEsferaMaterial(mat);
      const fila = integracao.filaEsferas();
      if (fila.obterUrl(hash, size)) return;
      const bundle = converterMaterialParaScene(editor.project, mat);
      if (!bundle) return;
      const pedido: PedidoEsferaMaterial = {
        hash,
        size,
        material: bundle.material as unknown as Record<string, unknown>,
        textures: bundle.textures as unknown as Array<Record<string, unknown>>,
        catalogPresetId: mat.id,
      };
      if (size === 256) limitadorEsferaRef.current?.empurrar(pedido);
      else fila.solicitar(pedido);
    },
    [integracao],
  );

  const applyMaterialToTarget = (mat: Material, alvo: AlvoMaterialElemento): void => {
    if (somenteLeitura) return;
    const cmds = comandosAplicarMaterialNoElemento(editor.project, alvo, mat);
    if (cmds.length === 0) return;
    editor.store.exec({ type: 'batch', commands: cmds }, 'render.materials.apply');
    selecionarMaterialRender(mat.id, { ...alvo, materialId: mat.id });
    definirAbaPainelRender('materials');
  };

  const handlePickPixel = async (nx: number, ny: number): Promise<void> => {
    alternarContaGotasRender(false);
    const hit = await integracao.escolherMaterialNoPalco(nx, ny);
    if (!hit) return;
    const matId = hit.resolved?.materialId ?? hit.materialId;
    const alvo: AlvoMaterialElemento = {
      entityId: hit.entityId,
      materialId: matId ?? '',
      origem: hit.origem,
      ...(hit.resolved?.slotId ? { slotId: hit.resolved.slotId } : {}),
    };
    definirAbaPainelRender('materials');
    selecionarMaterialRender(matId, alvo);
  };

  const handleDropMaterial = async (materialId: string, nx: number, ny: number): Promise<void> => {
    if (somenteLeitura) return;
    const mat =
      editor.project.materials[materialId] ??
      catalogMaterials.find((m) => m.id === materialId);
    if (!mat) return;
    const hit = await integracao.escolherMaterialNoPalco(nx, ny);
    if (!hit) return;
    const matId = hit.resolved?.materialId ?? hit.materialId ?? '';
    const alvo: AlvoMaterialElemento = {
      entityId: hit.entityId,
      materialId: matId,
      origem: hit.origem,
      ...(hit.resolved?.slotId ? { slotId: hit.resolved.slotId } : {}),
    };
    applyMaterialToTarget(mat, alvo);
  };

  const status = painelStatus ?? statusDoPainel(s.state, s.backend, mensagem);
  const capabilities = painelCapabilities ?? { limits: RENDER_DESKTOP_LIMITS, outputDir: true };
  const ui: RenderPanelUiState = {
    advanced: s.panel.advanced,
    activeTab: s.panel.activeTab ?? 'quality',
    openSections: s.panel.openSections,
  };

  const panelMaterials: RenderPanelMaterialsProps = {
    materialsMap: projeto.materials,
    sceneMaterials,
    catalogMaterials,
    sphereUrls,
    selectedMaterialId: s.selectedMaterialId,
    pickedTarget: s.pickedTarget,
    eyedropperActive: s.eyedropperActive,
    readOnly: somenteLeitura,
    advanced: s.panel.advanced,
    onToggleEyedropper: () => alternarContaGotasRender(),
    onSelectMaterial: (id, target) => selecionarMaterialRender(id, target ?? null),
    onLiveChange: (mat) => {
      integracao.atualizarMaterialAoVivo(mat, false);
      requestSphere(mat, 256);
    },
    onCommit: (mat) => {
      if (somenteLeitura) return;
      const clean = normalizarMaterial(mat);
      editor.store.exec({ type: 'upsertMaterial', material: clean }, 'render.materials.edit');
      integracao.atualizarMaterialAoVivo(clean, true);
      limitadorEsferaRef.current?.finalizar();
      requestSphere(clean, 256);
    },
    onMakeUnique: () => {
      if (somenteLeitura || !s.pickedTarget) return;
      const res = comandosTornarMaterialUnico(editor.project, s.pickedTarget);
      if (!res) return;
      editor.store.exec({ type: 'batch', commands: res.commands }, 'render.materials.makeUnique');
      selecionarMaterialRender(res.novoMaterial.id, {
        ...s.pickedTarget,
        materialId: res.novoMaterial.id,
      });
    },
    onApplyCatalogMaterial: (mat) => {
      if (!s.pickedTarget) return;
      applyMaterialToTarget(mat, s.pickedTarget);
    },
    onRequestSphere: requestSphere,
  };

  const panelScenes: RenderPanelScenesProps = {
    cenas: vistasDoProjeto(render.views),
    stripOpen: s.scenesStripOpen,
    stripMode: s.scenesStripMode,
    readOnly: somenteLeitura,
    videoBlocked: somenteLeitura || s.backend !== 'ready' || s.state === 'rendering-still',
    ffmpegAvailable,
    onGoTo: (slot) => {
      const camera = lerVistaSlot(slot);
      if (camera) irParaCenaSuave(camera);
    },
    onSaveNew: () => {
      if (somenteLeitura) return;
      const slot = slotLivre(render.views);
      if (slot) salvarVistaSlot(slot);
    },
    onToggleStrip: () => alternarFaixaCenasRender(),
    onSetStripMode: (mode) => definirModoFaixaCenasRender(mode),
    onGenerateVideo: gerarVideoRender,
  };

  const dicaModo = { livre: 'rv_hud_tip_livre', fly: 'rv_hud_tip_fly', caminhada: 'rv_hud_tip_caminhada', orbit: 'rv_hud_tip_orbit' } as const;
  const dicas = { contexto: t(dicaModo[s.navMode] ?? 'rv_hud_tip_orbit'), atalhos: t('rv_hud_shortcuts') };

  return (
    <section className="rv-root" style={estiloRaiz} aria-label={t('rv_aria_stage')} role="region">
      <div className="rv-main">
        <RenderStage
          sessao={sessaoEfetiva ?? SESSAO_PENDENTE}
          capacidades={capacidades}
          ativa={ativa}
          previa={integracao.previa()}
          ceu={ceu}
          captura={s.capture}
          eyedropperActive={s.eyedropperActive}
          onPickPixel={(nx, ny) => {
            void handlePickPixel(nx, ny);
          }}
          onDropMaterial={(materialId, nx, ny) => {
            void handleDropMaterial(materialId, nx, ny);
          }}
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
        <RenderCenasDock
          render={render}
          scenesStripMode={s.scenesStripMode}
          scenesStripOpen={s.scenesStripOpen}
          videoBloqueado={somenteLeitura || s.backend !== 'ready' || s.state === 'rendering-still'}
          ffmpegAvailable={ffmpegAvailable}
          videoNotice={s.videoNotice}
          somenteLeitura={somenteLeitura}
          transicaoSuave={transicaoSuave}
          setTransicaoSuave={setTransicaoSuave}
          lerVistaSlot={lerVistaSlot}
          irParaCenaSuave={irParaCenaSuave}
          salvarVistaSlot={salvarVistaSlot}
          onDefinirCamera={(camera) => (sessaoEfetiva ?? SESSAO_PENDENTE).definirCamera(camera)}
          onPreverAtmosphereHour={(timeOfDay) => integracao.previaSettings({ atmosphere: { timeOfDay } })}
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
        readOnly={somenteLeitura}
        luminarias={luminarias}
        materials={panelMaterials}
        scenes={panelScenes}
        aiDenoiseInstalled={aiDenoiseInstalled}
        onOpenOptionalComponents={() => useUi.setState({ dialog: 'optionalComponents', dialogArg: null })}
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
