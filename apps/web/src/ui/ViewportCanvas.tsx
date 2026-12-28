/* eslint-disable max-lines -- a vista reúne planta, 3D, corte e o editor da cota; extrair depois. */
import * as THREE from 'three';
import { vperf } from '../editor/vperf.ts';
import { alvoDoPickDaMalha, corposDoNivel, idDoProjetoDoPick, lerIdEsquadriaCortina, servicoCortina, servicoGuardaCorpo, servicoMassa, servicoTerreno, subelementoDaCortinaEm, subelementoDaEsquadriaCortina } from '@hestia/engine';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as RDragEvent, type PointerEvent as RPointerEvent, type ReactElement } from 'react';
import { texturas3d } from '../editor/texturas3d.ts';
import { DARK, LIGHT, AncoraDoZoom, CamadaFantasmas, GizmoComponente3D, ModelScene, PickGpu3d, PlanFrame, PlanScene, PreviaComponente3D, SectionFrame, aplicarCameraNaOrbita, criarControladorGpu, drawPlanOnCanvas, faceHighlightMesh, idsNaCaixaDaTela, pickDimension, pickElement, pickFace, pickModelPoint, pivoDaOrbita, planFrameUpdateOf, comEixosDaOrigem, reiniciarEstadoGpu, screenToWorld, sectionLiveOps, previewOverlay, sectionOpeningHandles, type AlcaGizmoComponente, type AlvoComponente3D, type ControladorGpu, type GpuContext, type HitGizmoComponente, type LabelOp, type PlanDrawList, type PreferenciaGpu, type SectionHandle, type Viewport, sectionLabelsAt, sectionLevelHighlightOps } from '@hestia/render';
import { cotaExibida, findExactFacePaint, formatQuantity, isComponent, isFacePaintableElement, levelElevation, unitsOf, view3dOf, view3dViewOf, type Component, type Id, type Project, type SectionLevelExtent, type SectionLevelHead } from '@hestia/model';
import { useShallow } from 'zustand/react/shallow';
import { editor } from '../editor/controller.ts';
import { toolLabel, useI18n, useT } from '../editor/i18n.ts';
import { openFaceStudioTab } from '../editor/viewTabActions.ts';
import { transfer } from '../editor/transfer.ts';
import { consumirManterCameraDaPrevia, guardarCamera, limparPreviaPreparada, montarPrevia, previaPreparada, restaurarCamera, type CameraDaPrevia } from '../editor/pastePreview.ts';
import { visibilityKeyOf, visibilityOf } from '../editor/viewVisibility.ts';
import { usePerimeter } from '../editor/perimeter.ts';
import { hoverSectionAt, pickSectionLigacaoAt, sectionPickAt } from '../editor/sectionPick.ts';
import { iniciarTuboDaLigacao } from '../editor/tuboAqui.ts';
import { alcaLigacao3dSob, alcaVerticalTubo3dSob, ligacaoPuxavel, limparLigacoes3dDaCena, sincronizarLigacoes3d } from '../editor/ligacao3dSelecao.ts';
import { dicaSnap3dEmTela, limparPrevia3dDaCena, montarPointer3d, pontoDeInsercao3d, previaDoPlano3d, sincronizarPrevia3d } from '../editor/tresDPlanoTrabalho.ts';
import { configPlano3d, definirNivelDoPlano3d } from '../editor/plano3d.ts';
import { ponteiroDaCotaEditada, publicarCotas3d } from '../editor/cotas3d.ts';
import { Cotas3DOverlay } from './Cotas3DOverlay.tsx';
import { Saidas3DOverlay } from './Saidas3DOverlay.tsx';
import { cancelarPuxada, comecarPuxada, dicaDeArrasto, moverPuxada, ferramentaDaPrevia, segmentosDaPuxada, soltarPuxada } from '../editor/puxarSaida3d.ts';
import { CotasEsquadria3DOverlay } from './CotasEsquadria3DOverlay.tsx';
import { PlanoBarra } from './PlanoTrabalho3DBarra.tsx';
import { LEVEL_DRAG_MIN_PX, LEVEL_GRIP_PX, levelBreakToggleHead, levelDragElevation, levelExtentAfterGrip, levelHeadAfterDrag, resolveSectionClick, resolveSectionLevelHover, sectionLevelAt, sectionLevelExtentCommand, sectionLevelGripAt, sectionLevelHeadCommand, sectionLevelHeadHandleAt } from '../editor/sectionLevel.ts';
import { levelChipTransform, sectionLevelDragPreview } from '../editor/sectionLevelPreview.ts';
import { commitLevelElevation } from '../editor/commitLevelElevation.ts';
import { anotacoesNaCaixaDoCorte, gestoDoBotaoNoCorte, guardaCorposNaCaixaDoCorteDoProjeto, idsNaCaixaDoCorte, massasNaCaixaDoCorteDoProjeto, modoDaCaixa, selecaoComCaixa, terrenosNaCaixaDoCorteDoProjeto } from '../editor/sectionBoxSelect.ts';
import { sectionDimensionGripAt, sectionDimensionGripCommand, sectionHandleAt, sectionHandleCommand, sectionOpeningValues } from '../editor/sectionHandles.ts';
import { cotaParaEditar, ehDuploClique, regiaoParaEditar, type CliqueAnterior } from '../editor/dimDoubleClick.ts';
import { insertSectionVertexAction } from '../editor/sectionViewActions.ts';
import { comEdicaoDoTerreno, edicaoParaAVista, entrarPorDuploClique } from '../editor/terrenoEdicao.ts';
import { ligarRepinturaDoTerreno } from '../editor/terrenoVista.ts';
import { ponteiroEmControle } from './controlesDaVista.ts';
import { dimensionFormatStyle, dimensionGeometry, dimensionStyleFor, dimensionText, sectionAnnotationsOf } from '@hestia/model';
import { dimLeaderPath, nivelVizinho, precisaAvisoNoTresD, cotaComSnapNoCorte, temFantasma3d, pickSectionHeightGrip, sectionHeightCommand, sectionHeightGrips, sectionMarkGripAt, sectionMarkLineAt, type CotaTemp3D, type PlanoTrabalho3D, type PointerInfo, type SectionHeightGrip, type SectionMarkMenuTarget, type SegmentoPrevia3D, type ToolId } from '@hestia/tools';
import { sectionDimensionPoints, type SectionDimensionGrip } from '@hestia/render';
import { clickSelect3d, selectLevel, useUi } from '../editor/state.ts';
import { useNegativaApoio, vigaElegivelNegativa } from '../editor/negativaApoio.ts';
import { idsDoDestaqueDeFluxo } from '../editor/destaqueFluxo.ts';
import { usePanes } from '../editor/paneStore.ts';
import { estiloDoPainelAgora } from './paneEstilo.ts';
import { projetoDoPainel } from '../editor/paneStyle.ts';
import { ownViewport } from '../editor/paneCamera2d.ts';
import { usePaneCameras, usePaneCanvas } from './usePaneCanvas.ts';
import type { PaneId } from '../editor/panes.ts';

/** Tolerância (m) para escolher a linha de cortina sob o cursor na 3D (metade de um montante, com folga). */
const TOLERANCIA_SUB_3D = 0.08;
import { consumirCameraPendente, registrarCena3D, registrarOrbita3D, registrarPreparoCena3D } from '../editor/vista3dAoVivo.ts';
import { cameraOrbitaDaSalva, cameraSalvaDaOrbita, estadoDaCena3d, view3dViewIdAtivo } from '../editor/vista3dSalva.ts';
import { gravarCameraDaVista3dAction } from '../editor/vista3dSalvaAcoes.ts';
import { thinLinesOn } from '../editor/graphicsActions.ts';
import { quadroDaCaixa } from '../editor/caixaCorte3d.ts';
import { planViewIdDe } from '../editor/viewIdentity.ts';
import { buildSectionFrame } from './SectionCanvas.tsx';
import { cursorForView } from './cursor.ts';
import { selecionarNivelNoClique } from './nivelPick3d.ts';
import { NivelCotaEditor, type NivelCotaEditorHandle } from './NivelCotaEditor.tsx';
import { PlanLabels, type PlanLabelsHandle } from './PlanLabels';
import { ViewportOverlays } from './ViewportOverlays.tsx';
import { ContaGotas3D } from './materiais/ContaGotas3D.tsx';
import { acharMaterialSob } from './materiais/destaque3d.ts';
import { clicarNaFiacao3d, limparDestaqueFiacao3dDaCena, sincronizarDestaqueFiacao3d } from '../editor/destaqueFiacao3d.ts';
import { useContaGotas3d } from './materiais/contaGotas3dStore.ts';
import { abrirMenuDeContexto, viewDoMenu } from './useCanvasContextMenu.ts';
import { useDark } from './useDark.ts';
import { emMovimento, encerrarGesto, iniciarGesto, marcarInteracao, marcarPonteiro, msAteParar, ocupadoComFerramenta, quandoParado } from '../editor/interacaoAtiva.ts';
import { agendarPadrao, criarMontagemVista3d, type Montagem3dProgressiva } from './montagem3dProgressiva.ts';
import { QuadroPlanta } from './quadroPlanta.ts';
import { medirQuadro, useContarCommitPerf, usePerfDaUrl } from '../debug/perf/index.ts';
import { iniciarBenchOrbita, type ControleBenchOrbita } from '../debug/perf/bench.ts';
import { lerModoBench, type ModoBench } from '../debug/perf/opcoes.ts';
import { eventosDeSolta, gestosComShift, passouDoLimiar } from './planGestos.ts';
import { Progresso3D } from './Progresso3D.tsx';
import { ProgressoAbertura } from './ProgressoAbertura.tsx';
import { iniciarPreparo3d, registrarPreparo3d } from './preparo3d.ts';
import { criarAgendaPreparo3d, podePreaquecer3d } from './preparo3dOcioso.ts';
import { cliqueAdiadoInicial, decidirCliqueAdiado, type EstadoCliqueAdiado } from './cliqueAdiado.ts';
import { criarCoalescedorDeDeltas, criarCoalescedorDeValor, criarPedidoDeQuadro, memoizarVisibilidade, resumoDeVisibilidade, type AgendadorDeQuadro, type CoalescedorDeDeltas, type CoalescedorDeValor, type MemoDeVisibilidade, type PedidoDeQuadro } from './quadroRaf.ts';
import { armarArrastoNoPonto, cancelarArrasto3d, cancelarArrastoComEsc, girarArrasto3d, girarComponentesSelecionados, moverArrastoNoPonto, ndcDoPonto, type ArrastoComponente3D } from './viewport/arrastoComponente3d.ts';
import { chaveDicaGizmo, sincronizarModoGizmo, useModoGizmo } from '../editor/modoGizmo.ts';
import { abrirMontagemSeForQuadro } from './quadroJanela/abrir.ts';
import { alvoComponente3D, calcularNovaMedidaGizmoMm, calcularRotacaoGizmo, centroComponenteMundo, compensarPosicaoAoAlterarMedida, deslocamentoGizmoNoEixoM, eixoDoGizmo, limitesParametroComponente, snapProfundidadeNoVizinho } from './viewport/gizmoComponenteOps.ts';
import { GizmoInput3D, type GizmoInput3DHandle } from './viewport/gizmoInput3d.tsx';
import { pontoNoPlanoHorizontal } from './viewport/planoHorizontal.ts';
import { conectorLigaNoClique, ferramentaDeTracadoMep, permiteArrastoDeCorpo3d } from './viewport/clique3dMep.ts';
import { pontoNoMelhorPlanoDoEixo } from './viewport/planoEixo.ts';
import { idDaFamiliaArrastada, prepararArrastoDeFamilia, soltarDaPaleta } from '../editor/soltarFamilia.ts';
import {
  cancelarInsercaoBloco,
  confirmarInsercaoBloco,
  girarInsercaoBloco,
  moverInsercaoBloco,
  refazerPreviaInsercao,
  useInsercaoBloco,
} from './viewport/inserirBloco.ts';
import { previaDoComponenteEmPlanta } from './viewport/previaInsercaoBloco.ts';
import { useFamilia } from './familia/familiaStore.ts';
import { usePreventivoUi } from './preventivo/preventivoStore.ts';
import { moverChamadaPreventivo, pickChamadaPreventivo } from './preventivo/chamadasPreventivo.ts';
import { previasDasPlacas } from './preventivo/rotasNaPlanta.ts';
import { plantaDeIncendioAtiva } from './ribbon/plantaDaDisciplina.ts';
import { cotasComTextoOculto } from './dims/dimsView.ts';
import { tamanhoDoQuadro } from './tamanhoDoQuadro.ts';
import { mesmaEstruturaDeRotulos, mesmoQuadroDaVista } from './rotulosEstrutura.ts';
import { overlayStore } from '../plugins/overlayBridge.ts';
import { useArmadurasVisiveis } from '../editor/armadurasVisiveis.ts';
import { dadosArmadurasDoProjeto } from '../editor/armadurasDoProjeto.ts';
import { ArmadurasHud } from './ArmadurasHud.tsx';

interface Pt {
  x: number;
  y: number;
}

/** Modificadores capturados no evento: o `down` adiado (D1) sai depois, quando o evento original já não existe. */
interface Mods {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

/** Down guardado enquanto a vista não existe (ver `adiarDown`): ponto, modificadores e a solta que porventura chegue antes. */
interface DownAdiado {
  estado: EstadoCliqueAdiado;
  ponto: Pt;
  mods: Mods;
  frame: number;
  soltura: { ponto: Pt; mods: Mods } | null;
}

/** Rótulos vazios com referência fixa: a planta compara por identidade para não atualizar o estado à toa. */
const NO_LABELS: LabelOp[] = [];

/** Agendador dos gestos da vista: o mesmo `requestAnimationFrame` do desenho (WP-A1, ver `quadroRaf.ts`). */
const AGENDADOR_RAF: AgendadorDeQuadro = {
  agendar: (fn) => requestAnimationFrame(fn),
  cancelar: (id) => cancelAnimationFrame(id),
};

/**
 * Rótulos do desenho do corte no zoom corrente (mm de papel → px), com cache por lista e zoom. É o equivalente do
 * `PlanFrame.labels` da planta: sem resolver, o valor da cota cai no estilo de "chip" da interface em vez do texto de cota.
 */
function baseLabelsAtZoom(labels: readonly LabelOp[], zoom: number, cache: { current: { labels: readonly LabelOp[]; zoom: number; resolvidos: LabelOp[] } | null }): LabelOp[] {
  const cur = cache.current;
  if (cur && cur.labels === labels && cur.zoom === zoom) return cur.resolvidos;
  const resolvidos = sectionLabelsAt(labels, zoom);
  cache.current = { labels, zoom, resolvidos };
  return resolvidos;
}
/** Retângulo da caixa de seleção do corte; começa oculto e o gesto só muda posição, tamanho e traço. */
const CAIXA_DE_SELECAO_STYLE: CSSProperties = {position: 'absolute', display: 'none', pointerEvents: 'none', zIndex: 2, border: '1.5px solid var(--accent)', background: 'color-mix(in srgb, var(--accent) 14%, transparent)', boxSizing: 'border-box' };
const DRAG_STATUS_COMPONENTE = 'Arraste no 3D · R gira 90° · Alt solta encaixe · Esc cancela';

type AlcaGizmoAtiva = Exclude<AlcaGizmoComponente, 'mover_xy'>;

interface ArrastoGizmo3D {
  alvo: AlvoComponente3D;
  alca: AlcaGizmoAtiva;
  eixo: { x: number; y: number; z: number };
  posInicial: { x: number; y: number };
  pontoInicio: { x: number; y: number; z: number };
  rotacaoInicial: number;
  medidaInicialMm: number;
  sessao: object;
  aplicou: boolean;
  hitGizmo: HitGizmoComponente;
}

/** Ganchos da vista 3D para a prévia do Colar alinhado. */
export interface ViewportCanvasProps {
  /**
   * Rascunho da prévia já montado pelo integrador. Quando presente, a cena só o desenha; quando ausente, o
   * canvas monta o rascunho a partir do clipboard (`montarPrevia`) enquanto `useUi.pastePreview` existir.
   */
  projetoDePrevia?: Project | null;
  /** Painel que o canvas mostra; ausente = o painel ativo (ou o do `PaneContext`). */
  paneId?: PaneId;
  /** Chamado quando o usuário clica num painel inativo; o clique só ativa, não executa a ferramenta. */
  onActivate?: (paneId: PaneId) => void;
  /** Falso: o painel está oculto (maximizado outro, aba escondida) e não renderiza quadros. Padrão: true. */
  visible?: boolean;
}

/** Desenha o plano (GPU ou CPU) e o 3D, e traduz o ponteiro em chamadas ao editor. */
export function ViewportCanvas({ projetoDePrevia, paneId, onActivate, visible = true }: ViewportCanvasProps = {}): ReactElement {
  const { t, lang } = useT();
  const pane = usePaneCanvas(paneId);
  const { state: paneState, isActiveRef, ownCamera, saved2d } = pane;
  // Cache da lista do corte deste painel quando inativo (o ativo usa o global): dois cortes não disputam o mesmo cache.
  const ownSectionFrame = useRef<SectionFrame | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const host = useRef<HTMLDivElement>(null);
  const labelLayer = useRef<PlanLabelsHandle>(null);
  const gpuRef = useRef<{ gpu: GpuContext; canvas: HTMLCanvasElement } | null>(null);
  const cpuRef = useRef<HTMLCanvasElement | null>(null);
  const pickGpu = useRef<PickGpu3d | null>(null);
  const pickSize = useRef({ w: 0, h: 0 });
  const plan = useRef<PlanScene>(null!);
  if (plan.current === null) plan.current = new PlanScene();
  const model = useRef<ModelScene>(null!);
  if (model.current === null) model.current = new ModelScene();
  model.current.texturas = texturas3d;
  model.current.texturasProgressivas = true;
  model.current.cameraEmMovimento = emMovimento;
  const texturaRafRef = useRef<number | null>(null);
  const gizmoComp = useRef<GizmoComponente3D | null>(null);
  const previaBlocoRef = useRef<PreviaComponente3D | null>(null);
  // Móveis (texturas e malhas leves chegam aos poucos): pede um quadro quando a cena de móveis termina de atualizar.
  useEffect(() => { const m = model.current; m.moveis.aoAtualizar = () => useUi.setState((x) => ({ previewTick: x.previewTick + 1 })); return () => { m.moveis.aoAtualizar = null; }; }, []);
  // O detalhe das peças (LOD) revisto depois que a câmera para também precisa de um quadro.
  useEffect(() => { const m = model.current; m.aoRevisarLod = () => useUi.setState((x) => ({ previewTick: x.previewTick + 1 })); return () => { m.aoRevisarLod = null; }; }, []);
  // Prévia do Colar alinhado: camada de fantasmas, rascunho em cache e a câmera de antes do comando.
  const fantasmas = useRef<CamadaFantasmas | null>(null);
  const faceHighlightRef = useRef<THREE.Mesh | null>(null);
  const faceHighlightKeyRef = useRef('');
  const clearFaceHighlight = useCallback((): void => {
    const prev = faceHighlightRef.current;
    if (!prev) return;
    prev.removeFromParent();
    prev.geometry.dispose();
    if (Array.isArray(prev.material)) prev.material.forEach((mat) => mat.dispose());
    else prev.material.dispose();
    faceHighlightRef.current = null;
    faceHighlightKeyRef.current = '';
  }, []);
  const previaProjeto = useRef<{ chave: string; projeto: Project } | null>(null);
  const previaRascunho = useRef<Project | null>(null);
  const cameraAntesDaPrevia = useRef<CameraDaPrevia | null>(null);
  // Ganchos de depuração (?debug=1): câmera orbital do 3D e a cena 3D (o e2e conta as peças do modelo).
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')) Object.assign(window, { __hestia3d: model.current.orbit, __hestia3dModel: model.current });
  const modelKey = useRef('');
  /** Chave da última atualização da camada de sobreposições de plugins (store/versão/modelo/montagem). */
  const overlayKey = useRef('');
  /** Chave da última atualização da camada nativa de armaduras (modo/versão/modelo/montagem). */
  const armaduraKey = useRef('');
  const ultimaHl3dRef = useRef('');
  const ultimoPlanoNaoCameraRef = useRef('');
  const visKeyMemo = useRef<{ hidden: unknown; revealed: unknown; halftone: unknown; apresentacoes: unknown; key: string } | null>(null);
  const modelKeyMemo = useRef<{
    version: number;
    view3dId: string;
    dark: boolean;
    shadows: boolean;
    edges: boolean;
    style: string;
    background: string;
    openOpenings: boolean;
    showLevels: boolean;
    hidden: unknown;
    revealed: unknown;
    toneCategories: unknown;
    apresentacoes: unknown;
    texturasVersao: number;
    visKey: string;
    key: string;
  } | null>(null);
  const previa3dAtivaRef = useRef(false);
  const estiloKeyMemo = useRef<{ ref: unknown; key: string } | null>(null);
  const agendarQuadroDiretoRef = useRef<() => void>(() => {});
  const roda3dPendente = useRef<{ deltaY: number; screen: Pt; timer: number | null }>({ deltaY: 0, screen: { x: 0, y: 0 }, timer: null });
  const roda2dPendente = useRef<{ deltaY: number; screen: Pt; raf: number | null }>({ deltaY: 0, screen: { x: 0, y: 0 }, raf: null });
  const geracaoMontagem = useRef(0);
  /** Redesenho agendado para refazer a sombra depois do gesto de câmera (ver `renderQuadro`). */
  const sombraAdiada = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viuQuadro3d = useRef(false);
  const montagem = useRef<Montagem3dProgressiva | null>(null);
  /** Shaders da cena 3D já compilados em segundo plano (o primeiro quadro a frio não paga a compilação). */
  const shadersAquecidos = useRef(false);
  const shadersAgendados = useRef(false);
  // WP-A0: bench de órbita (`?bench=orbit`, ver debug/perf/bench.ts). O modo é lido uma vez; sem o
  // parâmetro nada aqui roda — `benchModo` fica null e o caminho de desenho é exatamente o de antes.
  const benchModo = useRef<ModoBench>(lerModoBench(new URLSearchParams(typeof location === 'undefined' ? '' : location.search)));
  const bench = useRef<ControleBenchOrbita | null>(null);
  // A prancha lê a câmera da MESMA vista 3D (decisão 0040) por `vista3dAoVivo`.
  useEffect(() => {
    const m = model.current;
    // Só o painel ativo é a "vista 3D ao vivo" do app (catálogo de pontos de vista e prancha).
    if (!pane.isActive) return;
    registrarOrbita3D(m.orbit);
    registrarCena3D({ scene: m.scene, camera: m.orbit.camera });
    const gizmo = new GizmoComponente3D();
    gizmoComp.current = gizmo;
    m.scene.add(gizmo.group);
    const previaBloco = new PreviaComponente3D();
    previaBlocoRef.current = previaBloco;
    m.scene.add(previaBloco.grupo);
    return () => {
      registrarOrbita3D(null);
      registrarCena3D(null);
      gizmo.group.removeFromParent();
      gizmo.destruir();
      if (gizmoComp.current === gizmo) gizmoComp.current = null;
      previaBloco.grupo.removeFromParent();
      previaBloco.destruir();
      if (previaBlocoRef.current === previaBloco) previaBlocoRef.current = null;
    };
  }, [pane.isActive]);
  usePaneCameras(pane, model);
  // Vista 3D salva: ao entrar, aplica a câmera guardada; ao sair (outra vista 3D ou outra aba), grava a câmera viva de
  // volta na vista com `updateView3d`. Só o painel ativo grava: os demais são retratos da mesma vista.
  const vista3dEmUso = useRef<{ ativa: boolean; id: Id | null }>({ ativa: false, id: null });
  // Câmera do 3D padrão enquanto outra vista 3D está aberta (a órbita é uma só e é trocada ao entrar numa salva).
  const camera3dPadrao = useRef<CameraDaPrevia | null>(null);
  useEffect(() => {
    const orbit = model.current.orbit;
    const campos = pane.fields;
    const agora = campos.view === '3d';
    const idAgora = agora ? (campos.view3dViewId ?? null) : null;
    const antes = vista3dEmUso.current;
    const entrando = !antes.ativa || antes.id !== idAgora;
    if (antes.ativa && entrando && isActiveRef.current) {
      if (antes.id) gravarCameraDaVista3dAction(editor.store, antes.id, cameraSalvaDaOrbita(guardarCamera(orbit)));
      else camera3dPadrao.current = guardarCamera(orbit);
    }
    if (agora && entrando) {
      if (idAgora) {
        const salva = view3dViewOf(editor.project, idAgora);
        if (salva) {
          restaurarCamera(orbit, cameraOrbitaDaSalva(salva.camera));
          // A câmera da vista salva substitui o enquadramento automático da primeira abertura do 3D.
          if (isActiveRef.current && !useUi.getState().seen3d) useUi.setState({ seen3d: true });
        }
      } else if (camera3dPadrao.current) {
        restaurarCamera(orbit, camera3dPadrao.current);
      }
    }
    vista3dEmUso.current = { ativa: agora, id: idAgora };
  }, [pane.fields, isActiveRef]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** Tamanho medido mais recente: o quadro lê dele (não do estado do React, que chega um commit depois) para câmera e buffer saírem do mesmo número. */
  const sizeRef = useRef(size);
  /** Último `render`: o ResizeObserver desenha na hora com o tamanho novo, antes da pintura. */
  const renderRef = useRef<() => void>(() => undefined);
  // Rótulos da planta e a vista deles: o estado só troca quando o conteúdo ou a vista muda (`publish`).
  const [labels, setLabels] = useState<LabelOp[]>(NO_LABELS);
  const [labelView, setLabelView] = useState<Viewport | null>(null);
  /** Alça "+" MEP sob o cursor: o cursor é a seta de clique (estado React: o ref sozinho não repinta o estilo). */
  const [alcaHover, setAlcaHover] = useState(false);
  const [ready, setReady] = useState(false);
  const cotaRef = useRef<NivelCotaEditorHandle>(null);
  const gizmoInputRef = useRef<GizmoInput3DHandle>(null);
  const dark = useDark();
  // Esboço do perímetro em edição: só a planta o desenha; o quadro refaz a sobreposição quando ele muda.
  const perim = usePerimeter();
  const sketch = useMemo(
    () => (perim.active && perim.draft && perim.result ? { draft: perim.draft, result: perim.result, hover: perim.hoverId, box: perim.selectionBox } : null),
    [perim.active, perim.draft, perim.result, perim.hoverId, perim.selectionBox],
  );
  // Só o que a própria tela lê: a mudança de outros campos não re-renderiza a planta (o redesenho sai do agendamento abaixo).
  const uiBase = useUi(useShallow((s) => ({ gpu: s.gpu, prompt: s.prompt, typed: s.typed, hover: s.hover, tool: s.tool, selectedLevel: s.selectedLevel })));
  const ui = useMemo(() => ({ ...uiBase, view: pane.fields.view }), [uiBase, pane.fields.view]);
  const selection = useUi((s) => s.selection);
  const facePaintMode = useUi((s) => (s.facePaint.active ? s.facePaint.mode : null));
  const revealing = useUi((s) => { const k = visibilityKeyOf(s); return k ? s.viewTemp[k]?.reveal === true : false; });
  /** Prévia do Colar alinhado (só reage ao estado; quem o preenche é o controlador). */
  const previewState = useUi((s) => s.pastePreview);
  /** Cursor "não permitido": a ferramenta ativa não tem alvo sob o ponteiro. Só re-renderiza quando muda. */
  const [semAlvo, setSemAlvo] = useState(false);
  const frame = useRef(0);
  const dprRef = useRef(1);
  const planFrame = useRef<PlanFrame | null>(null);
  const secDl = useRef<PlanDrawList | null>(null); // R4: última lista BASE de corte escrita na cena
  const secVazia = useRef<{ bg: string; dl: PlanDrawList } | null>(null); // lista vazia estável quando não há resultado de corte
  const secLive = useRef(false); // as camadas vivas do corte têm conteúdo na cena
  // Rótulos do corte já convertidos do papel para pixels; refeitos só quando a lista base ou o zoom mudam (como no PlanFrame).
  const secBaseLabels = useRef<{ labels: readonly LabelOp[]; zoom: number; resolvidos: LabelOp[] } | null>(null);
  const quadroRef = useRef<QuadroPlanta | null>(null); // provisório na hora, exato depois da pintura (quadroPlanta.ts)
  const shownLabels = useRef<LabelOp[]>(NO_LABELS);
  const shownView = useRef<Viewport | null>(null);
  /** Rótulos do zoom corrente (a árvore do React guarda os da última mudança estrutural). */
  const latestLabels = useRef<LabelOp[]>(NO_LABELS);
  /** Último tamanho entregue à GPU: `setSize` só quando w, h ou dpr mudam (WP-A1). */
  const ultimoTamanho = useRef({ w: 0, h: 0, dpr: 0 });
  /** Visibilidade da vista memoizada (projeto + campos + `viewTemp`): fora isso não há o que recalcular (WP-A1). */
  const visMemo = useRef<MemoDeVisibilidade<ReturnType<typeof visibilityOf>> | null>(null);

  /** `visibilityOf` com memo: identidade do projeto, chave/campos da vista e identidade do `viewTemp` da vista. */
  const visibilidadeDaVista = useCallback((p: Project, st: ReturnType<typeof useUi.getState>): ReturnType<typeof visibilityOf> => {
    const key = visibilityKeyOf(st);
    const memo = memoizarVisibilidade(
      visMemo.current,
      { projeto: p, campos: `${key ?? ''}|${resumoDeVisibilidade(st)}`, temp: key ? st.viewTemp[key] : undefined },
      () => visibilityOf(p, st),
    );
    visMemo.current = memo;
    return memo.valor;
  }, []);

  /** Entrega w/h/dpr à GPU só quando algum mudou: `setSize` do three.js realoca buffers e não é trabalho de quadro. */
  const ajustarTamanhoGpu = useCallback((g: { gpu: GpuContext }, w: number, h: number, dpr: number): void => {
    const u = ultimoTamanho.current;
    if (u.w === w && u.h === h && u.dpr === dpr) return;
    g.gpu.setSize(w, h, dpr);
    ultimoTamanho.current = { w, h, dpr };
  }, []);

  // Instrumentação de desempenho (Fase 0.2): só liga com `?perf=1`; sem o parâmetro não há medição nem overlay.
  // Os hooks rodam antes do boot para que o contexto criado em seguida já saia instrumentado.
  usePerfDaUrl();
  useContarCommitPerf();

  // ---- inicialização: GPU primeiro, CPU só sem suporte ----
  const controlador = useRef<ControladorGpu | null>(null);
  useEffect(() => {
    const el = host.current!;
    const qs = new URLSearchParams(location.search);
    // WebGPU só quando pedido (?gpu=webgpu) até ser validado em GPU real; o padrão é WebGL2 (docs/decisoes/0003).
    const preferencia: PreferenciaGpu = qs.get('cpu') === '1' ? 'cpu' : qs.get('gpu') === 'webgpu' ? 'auto' : 'webgl2';
    reiniciarEstadoGpu(preferencia);
    // Troca de backend ou restauração do contexto: os recursos de GPU sumiram, então a cena e o picking são refeitos.
    const limpar = (): void => {
      pickGpu.current?.dispose();
      pickGpu.current = null;
      pickSize.current = { w: 0, h: 0 };
      gpuRef.current = null;
      cpuRef.current = null;
      modelKey.current = '';
      overlayKey.current = '';
      planFrame.current?.reset();
      quadroRef.current?.invalidar();
      secDl.current = null;
      secLive.current = false;
      // Contexto novo: o próximo quadro precisa mandar o tamanho de novo (WP-A1).
      ultimoTamanho.current = { w: 0, h: 0, dpr: 0 };
    };
    const c = criarControladorGpu({
      host: el,
      preferencia,
      lang,
      aoLimpar: limpar,
      aoStatus: (status) => useUi.setState({ status }),
      aoMontar: ({ gpu, canvas }) => {
        if (gpu) {
          gpu.gpu.renderer.shadowMap.enabled = true;
          gpuRef.current = gpu;
          useUi.setState({ gpu: gpu.gpu.backend });
        } else {
          cpuRef.current = canvas;
          useUi.setState({ gpu: 'cpu' });
        }
        const medido = { w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) };
        sizeRef.current = medido;
        setSize(medido);
        setReady(true);
        useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
      },
    });
    controlador.current = c;
    void c.iniciar();
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      // Variação de 1 a 2 px (a barra de opções da ferramenta cresce 1 px) não refaz o buffer da GPU: `setSize` do three.js realoca
      // os buffers e custava ~200 ms a cada troca de ferramenta. A diferença de 1 px no canvas esticado é invisível.
      const atual = sizeRef.current;
      const novo = tamanhoDoQuadro(atual, { w: Math.round(r.width), h: Math.round(r.height) });
      if (novo === atual) return;
      sizeRef.current = novo;
      setSize(novo);
      // O canvas é esticado por CSS: o layout novo já vale neste quadro, então buffer e câmera mudam juntos AGORA (o
      // ResizeObserver roda antes da pintura). Esperar o commit do React pintava um quadro com a proporção antiga (achatado).
      renderRef.current();
    });
    ro.observe(el);
    return () => {
      montagem.current?.cancelar();
      ro.disconnect();
      c.dispose();
      controlador.current = null;
      fantasmas.current?.dispose();
      fantasmas.current = null;
      viuQuadro3d.current = false;
      clearFaceHighlight();
    };
  }, [lang, clearFaceHighlight]);

  const safeRender = (g: { gpu: GpuContext }, scene: Parameters<GpuContext['render']>[0], camera: Parameters<GpuContext['render']>[1]): void => {
    try { g.gpu.render(scene, camera); } catch { controlador.current?.falhouRender(); }
  };

  /** Publica os rótulos e a vista só quando mudam: a planta não re-renderiza a cada quadro (`null`: sem planta). */
  const publish = (next: LabelOp[], vw: Viewport | null): void => {
    // Pan e zoom só trocam números (posição, corpo e largura em px): a camada DOM os aplica por quadro (`syncView`) e o React
    // não re-renderiza. Só conteúdo/estrutura dos rótulos e o tamanho da vista passam pelo estado.
    const estrutural = !mesmaEstruturaDeRotulos(shownLabels.current, next);
    if (estrutural) setLabels((shownLabels.current = next));
    latestLabels.current = next;
    if (estrutural || !mesmoQuadroDaVista(shownView.current, vw)) setLabelView((shownView.current = vw && { ...vw }));
  };

  /**
   * Rascunho da prévia: o `projetoDePrevia` do integrador, quando vier; senão monta a partir do clipboard.
   * O cache evita remontar (e sortear ids novos) a cada quadro do rAF.
   */
  const rascunhoDaPrevia = useCallback((levelIds: readonly Id[], link: boolean): Project | null => {
    if (projetoDePrevia) return projetoDePrevia;
    // O controlador já calculou o rascunho antes de trocar para o 3D: usa o mesmo (e os mesmos ids do "Colar").
    const pronta = previaPreparada();
    if (pronta && pronta.link === link && pronta.levelIds.length === levelIds.length && pronta.levelIds.every((id, i) => id === levelIds[i])) return pronta.draft;
    const chave = `${editor.store.version}|${levelIds.join(',')}|${link}`;
    const guardado = previaProjeto.current;
    if (guardado && guardado.chave === chave) return guardado.projeto;
    const clip = transfer.clipBuffer();
    if (!clip) return null;
    const projeto = montarPrevia(editor.project, clip, levelIds, link);
    previaProjeto.current = projeto ? { chave, projeto } : null;
    return projeto;
  }, [projetoDePrevia]);

  // Montagem da vista 3D: inicia (ou reinicia, se a chave mudou) a montagem em fatias. Serve ao quadro da aba 3D e ao preparo
  // do projeto em segundo plano, que a adianta com a planta na tela (ver `preparo3d.ts`). Devolve true se (re)começou.
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const iniciarMontagem3d = useCallback((darkAgora: boolean, estado: ReturnType<typeof useUi.getState>): boolean => {
    const st = estadoDaCena3d(estado);
    const p = projetoDoPainel(editor.project, estiloDoPainelAgora(paneId), { kind: '3d', viewId: view3dViewIdAtivo(st) ?? undefined });
    const vis = visibilidadeDaVista(p, st);
    // Sombras e arestas são da vista 3D ativa (padrão ou salva; decisão 0015 §1): a chave inclui a versão do projeto.
    const v3 = view3dOf(p);
    const view3dId = view3dViewIdAtivo(st) ?? '';
    const openOpenings = v3.openOpenings === true;
    const showLevels = v3.showLevels !== false;
    const background = v3.background ?? '';
    const texturasVersao = texturas3d.versao;
    const prev = modelKeyMemo.current;
    // Memo por referência: evita sort/JSON.stringify das coleções de visibilidade a cada quadro da órbita 3D.
    if (
      prev
      && prev.key === modelKey.current
      && prev.version === editor.store.version
      && prev.view3dId === view3dId
      && prev.dark === darkAgora
      && prev.shadows === v3.shadows
      && prev.edges === v3.edges
      && prev.style === v3.style
      && prev.background === background
      && prev.openOpenings === openOpenings
      && prev.showLevels === showLevels
      && prev.hidden === vis.hidden
      && prev.revealed === vis.revealed
      && prev.toneCategories === vis.toneCategories
      && prev.apresentacoes === vis.apresentacoes
      && prev.texturasVersao === texturasVersao
    ) return false;
    const mesmaVis =
      prev !== null
      && prev.hidden === vis.hidden
      && prev.revealed === vis.revealed
      && prev.toneCategories === vis.toneCategories
      && prev.apresentacoes === vis.apresentacoes;
    // A visibilidade temporária/Reveal não muda a versão do projeto: ela precisa entrar na chave para a cena
    // receber `hidden`/`revealed` (sem isto HH/RH mudavam o estado, mas o modelo continuava na tela).
    // O tom por categoria (disciplina de trabalho) também muda a cena: entra na chave para o mapa novo chegar à montagem.
    const visKey = mesmaVis
      ? prev.visKey
      : `${[...vis.hidden].sort().join(',')}|${[...vis.revealed].sort().join(',')}|${Object.entries(vis.toneCategories).sort(([a], [b]) => a.localeCompare(b)).map(([c, tom]) => `${c}:${tom}`).join(',')}|${JSON.stringify(vis.apresentacoes)}`;
    const key = `${editor.store.version}|${view3dId}|${darkAgora}|${v3.shadows}|${v3.edges}|${v3.style}|${background}|${openOpenings}|${showLevels}|${visKey}|${texturasVersao}`;
    modelKeyMemo.current = {
      version: editor.store.version,
      view3dId,
      dark: darkAgora,
      shadows: v3.shadows,
      edges: v3.edges,
      style: v3.style,
      background,
      openOpenings,
      showLevels,
      hidden: vis.hidden,
      revealed: vis.revealed,
      toneCategories: vis.toneCategories,
      apresentacoes: vis.apresentacoes,
      texturasVersao,
      visKey,
      key,
    };
    if (key === modelKey.current) return false;
    modelKey.current = key;
    const m = model.current;
    // Projeto novo ou aberto: a montagem não herda os níveis do anterior (o nível "antigo" iria para a cena com a chave nova).
    if (geracaoMontagem.current !== editor.geracaoDoProjeto) {
      geracaoMontagem.current = editor.geracaoDoProjeto;
      montagem.current?.cancelar();
    }
    // Os níveis entram em fatias (ver montagem3dProgressiva.ts): a tela não espera o projeto inteiro. Depois da
    // primeira montagem, `atualizar` só re-resolve os níveis que a edição alcançou — e nada no tema/visibilidade.
    montagem.current ??= criarMontagemVista3d(m, (id) => editor.resolved(id), (id) => editor.resolucaoPronta(id));
    if (montagem.current.montados === 0) {
      shadersAquecidos.current = false;
      shadersAgendados.current = false;
      // Posiciona a câmera antes do 1º pavimento para evitar rebuild de LOD após o `fit()` final.
      if (!st.seen3d && !view3dViewIdAtivo(st)) m.enquadrarProjeto(p);
    }
    // Gancho de depuração (`?debug=1`): o e2e de perf espera `montados` chegar ao total de níveis. O autopreparo do
    // bench (`?bench=orbit`, WP-A0) observa o mesmo gancho para saber a hora de soltar os 300 quadros.
    if (typeof location !== 'undefined' && (new URLSearchParams(location.search).has('debug') || benchModo.current === 'orbit')) Object.assign(window, { __hestia3dMontagem: montagem.current });
    montagem.current.atualizar(p, { edges: v3.edges, shadows: v3.shadows, dark: darkAgora, hidden: vis.hidden, revealed: vis.revealed, toneCategories: vis.toneCategories, apresentacoes: vis.apresentacoes }, st.levelId);
    return true;
  }, [paneId, visibilidadeDaVista]);
  // Kernel Rust carregado depois da primeira montagem: o que foi desenhado sem os guarda-corpos (3D, planta, corte) é invalidado e refeito
  // (mesmo padrão do "calculando…" das paredes). A chave do nível na cena 3D também muda (marca `gc0` -> `gc1`).
  useEffect(
    () =>
      servicoGuardaCorpo().aoMudarPronto(() => {
        modelKey.current = '';
        planFrame.current?.reset();
        quadroRef.current?.invalidar();
        useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
      }),
    [],
  );
  // Textura do catálogo terminou de baixar: os materiais do 3D são refeitos com ela (adiado enquanto a câmera se move).
  useEffect(() => {
    let cancelar: (() => void) | null = null;
    const desligar = texturas3d.aoMudar(() => {
      const aplicar = (): void => {
        cancelar = null;
        model.current.acordarTexturas();
        modelKey.current = '';
        quadroRef.current?.invalidar();
        useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
      };
      if (emMovimento()) {
        cancelar?.();
        cancelar = quandoParado(aplicar);
      } else {
        aplicar();
      }
    });
    return () => {
      cancelar?.();
      desligar();
    };
  }, []);
  // Idem para a massa: no corte/elevação as linhas vêm do kernel; ao ficar pronto, o desenho é refeito.
  useEffect(
    () =>
      servicoMassa().aoMudarPronto(() => {
        modelKey.current = '';
        planFrame.current?.reset();
        quadroRef.current?.invalidar();
        useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
      }),
    [],
  );
  // Idem para a parede cortina: sem o kernel só o eixo aparece; quando ele chega, 3D e planta são refeitos.
  useEffect(
    () =>
      servicoCortina().aoMudarPronto(() => {
        modelKey.current = '';
        planFrame.current?.reset();
        quadroRef.current?.invalidar();
        useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
      }),
    [],
  );
  // Idem para o terreno: sem o kernel só a borda de reserva aparece; quando ele chega, 3D e planta são refeitos.
  useEffect(
    () =>
      ligarRepinturaDoTerreno(servicoTerreno(), {
        zerarChaveDoModelo: () => { modelKey.current = ''; },
        reiniciarPlanta: () => planFrame.current?.reset(),
        invalidarQuadro: () => quadroRef.current?.invalidar(),
        pedirDesenho: () => useUi.setState((x) => ({ previewTick: x.previewTick + 1 })),
      }),
    [],
  );
  useEffect(() => {
    registrarPreparo3d(() => {
      iniciarMontagem3d(darkRef.current, paneState());
      return montagem.current ? { montados: montagem.current.montados, total: montagem.current.total } : null;
    });
    return () => registrarPreparo3d(null);
  }, [iniciarMontagem3d, paneState]);
  // Primeira abertura do 3D: com a planta na tela, monta a malha depois de uma pausa nas edições (ver preparo3dOcioso.ts).
  // Só antes do primeiro uso do 3D; depois disso a montagem incremental cuida das edições.
  useEffect(() => {
    const agenda = criarAgendaPreparo3d({
      pode: () => {
        const st = useUi.getState();
        return podePreaquecer3d(st.seen3d, st.view, Object.keys(editor.project.elements).length);
      },
      // Prévia viva (mover/girar/copiar/desenhar) ou gesto recente: o preparo 3D espera e tenta de novo depois.
      ocupado: () => ocupadoComFerramenta(),
      iniciar: () => { iniciarPreparo3d(); },
    });
    const cancelarAssinatura = editor.store.subscribe(() => agenda.pedir());
    agenda.pedir();
    return () => {
      cancelarAssinatura();
      agenda.cancelar();
    };
  }, []);

  // Miniatura do projeto (salvar na biblioteca): a cena 3D precisa estar montada mesmo com a planta na tela. Monta o que
  // faltar agora e enquadra a câmera se ela nunca foi enquadrada — senão o quadro sai só com o fundo.
  useEffect(() => {
    registrarPreparoCena3D(() => {
      if (!editor.project) return false;
      iniciarMontagem3d(darkRef.current, paneState());
      montagem.current?.montarTudo();
      if (!montagem.current || montagem.current.montados === 0) return false;
      if (!paneState().seen3d) {
        model.current?.fit();
        useUi.setState({ seen3d: true });
      }
      return true;
    });
    return () => registrarPreparoCena3D(null);
  }, [iniciarMontagem3d, paneState]);

  // ---- desenho ----
  const renderQuadro = useCallback(() => {
    const st = paneState();
    const { w, h } = sizeRef.current;
    if (!ready || w < 10 || h < 10 || !visibleRef.current) return;
    // Saiu da prévia do Colar alinhado: tira os fantasmas e devolve a câmera de antes do comando.
    if (!st.pastePreview && fantasmas.current) {
      fantasmas.current.limpar();
      fantasmas.current.grupo.removeFromParent();
      previaProjeto.current = null;
      previaRascunho.current = null;
      limparPreviaPreparada();
      if (!consumirManterCameraDaPrevia() && restaurarCamera(model.current.orbit, cameraAntesDaPrevia.current)) cameraAntesDaPrevia.current = null;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    dprRef.current = dpr;
    const g = gpuRef.current;
    const p = editor.project;
    // Estilo visual do PRÓPRIO painel (`pane.style`) sobre o da vista (3D salva ou projeto); painel sem estilo usa a vista como está.
    const estilo = estiloDoPainelAgora(paneId);
    const pEstilo = projetoDoPainel(
      p,
      estilo,
      st.view === '3d'
        ? { kind: '3d', viewId: view3dViewIdAtivo(st) ?? undefined }
        : st.view === 'section'
          ? { kind: 'section' }
          : { kind: 'plan', levelId: st.levelId, planId: planViewIdDe(st) },
    );
    const vis = visibilidadeDaVista(pEstilo, st);
    const theme = dark ? DARK : LIGHT;
    // A montagem 3D pronta com a planta na tela (preparo em segundo plano): compila os shaders do 3D no tempo ocioso.
    // A primeira abertura paga essa compilação no primeiro quadro (segundos no renderizador por software); feita antes,
    // a aba 3D abre sem esse engasgo. Só depois que todos os níveis estão na cena e nada mudou no meio.
    if (g && st.view !== '3d' && !st.pastePreview && !shadersAquecidos.current && !shadersAgendados.current && !emMovimento() && montagem.current && montagem.current.total > 0 && montagem.current.montados >= montagem.current.total) {
      shadersAgendados.current = true;
      agendarPadrao(() => {
        shadersAgendados.current = false;
        if (emMovimento()) return;
        shadersAquecidos.current = true;
        const atual = gpuRef.current;
        if (!atual) return;
        // `compile` cria os programas agora (no tempo ocioso) e devolve na hora. Não se usa `compileAsync`: ele espera os
        // materiais num temporizador e lança "isReady de undefined" se a cena for trocada ou descartada nesse intervalo
        // (abrir outro modelo logo após carregar), erro que o `catch` da promessa não alcança.
        const renderer = atual.gpu.renderer as THREE.WebGLRenderer & { compile?: (cena: THREE.Object3D, camera: THREE.Camera) => unknown };
        if (typeof renderer.compile !== 'function') return;
        try {
          renderer.compile(model.current.scene, model.current.orbit.camera);
        } catch {
          // Backend sem compilação antecipada: a primeira abertura compila no primeiro quadro, como antes.
        }
      });
    }
    if (st.view === '3d') {
      secDl.current = null;
      secLive.current = false;
      if (!g) return;
      const m = model.current;
      // Na prévia do Colar alinhado não há realce de cursor (os cliques de edição estão desligados).
      if (st.pastePreview && st.hover) useUi.setState({ hover: null });
      // Picking por ID buffer na GPU (R3): WebGL2 com MRT. No WebGPU (ou sem suporte) o BVH continua respondendo.
      const picker =
        g.gpu.backend === 'webgl2'
          ? (pickGpu.current ??= new PickGpu3d({
              renderer: g.gpu.renderer,
              raiz: m.scene,
              aoResolver: () => useUi.setState((x) => ({ previewTick: x.previewTick + 1 })),
            }))
          : null;
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (picker && (pickSize.current.w !== pw || pickSize.current.h !== ph)) {
        picker.redimensionar(pw, ph);
        pickSize.current = { w: pw, h: ph };
      }
      if (iniciarMontagem3d(dark, st)) {
        // Prévia do Colar alinhado: a cena precisa aparecer completa no mesmo quadro, não pavimento por pavimento.
        if (st.pastePreview && montagem.current && montagem.current.montados < p.levels.length) montagem.current.montarTudo();
        picker?.invalidar();
      }
      // Sobreposições efêmeras de plugins (`view.overlay`): atualiza a camada à parte quando a store, o modelo ou a
      // montagem progressiva mudam; nada é gravado no projeto nem no modelo.
      const chaveOverlay = `${overlayStore.version()}|${modelKey.current}|${montagem.current?.montados ?? 0}`;
      if (chaveOverlay !== overlayKey.current) {
        overlayKey.current = chaveOverlay;
        m.setPluginOverlays(overlayStore.entries());
      }
      // Visualização nativa das armaduras (fora do overlay de plugins): memoizada por projeto (WeakMap) e por modo.
      const modoArmaduras = useArmadurasVisiveis.getState().modo;
      const chaveArmadura = `${modoArmaduras}|${editor.store.contentVersion}|${modelKey.current}|${montagem.current?.montados ?? 0}`;
      if (chaveArmadura !== armaduraKey.current) {
        armaduraKey.current = chaveArmadura;
        if (modoArmaduras === 'off') m.setArmaduras(null, 'off');
        else m.setArmaduras(dadosArmadurasDoProjeto(p), modoArmaduras);
      }
      // Montagem concluída em segundo plano (preparo do projeto, com a planta na tela): o enquadramento inicial fica para
      // a primeira vez que a aba 3D aparece.
      if (!st.seen3d && montagem.current && montagem.current.total > 0 && montagem.current.montados >= montagem.current.total) {
        m.fit();
        useUi.setState({ seen3d: true });
      }
      // WP-A0: cena 3D montada — é aqui (e só com `?bench=orbit`) que o bench começa. Cada passo gira a
      // câmera com o `orbit.orbit` do arrasto e pede o próximo quadro; o resumo vai para o título da janela.
      if (benchModo.current === 'orbit' && !bench.current && montagem.current && montagem.current.total > 0 && montagem.current.montados >= montagem.current.total) {
        bench.current = iniciarBenchOrbita(m.orbit, (titulo) => { document.title = titulo; });
      }
      if (bench.current?.passo(performance.now())) useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
      // O nível selecionado no datum (clique no 3D) é aplicado à cena a cada quadro; sem mudança, não refaz nada.
      m.selecionarNivel(p, st.selectedLevel);
        // Realce da seleção, do elemento sob o cursor e do aviso de conflito (decisão 0044, amarelo).
        m.eixosOrigem.definir(st.showOrigemEixos);
        const quadroEmDestaque = st.moduloDestaque?.quadroId;
        const hlChave3d = `${editor.store.version}|${st.selection.join(',')}|${st.hover ?? ''}|${st.avisoParede ?? ''}|${st.circuitoDestaque ?? ''}|${st.moduloDestaque ? `${st.moduloDestaque.quadroId}:${st.moduloDestaque.moduloId}` : ''}|${st.subElemento ? JSON.stringify(st.subElemento) : ''}|${hover3d.current.alca ?? ''}`;
        if (hlChave3d !== ultimaHl3dRef.current) {
          ultimaHl3dRef.current = hlChave3d;
          const destaqueFluxo3d = idsDoDestaqueDeFluxo(p, st);
          const selecaoRealce3d = destaqueFluxo3d.ids.length > 0
            ? [...new Set([...st.selection, ...destaqueFluxo3d.ids, ...(destaqueFluxo3d.quadroId ? [destaqueFluxo3d.quadroId] : [])])]
            : st.selection;
          // O quadro com um circuito destacado não recebe o azul da seleção por cima: os condutores têm de ficar legíveis.
          m.highlight(quadroEmDestaque ? selecaoRealce3d.filter((id) => id !== quadroEmDestaque) : selecaoRealce3d, st.hover === quadroEmDestaque ? null : st.hover, st.avisoParede ? [st.avisoParede] : []);
          m.highlightSubelemento(p, st.subElemento);
          sincronizarLigacoes3d(m.scene, p, st.selection, st.ligacaoSelecionada, hover3d.current.alca);
          sincronizarDestaqueFiacao3d(m.scene, p, st.moduloDestaque ?? null, st.circuitoDestaque ?? null);
        }
        const insercaoBlocoAtivo = useInsercaoBloco.getState().ativo !== null;
        const segsPuxada = segmentosDaPuxada();
        const desenhaNo3d = insercaoBlocoAtivo || editor.activeTool.pick3d === true;
        const precisaPrevia3d =
          editor.activeTool.id !== 'select'
          || insercaoBlocoAtivo
          || segsPuxada !== null
          || editor.activeTool.preview3d !== undefined
          || previa3dAtivaRef.current;
        const segs3d = precisaPrevia3d
          ? sincronizarPrevia3d(m.scene, ferramentaDaPrevia(editor.activeTool), true, segsPuxada ?? (desenhaNo3d && editor.activeTool.id !== 'select' || insercaoBlocoAtivo ? planoSegs.current : []))
          : [];
        previa3dAtivaRef.current = segs3d.length > 0 || editor.activeTool.id !== 'select' || insercaoBlocoAtivo || segsPuxada !== null;
        const snapTipEl = snap3dTipRef.current;
        if (snapTipEl) {
          const tip = segs3d.length > 0 ? dicaSnap3dEmTela(m.orbit.camera, { width: w, height: h }, segs3d) : null;
          if (tip) {
            if (snapTipEl.textContent !== tip.text) snapTipEl.textContent = tip.text;
            snapTipEl.style.transform = `translate(${Math.round(tip.x)}px, ${Math.round(tip.y)}px) translate(8px, -100%)`;
            snapTipEl.style.display = 'block';
          } else if (snapTipEl.style.display !== 'none') {
            snapTipEl.style.display = 'none';
          }
        }
        if (st.facePaint.active && st.facePaint.hoverHit) {
          const hit = st.facePaint.hoverHit;
          const hlKey = `${editor.store.version}|${st.facePaint.mode}|${st.facePaint.layerMode}|${hit.elementId}|${hit.face}|${hit.layerIndex}`;
          if (hlKey !== faceHighlightKeyRef.current) {
            clearFaceHighlight();
            faceHighlightKeyRef.current = hlKey;
            const color = st.facePaint.mode === 'studioPick' ? 0x10b981 : 0x3b82f6;
            const hlMesh = faceHighlightMesh(p, hit, st.facePaint.layerMode, color);
            if (hlMesh) {
              hlMesh.userData = { ...hlMesh.userData, naoCapturar: true };
              m.scene.add(hlMesh);
              faceHighlightRef.current = hlMesh;
            }
          } else if (faceHighlightRef.current && faceHighlightRef.current.parent !== m.scene) {
            m.scene.add(faceHighlightRef.current);
          }
        } else {
          clearFaceHighlight();
        }
        // Prévia do Colar alinhado: fantasmas violeta do rascunho, enquadrados uma vez por rascunho.
        const camada = (fantasmas.current ??= new CamadaFantasmas());
        if (st.pastePreview) {
          if (!cameraAntesDaPrevia.current) cameraAntesDaPrevia.current = guardarCamera(m.orbit);
          const rascunho = rascunhoDaPrevia(st.pastePreview.levelIds, st.pastePreview.link);
          if (rascunho) {
            camada.atualizar(rascunho, p);
            if (camada.grupo.parent !== m.scene) m.scene.add(camada.grupo);
            if (previaRascunho.current !== rascunho) {
              previaRascunho.current = rascunho;
              // Enquadra a origem e os destinos: a caixa do modelo mais a dos fantasmas.
              const caixa = camada.caixa.union(m.bounds());
              if (!caixa.isEmpty()) m.orbit.fit(caixa);
            }
          } else {
            camada.limpar();
            camada.grupo.removeFromParent();
          }
        }
      // No 1º quadro 3D desliga o passe/shader de sombra para liberar pintura imediata; as sombras entram logo em seguida.
      const primeiroQuadro3d = !viuQuadro3d.current;
      if (primeiroQuadro3d) viuQuadro3d.current = true;
      const sombraLigada = view3dOf(pEstilo).shadows;
      g.gpu.renderer.shadowMap.enabled = sombraLigada && !primeiroQuadro3d;
      ajustarTamanhoGpu(g, w, h, dpr);
      // Animação da câmera (ViewCube, Início): avança a cada quadro e pede o próximo enquanto anima.
      if (m.orbit.step(performance.now())) {
        marcarInteracao();
        useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
      }
      // "Ir para o ponto de vista": aplica a câmera pedida no primeiro quadro depois de abrir a aba 3D.
      const pendente = consumirCameraPendente();
      if (pendente) aplicarCameraNaOrbita(m.orbit, pendente);
      m.orbit.setAspect(w, h);
      // Sombra suja (edição) e gesto de câmera ativo (ou 1º quadro 3D): o mapa espera o próximo quadro para liberar o 1º quadro útil rápido.
      const adiarSombra = sombraLigada && (emMovimento() || primeiroQuadro3d);
      m.sombra.aplicar(g.gpu.renderer, adiarSombra);
      if (adiarSombra && (m.sombra.sujo || primeiroQuadro3d) && sombraAdiada.current === null) {
        const esperaSombra = primeiroQuadro3d && !emMovimento() ? 64 : Math.max(200, msAteParar() + 40);
        const agendarSombra = (): void => {
          sombraAdiada.current = setTimeout(() => {
            sombraAdiada.current = null;
            if (emMovimento()) { agendarSombra(); return; }
            useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
          }, esperaSombra);
        };
        agendarSombra();
      }
      const alvoGizmo = !st.pastePreview && st.selection.length === 1 ? alvoComponente3D(p, st.selection[0]!) : null;
      gizmoComp.current?.atualizar(alvoGizmo, m.orbit.camera.position, sincronizarModoGizmo(alvoGizmo?.id ?? null));
      const blocoAtivo = useInsercaoBloco.getState().ativo;
      previaBlocoRef.current?.atualizar(
        blocoAtivo ? blocoAtivo.projetoPrevia : null,
        blocoAtivo && blocoAtivo.ultimoPonto ? blocoAtivo.rascunho : null,
      );
      quadroDaCaixa(m, g.gpu.renderer, pEstilo, view3dViewIdAtivo(st));
      m.renderizarComArmaduras(() => safeRender(g, m.scene, m.orbit.camera));
      if (m.temTexturasPendentes && texturaRafRef.current === null) {
        const avancar = (): void => {
          texturaRafRef.current = null;
          if (!visibleRef.current || paneState().view !== '3d') return;
          if (emMovimento()) {
            texturaRafRef.current = requestAnimationFrame(avancar);
            return;
          }
          const renderer = gpuRef.current?.gpu.renderer as { initTexture?: (tex: THREE.Texture) => void } | undefined;
          const restam = m.avancarTexturas(1, renderer);
          agendarQuadroDiretoRef.current();
          if (restam) texturaRafRef.current = requestAnimationFrame(avancar);
        };
        texturaRafRef.current = requestAnimationFrame(avancar);
      }
      publish(NO_LABELS, null);
      return;
    }
    viuQuadro3d.current = false;
    clearFaceHighlight();
    if (snap3dTipRef.current && snap3dTipRef.current.style.display !== 'none') snap3dTipRef.current.style.display = 'none';
    // Painel inativo: câmera 2D própria do canvas, enquadrando a vista dele; o ativo usa a do controlador (como sempre).
    const ativo = isActiveRef.current;
    const antes = ativo ? editor.viewport() : (ownCamera.current?.v ?? null);
    const v = ativo ? editor.ensureViewport(w, h) : ownViewport(ownCamera, st, w, h, saved2d());
    // O tamanho do canvas mudou: as cotas (HTML) recalculam a posição com a vista nova (C07).
    if (antes && antes !== v) useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
    const pf = (planFrame.current ??= new PlanFrame(plan.current));
    // Vista de corte: a cena é refeita por inteiro (ver `PlanFrame`).
    if (st.view === 'section') {
      pf.reset(); quadroRef.current?.invalidar();
      // Lista BASE do corte: muda só com projeto/vista/tema/seleção/hover/gráficos/anotações/extensões. Fica em `secDl`
      // e só é reenviada quando a referência muda — prévia, inferência e alças vão para as camadas vivas, abaixo.
      vperf?.mark('b_ini');
      const built = buildSectionFrame(v, dark, vis.hidden, vis.revealed, vis.toneCategories, vis.apresentacoes, lang, pEstilo, st, ativo ? undefined : (ownSectionFrame.current ??= new SectionFrame()), ativo ? cotasComTextoOculto(st.dimValorEditandoKey, st.dimEditId) : undefined);
      vperf?.mark('b_fim');
      if (!built && secVazia.current?.bg !== theme.bg) secVazia.current = { bg: theme.bg, dl: { background: theme.bg, fills: [], strokes: [], labels: [] } };
      const baseDl = built ?? secVazia.current!.dl;
      // Camada viva (t,z): prévia das ferramentas, alças da abertura selecionada e a inferência (marcador/guias/tooltip).
      // Ela não entra na lista base para o hover não reenviar a seção inteira.
      const liveFills: PlanDrawList['fills'] = [];
      const liveStrokes: PlanDrawList['strokes'] = [];
      const liveLabels: PlanDrawList['labels'] = [];
      for (const it of ativo ? editor.activeTool.preview() : []) {
        // Linha de destaque (halo): o MESMO desenho da planta (`previewOverlay`), para o Alinhar ficar igual nas duas vistas.
        if (it.kind === 'line' && it.halo) liveStrokes.push(...previewOverlay([it], theme, () => []).strokes);
        else if (it.kind === 'line') liveStrokes.push({ pts: [it.a, it.b], closed: false, widthPx: 1, color: theme.ink, alpha: 1, ...(it.dashed ? { dash: [4, 3] } : {}) });
        else if (it.kind === 'polygon') liveStrokes.push({ pts: it.ring, closed: true, widthPx: 1, color: theme.ink, alpha: 1, ...(it.dashed ? { dash: [4, 3] } : {}) });
        else if (it.kind === 'label' && it.dimensionStyle) {
          // Prévia de cota no corte: texto de papel com a fonte da família (sem a caixa do rótulo de interface).
          const estilo = dimensionStyleFor(p.settings, { familyId: st.options.dimensionFamilyId ?? undefined });
          for (const l of sectionLabelsAt([{ at: it.at, text: it.text, center: true, rotation: it.rotation, color: theme.ink, papel: { escala: editor.viewScale(st), fontMm: estilo.textHeight > 0 ? estilo.textHeight : 2.5 } }], v.zoom)) liveLabels.push(l);
        } else if (it.kind === 'label') liveLabels.push({ at: it.at, text: it.text, tone: 'info' });
        else if (it.kind === 'point' || it.kind === 'sectionHandle') {
          const r = 3 / Math.max(v.zoom, 1);
          liveStrokes.push({ pts: [{ x: it.at.x - r, y: it.at.y }, { x: it.at.x + r, y: it.at.y }], closed: false, widthPx: 1, color: theme.select, alpha: 1 });
          liveStrokes.push({ pts: [{ x: it.at.x, y: it.at.y - r }, { x: it.at.x, y: it.at.y + r }], closed: false, widthPx: 1, color: theme.select, alpha: 1 });
        }
      }
      const secResult = st.sectionId ? editor.sectionOf(st.sectionId) : null;
      const selectedOpening = st.selection.find((id) => secResult?.openings.some((o) => o.openingId === id));
      if (secResult && selectedOpening) {
        const handles = sectionOpeningHandles(secResult, selectedOpening).filter((h) => h.kind === 'sill' || h.kind === 'head');
        const values = sectionOpeningValues(p, selectedOpening);
        const previewZ = sectionHandlePreview.current;
        const atOf = (h: SectionHandle): Pt => (previewZ !== null && (h.kind === 'sill' || h.kind === 'head') ? { x: h.at.x, y: previewZ } : h.at);
        const r = 3 / Math.max(v.zoom, 1);
        for (const h of handles) {
          const at = atOf(h);
          liveStrokes.push({ pts: [{ x: at.x - r, y: at.y - r }, { x: at.x + r, y: at.y - r }, { x: at.x + r, y: at.y + r }, { x: at.x - r, y: at.y + r }], closed: true, widthPx: 1, color: theme.select, alpha: 1 });
        }
        const sill = handles.find((h) => h.kind === 'sill');
        const head = handles.find((h) => h.kind === 'head');
        if (sill && head && values) {
          const a = atOf(sill);
          const b = atOf(head);
          liveStrokes.push({ pts: [a, b], closed: false, widthPx: 1, color: theme.select, alpha: 0.8, dash: [3, 2] });
          liveLabels.push({ at: { x: a.x, y: a.y }, text: t('cvv_preview_sill', { value: formatQuantity(unitsOf(p), 'length', values.sill, { lang }) }), dx: 6, dy: -8, tone: 'info' });
          liveLabels.push({ at: { x: b.x, y: b.y }, text: t('cvv_preview_height', { value: formatQuantity(unitsOf(p), 'length', values.height, { lang }) }), dx: 6, dy: -8, tone: 'info' });
        }
      }
      // Alças de altura do elemento selecionado: quadradinhos no topo/base (ou no perfil do telhado/desnível). Durante o
      // arraste a cota nova sai num rótulo vivo, antes de qualquer gravação.
      if (secResult && st.selection.length > 0) {
        const grips = sectionHeightGrips(p, secResult, st.selection);
        const hd = sectionHeightDrag.current;
        const r = 3 / Math.max(v.zoom, 1);
        for (const g of grips) {
          const ativo = !!hd && hd.grip.id === g.id && hd.grip.kind === g.kind;
          const at = ativo && hd ? { x: g.at.x, y: hd.z } : g.at;
          liveStrokes.push({ pts: [{ x: at.x - r, y: at.y - r }, { x: at.x + r, y: at.y - r }, { x: at.x + r, y: at.y + r }, { x: at.x - r, y: at.y + r }], closed: true, widthPx: 1, color: theme.select, alpha: ativo ? 1 : 0.8 });
        }
        if (hd) {
          const at = { x: hd.grip.at.x, y: hd.z };
          liveStrokes.push({ pts: [{ x: at.x, y: hd.grip.at.y }, at], closed: false, widthPx: 1, color: theme.select, alpha: 0.7, dash: [3, 2] });
          liveLabels.push({ at, text: formatQuantity(unitsOf(p), 'length', hd.z, { lang }), dx: 6, dy: -8, tone: 'info' });
        }
      }
      if (secResult && st.hover && st.hover !== st.selectedLevel) {
        // Nível sob o cursor (antes do clique): traço leve na cor de hover, sem as alças da seleção.
        if (secResult.levels.some((l) => l.levelId === st.hover)) {
          const view = p.views.find((x) => x.id === st.sectionId);
          liveStrokes.push(...sectionLevelHighlightOps(secResult, view?.levelExtents, st.hover, editor.viewScale(st), theme.selectHover, { heads: view?.levelHeads, zoom: v.zoom, style: 'hover' }));
        }
      }
      // Arrasto do nível: prévia barata (só desloca realce e rótulo; o corte e a lista base não são refeitos). A cota nova sai
      // num rótulo atualizado direto no DOM, sem passar pela lista de rótulos do React (que reconciliaria todos os rótulos do
      // corte a cada quadro). Fora do arrasto, o rótulo some.
      let arrastoNivel: ReturnType<typeof sectionLevelDragPreview> | null = null;
      if (secResult && st.selectedLevel) {
        // Nível selecionado: linha cheia, cabeça e alças das pontas na cor de seleção (na cota/extensão da prévia, se arrastando).
        const ld = sectionLevelDrag.current;
        const gd = sectionLevelGripDrag.current;
        const hd = sectionLevelHeadDrag.current;
        const view = p.views.find((x) => x.id === st.sectionId);
        if (ld) {
          const nome = p.levels.find((l) => l.id === ld.levelId)?.name ?? '';
          arrastoNivel = sectionLevelDragPreview({ result: secResult, extents: view?.levelExtents, heads: view?.levelHeads, levelId: st.selectedLevel, z: ld.z, scale: editor.viewScale(st), zoom: v.zoom, color: theme.select, text: `${nome} ${formatQuantity(unitsOf(p), 'length', cotaExibida(p, ld.z), { lang })}` });
          liveStrokes.push(...arrastoNivel.strokes);
        } else liveStrokes.push(...sectionLevelHighlightOps(secResult, view?.levelExtents, st.selectedLevel, editor.viewScale(st), theme.select, { ...(gd?.extent ? { extentOverride: gd.extent } : {}), heads: view?.levelHeads, ...(hd ? { headOverride: hd.head ?? null } : {}), zoom: v.zoom }));
      }
      const chipNivel = levelChipRef.current;
      if (chipNivel) {
        if (arrastoNivel) {
          const { chip } = arrastoNivel;
          if (chipNivel.textContent !== chip.text) chipNivel.textContent = chip.text;
          chipNivel.style.transform = levelChipTransform(v, chip.at);
          chipNivel.style.display = 'block';
        } else if (chipNivel.style.display !== 'none') chipNivel.style.display = 'none';
      }
      const dimDrag = sectionDimDrag.current;
      if (dimDrag && st.sectionId) {
        const cmd = sectionDimensionGripCommand(p, st.sectionId, dimDrag.grip, dimDrag.at, editor.viewScale(st));
        const ann = sectionAnnotationsOf(p.views.find((x) => x.id === st.sectionId));
        const r = 3 / Math.max(v.zoom, 1);
        if (dimDrag.grip.kind === 'noteText') {
          // Texto de anotação arrastado: mostra o bloco na posição nova (o desenho base só tem o antigo).
          const t = ann.texts.find((x) => x.id === dimDrag.grip.id);
          if (t) {
            liveLabels.push({ at: { ...dimDrag.at }, text: t.text, tone: 'info', ...(t.rotation ? { rotation: t.rotation } : {}) });
            liveStrokes.push({ pts: [{ x: dimDrag.at.x - r, y: dimDrag.at.y }, { x: dimDrag.at.x + r, y: dimDrag.at.y }], closed: false, widthPx: 1, color: theme.select, alpha: 1 });
            liveStrokes.push({ pts: [{ x: dimDrag.at.x, y: dimDrag.at.y - r }, { x: dimDrag.at.x, y: dimDrag.at.y + r }], closed: false, widthPx: 1, color: theme.select, alpha: 1 });
          }
        } else {
          const dim = ann.dimensions.find((x) => x.id === dimDrag.grip.id);
          const patch = cmd && cmd.type === 'updateDimension' ? cmd.patch : {};
          const next = dim ? { ...dim, ...patch } : undefined;
          if (next && !next.angular) {
            const style = dimensionStyleFor(p.settings, next);
            const pts = sectionDimensionPoints(next);
            const gd = dimensionGeometry(pts.a, pts.b, next.offset, editor.viewScale(st) / 1000, next.textHeight ?? style.textHeight, next.textAt, {
              extensionGapMm: style.extensionGap,
              extensionOvershootMm: style.extensionOvershoot,
              tickHalfMm: style.tickSize / 2,
              textGapMm: style.textGap,
              centered: style.textPlacement === 'centered',
              readConvention: style.readConvention,
            });
            for (const [a1, b1] of [gd.line, ...gd.extensions]) liveStrokes.push({ pts: [a1, b1], closed: false, widthPx: 1, color: theme.select, alpha: 0.9, dash: [4, 3] });
            liveLabels.push({ at: gd.textAt, text: dimensionText(p, next, unitsOf(p), dimensionFormatStyle(style)), tone: 'info' });
            // Chamada do valor na posição nova (com o cotovelo arrastado).
            const cam = dimLeaderPath(p, { ...next, refs: undefined }, pts.a, pts.b, editor.viewScale(st));
            if (cam) for (let i = 0; i + 1 < cam.length; i++) liveStrokes.push({ pts: [cam[i]!, cam[i + 1]!], closed: false, widthPx: 1, color: theme.select, alpha: 0.9, dash: [4, 3] });
          }
        }
      }
      const live = sectionLiveOps({ project: p, inference: ativo ? editor.activeTool.inference() : null, theme });
      liveFills.push(...live.fills);
      liveStrokes.push(...live.strokes);
      liveLabels.push(...live.labels);
      // Rótulos do desenho base no zoom corrente (mm de papel × escala → px), como o `PlanFrame` faz na planta: sem esta
      // passagem o valor da cota chegava à camada HTML sem `fontPx` e saía no estilo de "chip" (`dim-label`), em caixa.
      const baseLabels = baseLabelsAtZoom(baseDl.labels, v.zoom, secBaseLabels);
      const labels = liveLabels.length > 0 ? [...baseLabels, ...liveLabels] : baseLabels;
      const hasLive = liveFills.length > 0 || liveStrokes.length > 0;
      if (g) {
        ajustarTamanhoGpu(g, w, h, dpr);
        plan.current.setViewport(v);
        if (baseDl !== secDl.current) {
          // A lista base mudou: `setDrawList` limpa TODAS as camadas (inclusive as vivas), que são reaplicadas no mesmo quadro.
          plan.current.setDrawList(baseDl, v);
          vperf?.mark('dl_fim');
          secDl.current = baseDl;
          secLive.current = false;
        }
        if (hasLive || secLive.current) {
          plan.current.setSlot('fillsLive', liveFills, [], v);
          plan.current.setSlot('strokesLive', [], liveStrokes, v);
          secLive.current = hasLive;
        }
        safeRender(g, plan.current.scene, plan.current.camera);
        vperf?.mark('r_fim');
      } else if (cpuRef.current) {
        // Sem GPU, o Canvas2D recebe base + viva juntas numa lista só.
        drawPlanOnCanvas(cpuRef.current, { ...baseDl, fills: [...baseDl.fills, ...liveFills], strokes: [...baseDl.strokes, ...liveStrokes], labels }, v, dpr);
      }
      publish(labels, v);
      labelLayer.current?.syncView(v, latestLabels.current);
      return;
    }
    secDl.current = null;
    secLive.current = false;
    if (levelChipRef.current && levelChipRef.current.style.display !== 'none') levelChipRef.current.style.display = 'none';
    // Planta: pan e zoom mudam a câmera; geometria, sobreposição e grade só são refeitas quando a chave muda (PlanFrame).
    const quadro = (quadroRef.current ??= new QuadroPlanta({ provisorios: editor.provisorios, resolverReferencia: (id) => editor.resolved(id, false), pendente: (id) => editor.fluxo.pendente(id), pedirQuadro: () => useUi.setState((x) => ({ previewTick: x.previewTick + 1 })) }));
    // Grade visível quando o botão de grade está ligado ou quando a captura por grade está ativa (o que se captura, se vê).
    const gridOn = st.showGrid || (st.options.snap?.enabled !== false && !!st.options.snap?.grid);
    // Caminho rápido de pan/zoom: sem mudança de modelo/seleção/visibilidade/ferramenta e dentro dos mesmos limiares de zoom e grade.
    const edicaoTerreno = ativo ? edicaoParaAVista(st, editor.activeTool, v) : null;
    const visId = visMemo.current;
    const estiloKey = estiloKeyMemo.current?.ref === estilo ? estiloKeyMemo.current.key : (estiloKeyMemo.current = { ref: estilo, key: JSON.stringify(estilo) }).key;
    const areaPlan = st.planKind === 'area' && st.areaPlanId ? (p.areaPlans ?? []).find((x) => x.id === st.areaPlanId) : undefined;
    const blocoPlan = useInsercaoBloco.getState().ativo;
    const blocoPlanKey = blocoPlan && blocoPlan.ultimoPonto
      ? `${blocoPlan.familiaId}:${blocoPlan.rascunho.x}:${blocoPlan.rascunho.y}:${blocoPlan.rascunho.rotation}`
      : '';
    const cobPreventivo = usePreventivoUi.getState();
    const modoArmadurasPlanta = useArmadurasVisiveis.getState().modo;
    const chaveNaoCamera = [
      editor.store.version, st.levelId, dark, !!g, st.showOrigemEixos, st.showUnderlay, st.underlayLevel ?? '',
      st.showRoofProjection, st.mapaCorteAterro, gridOn, st.gridStep, st.planKind, planViewIdDe(st) ?? '',
      areaPlan ? JSON.stringify(areaPlan) : '', st.tagDrag ? st.tagDrag.roomId : '',
      visId ? `${visId.projeto === pEstilo ? '1' : '0'}:${visId.campos}` : '',
      estiloKey, blocoPlanKey, st.dimValorEditandoKey ?? '', st.dimEditId ?? '',
      st.selection.join(','), st.hover ?? '', st.avisoParede ?? '', st.tool,
      st.circuitoDestaque ?? '', st.moduloDestaque ? `${st.moduloDestaque.quadroId}:${st.moduloDestaque.moduloId}` : '',
      modoArmadurasPlanta, sketch ? 'sk' : '', edicaoTerreno ? 'te' : '',
      cobPreventivo.previasNivel === st.levelId ? cobPreventivo.previasChave : '',
      cobPreventivo.rotasNivel === st.levelId ? cobPreventivo.rotasChave : '',
      cobPreventivo.sugestao?.nivelId === st.levelId ? cobPreventivo.sugestao.placas.length : '',
      st.subElemento ? 'sub' : '', lang,
    ].join('|');
    // O rótulo em arraste muda de lugar sem mudar a chave: não vale o atalho de só mover a câmera.
    const podeMoverSoCamera = !edicaoTerreno
      && !sketch
      && !st.tagDrag
      && ultimoPlanoNaoCameraRef.current === chaveNaoCamera
      && visKeyMemo.current?.hidden === vis.hidden
      && visKeyMemo.current?.revealed === vis.revealed
      && visKeyMemo.current?.halftone === vis.halftone
      && visKeyMemo.current?.apresentacoes === vis.apresentacoes
      && (ativo ? editor.activeTool.preview().length === 0 && !editor.activeTool.inference() : true)
      && pf.podeApenasMoverCamera(v, gridOn, theme.bg, theme);
    if (podeMoverSoCamera && g) {
      ajustarTamanhoGpu(g, w, h, dpr);
      plan.current.setViewport(v);
      safeRender(g, plan.current.scene, plan.current.camera);
      pf.atualizarRotulosDoZoom(v.zoom);
      publish(pf.labels, v);
      labelLayer.current?.syncView(v, latestLabels.current);
      return;
    }
    const vm = visKeyMemo.current;
    const visKey = vm && vm.hidden === vis.hidden && vm.revealed === vis.revealed && vm.halftone === vis.halftone && vm.apresentacoes === vis.apresentacoes
      ? vm.key
      : (visKeyMemo.current = {
          hidden: vis.hidden, revealed: vis.revealed, halftone: vis.halftone, apresentacoes: vis.apresentacoes,
          key: `${[...vis.hidden].sort().join(',')}|${[...vis.revealed].sort().join(',')}|${[...vis.halftone].sort().join(',')}|${JSON.stringify(vis.apresentacoes)}`,
        }).key;
    // Cota com o campo de valor aberto: a planta não desenha o texto dela (o campo mostra por cima). Só o painel ativo tem
    // o campo; o inativo mostra a mesma cota com o texto. Entra na chave.
    const textoCotaOculto = isActiveRef.current ? cotasComTextoOculto(st.dimValorEditandoKey, st.dimEditId) : new Set<Id>();
    const textoCotaKey = [...textoCotaOculto].sort().join(',');
    const previasBloco = blocoPlan && blocoPlan.ultimoPonto
      ? previaDoComponenteEmPlanta(blocoPlan.projetoPrevia, blocoPlan.rascunho, theme)
      : [];
    // Cobertura, rotas de fuga e placas sugeridas do preventivo (M94 e M98): prévias calculadas fora do quadro; só valem para o nível ativo.
    const previasCobertura = [
      // Cobertura do preventivo só na planta de incêndio/Preventivo (auditoria P2-7), nunca em Arquitetura/Hidrossanitário.
      ...(plantaDeIncendioAtiva(pEstilo, st) && cobPreventivo.previasNivel === st.levelId ? cobPreventivo.previas : []),
      ...(cobPreventivo.rotasNivel === st.levelId ? cobPreventivo.rotas : []),
      ...(cobPreventivo.sugestao?.nivelId === st.levelId ? previasDasPlacas(cobPreventivo.sugestao.placas) : []),
    ];
    const previasExtra = previasCobertura.length ? [...previasBloco, ...previasCobertura] : previasBloco;
    const coberturaKey = previasCobertura.length ? `${cobPreventivo.previasChave}|${cobPreventivo.rotasChave}|${cobPreventivo.sugestao ? cobPreventivo.sugestao.placas.length : ''}` : '';
    const extra = quadro.desenhar({ quadro: pf, cena: g ? plan.current : null, v, tema: theme, nivel: st.levelId, versao: editor.store.version, contexto: [dark, !!g, v.zoom, st.showOrigemEixos, st.showUnderlay, st.underlayLevel, st.showRoofProjection, st.mapaCorteAterro, gridOn, st.gridStep, st.planKind, planViewIdDe(st) ?? '', areaPlan ? JSON.stringify(areaPlan) : '', st.tagDrag ? st.tagDrag.roomId : '', visKey, estiloKey, blocoPlanKey, textoCotaKey, coberturaKey, st.circuitoDestaque ?? '', st.moduloDestaque ? `${st.moduloDestaque.quadroId}:${st.moduloDestaque.moduloId}` : '', modoArmadurasPlanta].join('|'), atualizar: () => { const estado = { project: pEstilo, version: editor.store.version, levelId: st.levelId, v, theme, dark, gpu: !!g, showGrid: gridOn, showUnderlay: st.showUnderlay, underlayLevel: st.underlayLevel, showRoofProjection: st.showRoofProjection, roofPlanMode: st.planKind === 'roof', areaPlan, planId: planViewIdDe(st), tagGhost: st.tagDrag ? { roomId: st.tagDrag.roomId, at: st.tagDrag.at, ...(st.tagDrag.rotation ? { rotation: st.tagDrag.rotation } : {}) } : undefined, thinLines: thinLinesOn(pEstilo, { levelId: st.levelId, planId: planViewIdDe(st) }), selection: st.selection, circuitoDestaque: st.circuitoDestaque ?? null, moduloDestaque: st.moduloDestaque ?? null, hover: st.hover, aviso: st.avisoParede, preview: previasExtra.length ? [...(ativo ? editor.activeTool.preview() : []), ...previasExtra] : ativo ? editor.activeTool.preview() : [], inference: ativo ? editor.activeTool.inference() : null, resolve: quadro.resolver, sketch, hidden: vis.hidden, halftone: vis.halftone, revealed: vis.revealed, apresentacoes: vis.apresentacoes, lang, subelemento: st.subElemento, textoCotaOculto, ...(modoArmadurasPlanta === 'off' ? {} : { armaduras: { modo: modoArmadurasPlanta } }) }; return comEixosDaOrigem(comEdicaoDoTerreno(planFrameUpdateOf(estado), { project: pEstilo, levelId: st.levelId, v, theme, dark, hidden: vis.hidden }, edicaoTerreno), st.showOrigemEixos, v); } });
    ultimoPlanoNaoCameraRef.current = chaveNaoCamera;
    if (g) {
      ajustarTamanhoGpu(g, w, h, dpr);
      plan.current.setViewport(v);
      safeRender(g, plan.current.scene, plan.current.camera);
    } else if (cpuRef.current) drawPlanOnCanvas(cpuRef.current, QuadroPlanta.comProvisorio(pf.drawList(theme), extra), v, dpr);
    publish(pf.labels, v);
    // Alinha a camada HTML de texto no mesmo requestAnimationFrame do canvas da planta.
    // Isso evita o atraso de um render React entre a câmera e o texto da cota durante pan/zoom.
    labelLayer.current?.syncView(v, latestLabels.current);
  }, [size, ready, dark, sketch, paneId, rascunhoDaPrevia, iniciarMontagem3d, ajustarTamanhoGpu, visibilidadeDaVista, t, lang, paneState, isActiveRef, ownCamera, saved2d, clearFaceHighlight]);

  // Um quadro do rAF: o trabalho de CPU é medido do começo ao fim do desenho; com `?perf=1`, os contadores agrupam
  // draw calls/upload/rebuilds entre estes dois pontos. Sem perf, os métodos são no-op.
  const render = useCallback(() => medirQuadro(renderQuadro), [renderQuadro]);
  renderRef.current = render;

  // Qualquer mudança do estado agenda um quadro; o quadro decide o que refazer (ver PlanFrame).
  useEffect(() => {
    const sched = (): void => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(render); };
    agendarQuadroDiretoRef.current = sched;
    sched();
    const off = useUi.subscribe(sched);
    const offPanes = usePanes.subscribe(sched);
    const offPreventivo = usePreventivoUi.subscribe(sched);
    const offOverlay = overlayStore.subscribe(sched);
    const offArmaduras = useArmadurasVisiveis.subscribe(sched);
    return () => { off(); offPanes(); offPreventivo(); offOverlay(); offArmaduras(); agendarQuadroDiretoRef.current = () => {}; cancelAnimationFrame(frame.current); };
  }, [render, visible]);
  // Desmontou a vista: tira a camada de sobreposições de plugins do ModelScene e libera a cena 3D e a planta (geometrias,
  // malhas, materiais, caches e vínculos em WeakMaps). Sem isso, ir e voltar da prancha acumulava cenas e buffers WebGL.
  useEffect(() => {
    const m = model.current;
    const pl = plan.current;
    return () => {
      if (texturaRafRef.current !== null) { cancelAnimationFrame(texturaRafRef.current); texturaRafRef.current = null; }
      limparLigacoes3dDaCena(m.scene);
      limparDestaqueFiacao3dDaCena(m.scene);
      limparPrevia3dDaCena(m.scene);
      m.clearPluginOverlays(); m.clearArmaduras(); m.dispose(); overlayKey.current = ''; armaduraKey.current = '';
      m.scene.onBeforeRender = () => undefined;
      planFrame.current?.reset();
      ownSectionFrame.current?.reset();
      pl.dispose();
      const win = window as unknown as { __hestia3d?: unknown; __hestia3dModel?: unknown; __hestia3dMontagem?: unknown };
      if (win.__hestia3dModel === m) {
        delete win.__hestia3dModel;
        delete win.__hestia3d;
      }
      if (win.__hestia3dMontagem === montagem.current) delete win.__hestia3dMontagem;
    };
  }, []);
  // Troca ou recarga de projeto: libera o cache 3D e os quadros 2D mesmo quando o usuário só está na planta.
  useEffect(() => {
    let geracaoVista = editor.geracaoDoProjeto;
    return editor.assinarIdentidade(() => {
      if (editor.geracaoDoProjeto === geracaoVista) return;
      geracaoVista = editor.geracaoDoProjeto;
      montagem.current?.cancelar();
      montagem.current = null;
      limparLigacoes3dDaCena(model.current.scene);
      limparDestaqueFiacao3dDaCena(model.current.scene);
      limparPrevia3dDaCena(model.current.scene);
      model.current.clearPluginOverlays();
      model.current.clearArmaduras();
      model.current.dispose();
      modelKey.current = '';
      overlayKey.current = '';
      armaduraKey.current = '';
      planFrame.current?.reset();
      ownSectionFrame.current?.reset();
      plan.current.dispose();
    });
  }, []);

  // Entrou na prévia do Colar alinhado: o realce do cursor não fica preso ao elemento de antes.
  useEffect(() => {
    if (previewState && paneState().hover) useUi.setState({ hover: null });
  }, [previewState, paneState]);

  // ---- ponteiro ----
  const pointers = useRef(new Map<number, Pt>());
  /** `pick`: o ponteiro foi o botão esquerdo sem Espaço, então um clique sem arrasto na vista 3D escolhe um elemento (Shift pode ser pan). */
  /** `shiftPending`: Shift com ferramenta de desenho na planta; sem arrasto é clique com shift (trava ortogonal), com arrasto vira pan. */
  const drag = useRef<{ mode: 'tool' | 'pan' | 'orbit' | 'marquee' | 'componente' | 'gizmo' | 'chamada' | 'alca' | 'none'; start: Pt; last: Pt; moved: boolean; pick: boolean; shiftPending?: boolean }>({ mode: 'none', start: { x: 0, y: 0 }, last: { x: 0, y: 0 }, moved: false, pick: false });
  /** Chamada numerada do preventivo em arrasto: componente, sessão única de desfazer e ponto de partida. */
  const chamadaDrag = useRef<{ id: Id; sessao: object; start: Pt } | null>(null);
  // ---- gesto coalescido (WP-A1): os deltas do ponteiro viram UM orbit/pan e UM `previewTick` por quadro ----
  /** Órbita: acumula os deslocamentos e aplica a soma no quadro (nunca um `orbit()` por evento). */
  const orbitaRaf = useRef<CoalescedorDeDeltas | null>(null);
  /** Pan da 3D: idem, com o `pan()` da órbita. */
  const pan3dRaf = useRef<CoalescedorDeDeltas | null>(null);
  /** Pedido de redesenho adiado: arrasto de componente/gizmo e pinça já aplicam a geometria por evento. */
  const pedidoDoGesto = useRef<PedidoDeQuadro | null>(null);
  /** Último ponteiro da prévia de ferramenta na planta, entregue no máximo uma vez por quadro. */
  const previaPonteiro = useRef<CoalescedorDeValor<{ s: Pt; mods: Mods; tool: string }> | null>(null);
  const aplicarPreviaPonteiro = useRef<(s: Pt, mods: Mods, tool: string) => void>(() => {});
  const redesenharGesto = (): void => { agendarQuadroDiretoRef.current(); };
  const coalescedorDaOrbita = (): CoalescedorDeDeltas =>
    (orbitaRaf.current ??= criarCoalescedorDeDeltas((dx, dy) => model.current.orbit.orbit(dx, dy), AGENDADOR_RAF, redesenharGesto));
  const coalescedorDoPan3d = (): CoalescedorDeDeltas =>
    (pan3dRaf.current ??= criarCoalescedorDeDeltas((dx, dy) => model.current.orbit.pan(dx, dy), AGENDADOR_RAF, redesenharGesto));
  const pan2dRaf = useRef<CoalescedorDeDeltas | null>(null);
  const coalescedorDoPan2d = (): CoalescedorDeDeltas =>
    (pan2dRaf.current ??= criarCoalescedorDeDeltas((dx, dy) => { editor.panDireto(dx, dy); }, AGENDADOR_RAF, redesenharGesto));
  const pedirQuadroDoGesto = (): void => { (pedidoDoGesto.current ??= criarPedidoDeQuadro(AGENDADOR_RAF, redesenharGesto)).pedir(); };
  /** Fim (ou cancelamento) do gesto: aplica o que faltava e cancela pedidos que ainda não rodaram. */
  const soltarGestoCoalescido = (): void => {
    orbitaRaf.current?.soltar();
    pan3dRaf.current?.soltar();
    pan2dRaf.current?.soltar();
    pedidoDoGesto.current?.soltar();
  };
  /** Arrasto de componente armado no `down` da vista 3D (F3-arrasto3d). */
  const arrastoComp = useRef<ArrastoComponente3D | null>(null);
  /** Alça "+" da peça selecionada pressionada no 3D: só vira traçado depois do limiar de arrasto. */
  const alcaArrasto = useRef<{ componentId: Id; ligacaoId: string; iniciada: boolean; vertical?: boolean } | null>(null);
  /** Arrasto de alça do gizmo 3D do componente selecionado. */
  const gizmoDrag = useRef<ArrastoGizmo3D | null>(null);
  /** Retângulo da caixa de seleção do corte (DOM, atualizado sem re-render enquanto o botão está preso). */
  const caixaRef = useRef<HTMLDivElement>(null);
  const mostrarCaixa = (a: Pt, b: Pt): void => {
    const el = caixaRef.current;
    if (!el) return;
    el.style.display = 'block';
    el.style.left = `${Math.min(a.x, b.x)}px`;
    el.style.top = `${Math.min(a.y, b.y)}px`;
    el.style.width = `${Math.abs(b.x - a.x)}px`;
    el.style.height = `${Math.abs(b.y - a.y)}px`;
    // Janela (esquerda→direita) sólida; cruzamento (direita→esquerda) tracejada, como na planta.
    // Igual à caixa da planta (`previewOverlay`, polígono do Selecionar): preenchimento de 14% na cor de destaque, borda de
    // 1,5 px, tracejada no cruzamento (direita para a esquerda). O --accent-soft é opaco e escondia o modelo.
    el.style.borderStyle = b.x >= a.x ? 'solid' : 'dashed';
  };
  const ocultarCaixa = (): void => { if (caixaRef.current) caixaRef.current.style.display = 'none'; };
  /** Aplica a caixa do corte: converte as pontas para (t,z) e troca (ou soma, com Shift/Ctrl) a seleção. */
  const aplicarCaixaDoCorte = (a: Pt, b: Pt, somar: boolean): void => {
    const v = editor.viewport();
    const st = paneState();
    const result = st.sectionId ? editor.sectionOf(st.sectionId) : null;
    if (!v || !result) return;
    const wa = screenToWorld(v, a);
    const wb = screenToWorld(v, b);
    const view = st.sectionId ? editor.project.views.find((x) => x.id === st.sectionId) : undefined;
    const vis = visibilidadeDaVista(editor.project, st);
    const hidden = vis.hidden;
    const ids = [
      ...idsNaCaixaDoCorte(result, wa, wb, hidden, editor.project),
      // Guarda-corpo é desenhado pelo kernel, fora do resultado do corte: entra pela mesma caixa.
      ...guardaCorposNaCaixaDoCorteDoProjeto(editor.project, result, wa, wb, hidden),
      // Massa também é do kernel (consulta 143), fora do resultado do corte: mesma caixa.
      ...massasNaCaixaDoCorteDoProjeto(editor.project, result, wa, wb, hidden),
      // Terreno: as linhas do kernel (solo cortado, perfil existente e silhueta), com a mesma regra de janela e cruzamento.
      ...terrenosNaCaixaDoCorteDoProjeto(editor.project, result, wa, wb, hidden, v.zoom),
      // Cotas e demais anotações do corte entram com a mesma regra janela×cruzamento.
      ...anotacoesNaCaixaDoCorte(sectionAnnotationsOf(view), wa, wb, editor.viewScale()),
    ].filter((id) => !vis.bloqueados.has(id));
    useUi.setState({ selection: selecaoComCaixa(st.selection, ids, somar), selectedLevel: null });
  };
  /** Caixa da seleção na 3D (arrasto com Selecionar): pontas da tela viram NDC, como `elementAt3d`; janela ou cruzamento pelo sentido. */
  const aplicarCaixaDa3d = (a: Pt, b: Pt, somar: boolean): void => {
    const r = host.current!.getBoundingClientRect();
    const ndc = (p: Pt): Pt => ({ x: (p.x / r.width) * 2 - 1, y: 1 - (p.y / r.height) * 2 });
    const na = ndc(a);
    const nb = ndc(b);
    const bloqueados = visibilityOf(editor.project, paneState()).bloqueados;
    const ids = idsNaCaixaDaTela(model.current.scene, model.current.orbit.camera, { x0: na.x, y0: na.y, x1: nb.x, y1: nb.y }, modoDaCaixa(a, b)).filter((id) => !bloqueados.has(id));
    useUi.setState((st) => ({ selection: selecaoComCaixa(st.selection, ids, somar), selectedLevel: null }));
  };
  const gesture = useRef<{ dist: number; mid: Pt } | null>(null);
  const spaceDown = useRef(false);
  /** Botão direito pressionado: solto sem arrasto (mais de 4 px) abre o menu de contexto. */
  const rightPress = useRef<{ start: Pt; moved: boolean } | null>(null);
  /** Alça de abertura sendo arrastada no corte e a cota provisória do arraste. */
  const sectionHandleDrag = useRef<{ handle: SectionHandle } | null>(null);
  const sectionHandlePreview = useRef<number | null>(null);
  /** Alça de cota do corte em arraste e o ponto atual (prévia ao vivo; só grava ao soltar). */
  const sectionDimDrag = useRef<{ grip: SectionDimensionGrip; at: Pt; start: Pt } | null>(null);
  /** Linha de nível do corte em arraste vertical (cota de partida, y de partida no desenho e cota da prévia; só grava ao soltar). */
  const levelChipRef = useRef<HTMLSpanElement>(null);
  const snap3dTipRef = useRef<HTMLSpanElement>(null);
  /** Grade e indicador do plano de trabalho 3D (0.2.9), refeitos a cada movimento do ponteiro 3D. */
  const planoSegs = useRef<SegmentoPrevia3D[]>([]);
  const sectionLevelDrag = useRef<{ levelId: Id; startZ: number; startY: number; z: number; start: Pt } | null>(null);
  /** Ponta da linha de nível em arraste (extensão da prévia; só grava ao soltar). */
  /** Bolinha da cabeça do nível em arraste (ponto de partida no desenho, cabeça de partida e cabeça da prévia; só grava ao soltar). */
  const sectionLevelHeadDrag = useRef<{ levelId: Id; from: Pt; startHead: SectionLevelHead | undefined; head: SectionLevelHead | undefined; start: Pt } | null>(null);
  const sectionLevelGripDrag = useRef<{ levelId: Id; grip: 'min' | 'max'; extent: SectionLevelExtent | null; start: Pt } | null>(null);
  /** Alça de altura (topo/base, telhado ou desnível) em arraste no corte; só grava ao soltar. */
  const sectionHeightDrag = useRef<{ grip: SectionHeightGrip; z: number; start: Pt } | null>(null);
  /** Último clique sem arrasto da Selecionar, para o duplo clique em cota. */
  const ultimoCliqueSel = useRef<CliqueAnterior | null>(null);
  /** Último clique sem arrasto no 3D, para o duplo clique abrir/fechar o quadro. */
  const ultimoClique3d = useRef<CliqueAnterior | null>(null);
  /** Down adiado até a vista existir (D1): `load`/`newProject` limpam o mapa de viewports até o quadro seguinte. */
  const downAdiado = useRef<DownAdiado | null>(null);

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.code === 'Space') {
        spaceDown.current = true;
        if (useInsercaoBloco.getState().ativo) {
          girarInsercaoBloco(-Math.PI / 2);
          e.preventDefault();
          return;
        }
      }
      // Plano de trabalho 3D: PageUp/PageDown escolhem o nível do plano (modo "outro nível"); o refazer da prévia usa o novo plano.
      if ((e.key === 'PageUp' || e.key === 'PageDown') && paneState().view === '3d' && (useInsercaoBloco.getState().ativo || editor.activeTool.pick3d) && editor.activeTool.id !== 'select') {
        const base = configPlano3d();
        const atual = base.modo === 'outroNivel' && base.nivelId ? base.nivelId : useUi.getState().levelId;
        definirNivelDoPlano3d(nivelVizinho(editor.project, atual, e.key === 'PageUp' ? 1 : -1));
        refazerPreviaInsercao();
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape' && useInsercaoBloco.getState().ativo) {
        cancelarInsercaoBloco();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // Esc durante o arrasto da alça "+" cancela o traçado que ela tiver iniciado.
      if (e.key === 'Escape' && drag.current.mode === 'alca') {
        if (alcaArrasto.current?.iniciada) editor.activeTool.cancel?.();
        cancelarPuxada();
        alcaArrasto.current = null;
        const p = drag.current.last;
        drag.current = { mode: 'none', start: p, last: p, moved: false, pick: false };
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // Esc durante o arrasto de alça do gizmo desfaz a sessão.
      if (e.key === 'Escape' && gizmoDrag.current) {
        if (gizmoDrag.current.aplicou) editor.store.undo();
        gizmoDrag.current = null;
        const p = drag.current.last;
        drag.current = { mode: 'none', start: p, last: p, moved: false, pick: false };
        useUi.setState((st) => ({ previewTick: st.previewTick + 1, status: '' }));
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // Esc durante o arrasto de componente desfaz a sessão antes de qualquer atalho da planta/3D.
      const encerrar = (): void => {
        arrastoComp.current = null;
        const p = drag.current.last;
        drag.current = { mode: 'none', start: p, last: p, moved: false, pick: false };
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      };
      if (cancelarArrastoComEsc(e, arrastoComp.current, encerrar)) return;
      if (e.key === 'Escape' && (sectionDimDrag.current || sectionLevelDrag.current || sectionLevelGripDrag.current || sectionLevelHeadDrag.current || sectionHeightDrag.current)) { sectionDimDrag.current = null; sectionLevelDrag.current = null; sectionLevelGripDrag.current = null; sectionLevelHeadDrag.current = null; sectionHeightDrag.current = null; useUi.setState((st) => ({ previewTick: st.previewTick + 1 })); }
    };
    const up = (e: KeyboardEvent): void => {
      if (e.code === 'Space') spaceDown.current = false;
    };
    // Alt-tab com Espaço pressionado perde o keyup: sem o reset, todo clique esquerdo viraria pan para sempre (D3).
    const soltar = (): void => { spaceDown.current = false; };
    const visibilidade = (): void => { if (document.hidden) spaceDown.current = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', soltar);
    document.addEventListener('visibilitychange', visibilidade);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', soltar);
      document.removeEventListener('visibilitychange', visibilidade);
    };
  }, []);

  // Desmontou com um `down` adiado (D1): cancela o quadro pendente para não entregar ponteiro a um canvas que sumiu.
  useEffect(() => () => {
    const a = downAdiado.current;
    if (a) cancelAnimationFrame(a.frame);
    downAdiado.current = null;
  }, []);

  // Atalhos de visibilidade no 3D/corte também passam por aqui, em captura: o App ignora teclas quando o foco está
  // num <select> ou quando a caixa de texto está aberta, e isso deixava HH/HR/EH sem efeito justamente depois de usar
  // a barra de controle da vista. Só as primeiras teclas das sequências são interceptadas; o restante segue normal.
  useEffect(() => {
    const atalhoDeVisibilidade = (e: KeyboardEvent): void => {
      if (!isActiveRef.current) return;
      const st = paneState();
      const insercaoAtiva = useInsercaoBloco.getState().ativo;
      if (st.view !== '3d' && st.view !== 'section' && !(insercaoAtiva && (e.key === 'r' || e.key === 'R' || e.code === 'Space'))) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const alvo = e.target as HTMLElement | null;
      // Colocação ao vivo: Espaço gira 90° como o R, antes do atalho de pan (o fantasma acompanha na hora).
      if (insercaoAtiva && (e.code === 'Space' || e.key === ' ')) {
        if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT')) return;
        girarInsercaoBloco(-Math.PI / 2);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // R continua girando a peça em qualquer vista (planta, 3D e corte), mesmo encaixada na parede.
      if (insercaoAtiva && (e.key === 'r' || e.key === 'R')) {
        if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT')) return;
        girarInsercaoBloco(e.shiftKey ? Math.PI / 2 : -Math.PI / 2);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if ((st.view === '3d' || st.view === 'plan') && (e.key === 'r' || e.key === 'R')) {
        if (useFamilia.getState().aberta) return;
        if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT')) return;
        const delta = e.shiftKey ? Math.PI / 2 : -Math.PI / 2;
        if (useInsercaoBloco.getState().ativo) {
          girarInsercaoBloco(delta);
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if (arrastoComp.current) {
          girarArrasto3d(arrastoComp.current, delta);
          useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if (!st.pastePreview && st.selection.length > 0 && girarComponentesSelecionados(editor.project, st.selection, delta)) {
          useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
      }
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA')) return;
      if (!/^[herv0-9]$/i.test(e.key)) return;
      if (editor.key(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', atalhoDeVisibilidade, true);
    return () => window.removeEventListener('keydown', atalhoDeVisibilidade, true);
  }, [isActiveRef, paneState]);

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = host.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** Ponto do plano (m) da superfície 3D sob o cursor; null se o raio não atinge o modelo. */
  const pick3dAt = (s: Pt): Pt | null => {
    const r = host.current!.getBoundingClientRect();
    return pickModelPoint(model.current.scene, model.current.orbit.camera, { x: (s.x / r.width) * 2 - 1, y: 1 - (s.y / r.height) * 2 }, pickGpu.current ?? undefined);
  };
  const ancoraDoZoom = useRef(new AncoraDoZoom());
  /** Ao apertar para orbitar: gira em torno da seleção ou do ponto sob o cursor, sem mexer na imagem. */
  const fixarPivoDaOrbita = (s: Pt): void => {
    const m = model.current;
    m.orbit.iniciarOrbita(pivoDaOrbita(m, paneState().selection, ndcDoPonto(s, host.current!.getBoundingClientRect()), pickGpu.current));
  };
  /** Elemento (parede, abertura, piso, laje, telhado, escada) sob o cursor na vista 3D; null no vazio (decisão 0016). */
  const elementBrutoAt3d = (s: Pt) => {
    const r = host.current!.getBoundingClientRect();
    // O tamanho da tela entra na tolerância em pixels das peças MEP finas (picking3d); sem ele, valeria a tela padrão.
    return pickElement(model.current.scene, model.current.orbit.camera, { x: (s.x / r.width) * 2 - 1, y: 1 - (s.y / r.height) * 2 }, pickGpu.current ?? undefined, { viewportWidth: r.width, viewportHeight: r.height });
  };
  /** A esquadria virtual da parede cortina (ADR 0056 §7.6) conta como a própria parede para quem só entende elementos do projeto (hover, menu, ferramentas). */
  const comoElementoDoProjeto = <T extends { id: string } | null>(el: T): T => (el && lerIdEsquadriaCortina(el.id) ? { ...el, id: idDoProjetoDoPick(el.id) } : el);
  const elementAt3d = (s: Pt) => comoElementoDoProjeto(elementBrutoAt3d(s));
  /** Elemento sob o cursor que pode ser alvo na vista (o bloqueado por disciplina continua desenhado, mas não é alvo). */
  const elementoSelecionavel3d = (s: Pt) => {
    const el = elementAt3d(s);
    return el && !editor.bloqueadoNaVista(el.id) ? el : null;
  };
  /** Ponto (x, y) da parede sob o cursor na vista 3D, para encaixe preciso ao arrastar sobre paredes. */
  const paredeSobCursor3d = (s: Pt): { x: number; y: number } | undefined => {
    const hit = elementoSelecionavel3d(s);
    if (hit?.kind === 'wall') return { x: hit.point.x, y: hit.point.y };
    return undefined;
  };
  /**
   * Inserção ao vivo da Biblioteca no 3D: prévia e clique passam pelo MESMO cálculo (`pontoDeInsercao3d`: plano de trabalho,
   * hospedagem em parede pela parede do raio, nível da peça = nível do plano).
   */
  const moverInsercao3d = (s: Pt, semEncaixe: boolean, mods: Mods): void => {
    const rect = host.current!.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ptr = montarPointer3d(model.current.orbit.camera, model.current.scene, rect, s, mods, (id) => editor.bloqueadoNaVista(id), levelElevation(editor.project, useUi.getState().levelId));
    moverInsercaoComPonteiro(ptr, semEncaixe, s);
  };
  /** Núcleo da inserção 3D a partir de um ponteiro já montado (do mouse ou sintético, quando uma cota é digitada). */
  const moverInsercaoComPonteiro = (ptr: PointerInfo, semEncaixe: boolean, pontoPx?: Pt): void => {
    const cam = model.current.orbit.camera;
    const ativa = useInsercaoBloco.getState().ativo;
    const pv = previaDoPlano3d(editor.project, useUi.getState().levelId, ptr, configPlano3d(), useI18n.getState().lang);
    planoSegs.current = pv?.segs ?? [];
    publicarCotas3d(pv, pontoPx);
    const r = pontoDeInsercao3d(editor.project, useUi.getState().levelId, ptr, configPlano3d(), Boolean(ativa && (ativa.familia.hospedagem === 'parede' || ativa.posePrevia)));
    moverInsercaoBloco(r.ponto, {
      semEncaixe,
      ...(r.pontoNaParede ? { pontoNaParede: r.pontoNaParede } : {}),
      cameraPos: { x: cam.position.x, y: cam.position.y },
      nivelId: r.nivelId,
      zRel: r.zRel,
      ...(r.alturaCliqueMm !== undefined ? { alturaCliqueMm: r.alturaCliqueMm } : {}),
    });
  };
  /** Cota temporária editada ("clicar e digitar"): leva o elemento à distância pedida, pelo mesmo caminho do clique. */
  const aoDigitarCota3d = (cota: CotaTemp3D, valorM: number, plano: PlanoTrabalho3D): void => {
    const ptr = ponteiroDaCotaEditada(cota, valorM, plano);
    if (useInsercaoBloco.getState().ativo) {
      moverInsercaoComPonteiro(ptr, true);
      confirmarInsercaoBloco();
    } else if (editor.activeTool.pick3d) {
      editor.pointer('move', ptr);
      editor.pointer('click', ptr);
    }
  };
  /**
   * Realce ao passar o cursor sobre o 3D. Um raio por quadro (não por evento de ponteiro): o último ponto ganha.
   */
  const hover3d = useRef<{ at: Pt | null; mods: Mods; frame: number; gizmo: AlcaGizmoComponente | null; alca: { componentId: Id; ligacaoId: string; vertical?: boolean } | null }>({ at: null, mods: { shift: false, ctrl: false, alt: false }, frame: 0, gizmo: null, alca: null });
  const DICA_GIZMO: Record<AlcaGizmoComponente, string> = {
    mover_xy: 'Mover livre no piso/parede · R gira · Alt livre',
    mover_x: 'Deslizar lateralmente (Shift precisão 1 mm)',
    mover_y: 'Deslizar frente/trás (Shift precisão 1 mm)',
    girar: 'Arraste no anel para girar (15° · Alt livre · clique gira 90°)',
    dim_L: 'Largura (L): arraste para ajustar ou clique para digitar mm',
    dim_P: 'Profundidade (P): arraste para ajustar ou clique para digitar mm',
    dim_A: 'Altura (A): arraste para ajustar ou clique para digitar mm',
  };
  const pickHover3d = (s: Pt, mods: Mods): void => {
    hover3d.current.at = s;
    hover3d.current.mods = mods;
    if (hover3d.current.frame) return;
    hover3d.current.frame = requestAnimationFrame(() => {
      hover3d.current.frame = 0;
      const at = hover3d.current.at;
      const stNow = paneState();
      if (!at || stNow.view !== '3d') return;
      if (stNow.facePaint.active) {
        const r = host.current?.getBoundingClientRect();
        if (!r || r.width <= 0 || r.height <= 0) return;
        const ndc = { x: (at.x / r.width) * 2 - 1, y: 1 - (at.y / r.height) * 2 };
        const hit = pickFace(model.current.scene, model.current.orbit.camera, ndc, editor.project);
        const prev = stNow.facePaint.hoverHit;
        const sameHit = prev === hit || (prev !== null && hit !== null && prev.elementId === hit.elementId && prev.face === hit.face && prev.layerIndex === hit.layerIndex);
        if (!sameHit || stNow.hover !== null) {
          useUi.setState((u) => ({
            hover: null,
            facePaint: sameHit ? u.facePaint : { ...u.facePaint, hoverHit: hit },
          }));
        }
        return;
      }
      if (useNegativaApoio.getState().ativo) {
        const id = elementoSelecionavel3d(at)?.id ?? null;
        const alvo = id && vigaElegivelNegativa(editor.project, id) ? id : null;
        if (stNow.hover !== alvo) useUi.setState({ hover: alvo });
        return;
      }
      // Selecionar: a alça "+" da peça selecionada cresce e ganha destaque sob o cursor (alvo generoso do clique).
      if (editor.activeTool.id === 'select' && stNow.selection.length === 1) {
        const r = host.current?.getBoundingClientRect();
        const vis = r ? visibilityOf(editor.project, stNow) : null;
        const alcaVertical = r && vis ? alcaVerticalTubo3dSob(editor.project, model.current.orbit.camera, r, at, { selection: stNow.selection, hidden: vis.hidden, bloqueados: vis.bloqueados }) : null;
        const alca = alcaVertical ?? (r && vis ? alcaLigacao3dSob(editor.project, model.current.orbit.camera, r, at, { selection: stNow.selection, hidden: vis.hidden, bloqueados: vis.bloqueados }) : null);
        const anterior = hover3d.current.alca;
        const vertical = alcaVertical !== null;
        const mudou = (anterior === null) !== (alca === null) || (anterior !== null && alca !== null && (anterior.componentId !== alca.componentId || anterior.ligacaoId !== alca.ligacaoId || anterior.vertical !== vertical));
        if (mudou) {
          hover3d.current.alca = alca ? { componentId: alca.componentId, ligacaoId: alca.ligacaoId, ...(vertical ? { vertical: true } : {}) } : null;
          setAlcaHover(alca !== null);
          useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
        }
        if (alca) {
          if (hover3d.current.gizmo) {
            gizmoComp.current?.definirHover(null);
            hover3d.current.gizmo = null;
          }
          if (stNow.hover !== null) useUi.setState({ hover: null });
          return;
        }
      } else if (hover3d.current.alca) {
        hover3d.current.alca = null;
        setAlcaHover(false);
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      }
      if (editor.activeTool.hover3d && editor.activeTool.preview3d) {
        editor.pointer('move', infoDe(at, hover3d.current.mods));
        return;
      }
      const r = host.current?.getBoundingClientRect();
      const hitGizmo = r ? (gizmoComp.current?.pick(model.current.orbit.camera, ndcDoPonto(at, r)) ?? null) : null;
      const alca = hitGizmo?.alca ?? null;
      const mudouGizmo = gizmoComp.current?.definirHover(alca) ?? false;
      if (hover3d.current.gizmo !== alca) {
        hover3d.current.gizmo = alca;
        if (alca) useUi.setState((st) => ({ status: DICA_GIZMO[alca], previewTick: st.previewTick + 1 }));
        else useUi.setState((st) => ({ status: useModoGizmo.getState().id !== null ? { key: chaveDicaGizmo(useModoGizmo.getState().modo) } : '', previewTick: st.previewTick + 1 }));
      } else if (mudouGizmo) {
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      }
      if (alca) {
        if (useUi.getState().hover !== null) useUi.setState({ hover: null });
        return;
      }
      const id = elementoSelecionavel3d(at)?.id ?? null;
      if (stNow.hover !== id) useUi.setState({ hover: id });
    });
  };
  const modsDe = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): Mods => ({
    shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey,
  });
  /** `info` a partir de ponto e modificadores já capturados (o `down` adiado sai depois do evento original). */
  // Ferramenta que declara `hover3d` (Porta na cortina ou traçado 3D M22) recebe, na 3D, o ponto/raio sob o cursor.
  const infoDe = (s: Pt, m: Mods) => {
    if (paneState().view === '3d' && editor.activeTool.hover3d) {
      const r = host.current?.getBoundingClientRect();
      if (editor.activeTool.preview3d && r && r.width > 0 && r.height > 0) {
        const elev = levelElevation(editor.project, paneState().levelId);
        const ptr3d = montarPointer3d(model.current.orbit.camera, model.current.scene, r, s, m, (id) => editor.bloqueadoNaVista(id), elev);
        // Só com ?debug=1: o e2e confere o ponteiro 3D (raio e superfícies) que a ferramenta recebeu.
        if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')) Object.assign(window, { __hestiaPtr3d: ptr3d });
        const pv = temFantasma3d(editor.activeTool) ? null : previaDoPlano3d(editor.project, paneState().levelId, ptr3d, configPlano3d(), useI18n.getState().lang);
        planoSegs.current = pv?.segs ?? [];
        publicarCotas3d(pv, s);
        return ptr3d;
      }
      const el = elementoSelecionavel3d(s);
      return { raw: el ? { x: el.point.x, y: el.point.y } : { x: 0, y: 0 }, ...m, hit3d: el?.id ?? null, hitZ: el?.point.z };
    }
    return { raw: screenToWorld(editor.viewport() as Viewport, s), ...m };
  };
  const info = (e: RPointerEvent, s: Pt) => infoDe(s, modsDe(e));
  /** Agenda a prévia da ferramenta para o próximo quadro (o último ponteiro ganha); cliques/rolagem aplicam o pendente antes. */
  const agendarPreviaPonteiro = (s: Pt, mods: Mods): void => {
    const tool = editor.activeTool.id;
    (previaPonteiro.current ??= criarCoalescedorDeValor<{ s: Pt; mods: Mods; tool: string }>(AGENDADOR_RAF, (v) => aplicarPreviaPonteiro.current(v.s, v.mods, v.tool))).agendar({ s, mods, tool });
  };
  const soltarPreviaPonteiro = (): void => { previaPonteiro.current?.soltar(); };
  const cancelarPreviaPonteiro = (): void => { previaPonteiro.current?.cancelar(); };
  useEffect(() => () => { previaPonteiro.current?.cancelar(); }, []);

  const cancelarDownAdiado = (): void => {
    const a = downAdiado.current;
    if (!a) return;
    cancelAnimationFrame(a.frame);
    downAdiado.current = null;
  };

  /**
   * Entrega o `down` adiado assim que a vista existe (D1). A sequência sai na ordem da ferramenta — down → (drag) →
   * up → click — e só uma vez: quem decide é a máquina pura em `cliqueAdiado.ts`.
   */
  const tentarEntregarDownAdiado = (): void => {
    const a = downAdiado.current;
    if (!a) return;
    const r = decidirCliqueAdiado(a.estado, { tipo: 'quadro', vistaPronta: editor.viewport() !== null });
    a.estado = r.estado;
    if (r.acao === 'abandonar') {
      downAdiado.current = null;
      drag.current = { mode: 'none', start: a.ponto, last: a.ponto, moved: false, pick: false };
      return;
    }
    if (r.acao === 'nenhuma') { a.frame = requestAnimationFrame(tentarEntregarDownAdiado); return; }
    downAdiado.current = null;
    editor.pointer('down', infoDe(a.ponto, a.mods));
    if (r.acao !== 'entregar-solto' || !a.soltura) return;
    // O `up` chegou durante a espera: fecha o gesto agora, sem segundo `down` e sem click quando houve arrasto.
    const fim = infoDe(a.soltura.ponto, a.soltura.mods);
    if (drag.current.moved) editor.pointer('drag', fim);
    for (const ev of eventosDeSolta(drag.current.moved)) editor.pointer(ev, fim);
    drag.current = { mode: 'none', start: a.soltura.ponto, last: a.soltura.ponto, moved: false, pick: false };
  };

  /** Arma o `down` adiado: guarda o ponto/modificadores e tenta de novo a cada quadro (ver `MAX_TENTATIVAS_VISTA`). */
  const adiarDown = (e: RPointerEvent, s: Pt): void => {
    cancelarDownAdiado();
    downAdiado.current = { estado: cliqueAdiadoInicial(), ponto: s, mods: modsDe(e), frame: requestAnimationFrame(tentarEntregarDownAdiado), soltura: null };
  };

  const onDown = (e: RPointerEvent): void => {
    if (ponteiroEmControle(e.target)) return;
    // Painel inativo: o clique só o ativa; a ferramenta não roda neste mesmo clique.
    if (!isActiveRef.current) { if (pane.paneId !== undefined) onActivate?.(pane.paneId); return; }
    soltarPreviaPonteiro();
    host.current?.setPointerCapture(e.pointerId);
    const s = local(e);
    pointers.current.set(e.pointerId, s);
    // Um novo `down` encerra qualquer adiamento anterior (ex.: segundo dedo): o gesto pendente não entrega mais nada.
    cancelarDownAdiado();
    const view = paneState().view;
    // Prévia do Colar alinhado: os cliques de edição são ignorados; orbitar, pan e zoom continuam.
    const emPrevia = paneState().pastePreview !== null;
    // Com a cota ou o input do gizmo aberto, um clique fora do input aplica e fecha (o input não propaga o pointerdown).
    if (cotaRef.current?.fecharSeAberto()) return;
    if (gizmoInputRef.current?.fecharSeAberto()) return;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Pt, Pt];
      gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      drag.current.mode = 'none';
      return;
    }
    const isMiddleBtn = e.button === 1;
    const isOrbitReq = (isMiddleBtn && e.shiftKey) || (e.button === 0 && e.altKey);
    // Na planta, Shift com a Selecionar é da seleção (soma e janela), inclusive no Selecionar do esboço do perímetro. Com
    // ferramenta de desenho, Shift sem arrasto trava ortogonal (vai à ferramenta com shift); só vira pan se o ponteiro se
    // mover (onMove). Na vista de corte, Shift arrasta a vista.
    const { shiftDesenho: shiftDraw, shiftPan } = gestosComShift({
      view, botao: e.button, shift: e.shiftKey, espaco: spaceDown.current,
      ferramenta: editor.activeTool.id, selecionandoNoEsboco: editor.perimetro.selecionandoLinhas(),
    });
    const isPanReq = (isMiddleBtn && !e.shiftKey) || (e.button === 0 && (spaceDown.current || shiftPan));
    if (e.button === 2) {
      if (useInsercaoBloco.getState().ativo) { cancelarInsercaoBloco(); return; }
      if (emPrevia) return;
      rightPress.current = { start: s, moved: false };
      return;
    }
    const insercaoAtiva = useInsercaoBloco.getState().ativo;
    if (insercaoAtiva && insercaoAtiva.origem === 'clique' && e.button === 0 && !spaceDown.current && !e.altKey && (view === '3d' || view === 'plan')) {
      if (view === '3d') {
        moverInsercao3d(s, e.altKey, modsDe(e));
      } else {
        const v = editor.viewport();
        if (v) moverInsercaoBloco(screenToWorld(v, s), { semEncaixe: e.altKey });
      }
      // Colocar uma peça não desativa a ferramenta: continua ativa para a próxima até o Esc (decisão do dono).
      confirmarInsercaoBloco();
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      return;
    }
    if (view === '3d') {
      // Clique na etiqueta/linha de cota: abre o editor ali mesmo, sem começar a órbita.
      if (!emPrevia && !paneState().facePaint.active && e.button === 0 && !spaceDown.current && !e.altKey) {
        const r = host.current!.getBoundingClientRect();
        const ndc = ndcDoPonto(s, r);
        const dim = pickDimension(model.current.scene, model.current.orbit.camera, ndc);
        if (dim) {
          cotaRef.current?.abrir(dim, { width: r.width, height: r.height });
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          return;
        }
        // Alça "+" MEP da peça selecionada: o down nela arma o gesto; só o arrasto além do limiar inicia o traçado
        // (Tubo/Eletroduto). Um clique sem arrasto segue como clique na peça e nunca troca a ferramenta.
        if (editor.activeTool.id === 'select' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
          const stAlca = useUi.getState();
          if (stAlca.selection.length === 1) {
            const vis = visibilityOf(editor.project, paneState());
            // Seta Z na ponta livre de tubo/eletroduto selecionado: arrasta/estende na vertical.
            const alcaVert = alcaVerticalTubo3dSob(editor.project, model.current.orbit.camera, r, s, { selection: stAlca.selection, hidden: vis.hidden, bloqueados: vis.bloqueados });
            if (alcaVert) {
              alcaArrasto.current = { componentId: alcaVert.componentId, ligacaoId: alcaVert.ligacaoId, iniciada: false, vertical: true };
              drag.current = { mode: 'alca', start: s, last: s, moved: false, pick: true };
              useUi.setState({ hover: null, ligacaoSelecionada: null });
              return;
            }
            const alca = alcaLigacao3dSob(editor.project, model.current.orbit.camera, r, s, { selection: stAlca.selection, hidden: vis.hidden, bloqueados: vis.bloqueados });
            if (alca && ligacaoPuxavel(editor.project, stAlca.selection, alca.componentId, alca.ligacaoId)) {
              alcaArrasto.current = { componentId: alca.componentId, ligacaoId: alca.ligacaoId, iniciada: false };
              drag.current = { mode: 'alca', start: s, last: s, moved: false, pick: true };
              useUi.setState({ hover: null, ligacaoSelecionada: null });
              return;
            }
          }
        }
        // Alças do gizmo 3D do componente selecionado (mover, rotação ou dimensões L/A/P) têm prioridade sobre o arrasto no piso.
        const hitGizmo = ferramentaDeTracadoMep(editor.activeTool.id) ? null : (gizmoComp.current?.pick(model.current.orbit.camera, ndc) ?? null);
        if (hitGizmo) {
          const stNow = useUi.getState();
          const alvo = stNow.selection.length === 1 ? alvoComponente3D(editor.project, stNow.selection[0]!) : null;
          if (alvo) {
            if (hitGizmo.alca === 'mover_xy') {
              const armado = armarArrastoNoPonto(editor.project, alvo.id, model.current.orbit.camera, s, r, stNow.selection, hitGizmo.pontoMundo.z);
              if (armado) {
                arrastoComp.current = armado;
                drag.current = { mode: 'componente', start: s, last: s, moved: false, pick: false };
                if (stNow.hover) useUi.setState({ hover: null });
                useUi.setState({ status: DRAG_STATUS_COMPONENTE });
                return;
              }
            } else {
              const alca = hitGizmo.alca;
              const eixo = alca === 'girar' ? { x: 0, y: 0, z: 1 } : eixoDoGizmo(alvo, alca);
              let pontoInicio: { x: number; y: number; z: number } = hitGizmo.pontoMundo;
              if (alca === 'girar') {
                const pt = pontoNoPlanoHorizontal(model.current.orbit.camera, ndc, alvo.z);
                pontoInicio = pt ? { x: pt.x, y: pt.y, z: alvo.z } : { ...hitGizmo.pontoMundo, z: alvo.z };
              } else {
                const pt = pontoNoMelhorPlanoDoEixo(model.current.orbit.camera, ndc, hitGizmo.pontoMundo, eixo);
                if (pt) pontoInicio = pt;
              }
              const paramKey = alca === 'dim_L' ? 'L' : alca === 'dim_A' ? 'A' : alca === 'dim_P' ? 'P' : null;
              const medidaInicialMm =
                paramKey === null
                  ? 0
                  : (hitGizmo.valorAtualMm ?? (paramKey === 'L' ? alvo.Lmm : paramKey === 'A' ? alvo.Amm : alvo.Pmm));
              if (medidaInicialMm !== undefined) {
                gizmoDrag.current = {
                  alvo,
                  alca,
                  eixo,
                  posInicial: { x: alvo.x, y: alvo.y },
                  pontoInicio,
                  rotacaoInicial: alvo.rotation,
                  medidaInicialMm,
                  sessao: {},
                  aplicou: false,
                  hitGizmo,
                };
                drag.current = { mode: 'gizmo', start: s, last: s, moved: false, pick: false };
                if (stNow.hover) useUi.setState({ hover: null });
                return;
              }
            }
          }
        }
      }
      // Pressionar sobre um componente arma o arrasto na altura clicada; antes do limiar, soltar ainda é o clique de sempre.
      // Com Tubo, Eletroduto ou Ligar o clique é do traçado: o corpo da peça não é arrastado nem selecionado por engano.
      if (permiteArrastoDeCorpo3d(editor.activeTool.id) && e.button === 0 && !spaceDown.current && !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && !emPrevia) {
        const hit = elementoSelecionavel3d(s);
        const armado = hit && armarArrastoNoPonto(editor.project, hit.id, model.current.orbit.camera, s, host.current!.getBoundingClientRect(), useUi.getState().selection, hit.point.z);
        if (armado) {
          arrastoComp.current = armado;
          drag.current = { mode: 'componente', start: s, last: s, moved: false, pick: true };
          if (useUi.getState().hover) useUi.setState({ hover: null });
          useUi.setState({ status: DRAG_STATUS_COMPONENTE });
          return;
        }
      }
      // Selecionar + botão esquerdo sem Alt nem Espaço: o arrasto desenha a caixa de seleção (janela ou cruzamento) em vez
      // de orbitar. Alt+esquerdo, Espaço, meio e Shift+meio seguem como antes. Com a prévia do Colar, a órbita fica.
      if (!emPrevia && e.button === 0 && !spaceDown.current && !e.altKey && editor.activeTool.id === 'select') {
        drag.current = { mode: 'marquee', start: s, last: s, moved: false, pick: true };
        if (useUi.getState().hover) useUi.setState({ hover: null });
        return;
      }
      // Selecionar + botão esquerdo sem Alt nem Espaço: o arrasto desenha a caixa de seleção (janela ou cruzamento) em vez
      // de orbitar. Alt+esquerdo, Espaço, meio e Shift+meio seguem como antes. Com a prévia do Colar, a órbita fica.
      if (!emPrevia && e.button === 0 && !spaceDown.current && !e.altKey && editor.activeTool.id === 'select') {
        if (paneState().facePaint.active) {
          drag.current = { mode: 'orbit', start: s, last: s, moved: false, pick: true };
          fixarPivoDaOrbita(s);
          iniciarGesto();
          if (paneState().hover) useUi.setState({ hover: null });
          return;
        }
        drag.current = { mode: 'marquee', start: s, last: s, moved: false, pick: true };
        if (paneState().hover) useUi.setState({ hover: null });
        return;
      }
      const mode = isOrbitReq ? 'orbit' : isPanReq ? 'pan' : (e.button === 0 ? 'orbit' : 'none');
      drag.current = { mode, start: s, last: s, moved: false, pick: e.button === 0 && !spaceDown.current && !e.altKey && !emPrevia };
      if (mode === 'orbit') fixarPivoDaOrbita(s);
      if (mode === 'orbit' || mode === 'pan') iniciarGesto();
      // Ao pressionar, o realce some: enquanto arrasta, o cursor orbita e não destaca.
      if (paneState().hover) useUi.setState({ hover: null });
      return;
    }
    // Corte/elevação: ferramentas de anotação e edição usam o mesmo pointer da planta, em coordenadas (t,z).
    if (view === 'section') {
      const stNow = paneState();
      const vNow = editor.viewport();
      const result = stNow.sectionId ? editor.sectionOf(stNow.sectionId) : null;
      // Cota ainda não selecionada (Revit): pegar pela linha ou pelo texto e arrastar seleciona e move; sem arrasto só seleciona.
      let selecaoDaCota = stNow.selection;
      if (vNow && e.button === 0 && !spaceDown.current && !e.altKey && !isMiddleBtn && !e.shiftKey && !e.ctrlKey && !e.metaKey && editor.activeTool.id === 'select') {
        const sob = sectionPickAt(s);
        if (sob?.kind === 'dimension' && !stNow.selection.includes(sob.id) && sectionDimensionGripAt(editor.project, stNow.sectionId, [sob.id], screenToWorld(vNow, s), 8 / vNow.zoom, 10 / vNow.zoom, editor.viewScale())) {
          selecaoDaCota = [sob.id];
          useUi.setState({ selection: selecaoDaCota, selectedLevel: null });
        }
      }
      if (vNow && e.button === 0 && !spaceDown.current && !e.altKey && !isMiddleBtn && editor.activeTool.id === 'select' && selecaoDaCota.length > 0) {
        // A alça da cota selecionada tem prioridade sobre a abertura, a caixa de seleção e o pick de elementos.
        const w = screenToWorld(vNow, s);
        const grip = sectionDimensionGripAt(editor.project, stNow.sectionId, selecaoDaCota, w, 8 / vNow.zoom, 10 / vNow.zoom, editor.viewScale());
        if (grip) {
          sectionDimDrag.current = { grip, at: w, start: s };
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          if (paneState().hover) useUi.setState({ hover: null });
          useUi.setState((x) => ({ previewTick: x.previewTick + 1 }));
          return;
        }
      }
      if (result && vNow && e.button === 0 && !spaceDown.current && !e.altKey && !isMiddleBtn && editor.activeTool.id === 'select') {
        const handle = sectionHandleAt(result, screenToWorld(vNow, s), 8 / vNow.zoom, stNow.selection);
        if (handle) {
          sectionHandleDrag.current = { handle };
          sectionHandlePreview.current = handle.at.y;
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          return;
        }
      }
      if (result && vNow && e.button === 0 && !spaceDown.current && !e.altKey && !isMiddleBtn && editor.activeTool.id === 'select' && stNow.selection.length > 0) {
        // Alças de altura do elemento selecionado (topo/base, beiral/cumeeira/inclinação, desnível de escada/rampa).
        const grip = pickSectionHeightGrip(sectionHeightGrips(editor.project, result, stNow.selection), screenToWorld(vNow, s), 8 / vNow.zoom);
        if (grip) {
          sectionHeightDrag.current = { grip, z: grip.z, start: s };
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          if (paneState().hover) useUi.setState({ hover: null });
          return;
        }
      }
      if (vNow && result && e.button === 0 && !spaceDown.current && !e.altKey && !isMiddleBtn && editor.activeTool.id === 'select' && stNow.selectedLevel && stNow.selection.length === 0) {
        // Nível selecionado: as alças das pontas e a própria linha arrastam (cota na vertical, extensão na horizontal).
        const nivel = stNow.selectedLevel;
        const cabeca = sectionLevelHeadHandleAt(s, nivel);
        if (cabeca === 'break') {
          // Botão de quebra: liga/desliga o cotovelo da linha na cabeça (um passo de desfazer).
          const sid = stNow.sectionId;
          const atual = editor.project.views.find((x) => x.id === sid)?.levelHeads?.[nivel];
          const cmd = sid ? sectionLevelHeadCommand(editor.project, sid, nivel, levelBreakToggleHead(atual, editor.viewScale())) : null;
          if (cmd) {
            editor.applyCommand(cmd);
            useUi.setState({ status: { key: 'cvv_undo_hint', args: { msg: t('cvv_level_break_toggled') } } });
          }
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          return;
        }
        if (cabeca === 'grip') {
          const from = screenToWorld(vNow, s);
          const atual = editor.project.views.find((x) => x.id === stNow.sectionId)?.levelHeads?.[nivel];
          sectionLevelHeadDrag.current = { levelId: nivel, from, startHead: atual, head: atual, start: s };
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          if (paneState().hover) useUi.setState({ hover: null });
          return;
        }
        const ponta = sectionLevelGripAt(s, nivel);
        if (ponta) {
          sectionLevelGripDrag.current = { levelId: nivel, grip: ponta, extent: null, start: s };
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          if (paneState().hover) useUi.setState({ hover: null });
          return;
        }
        const mark = result.levels.find((l) => l.levelId === nivel);
        const hit = mark && sectionLevelAt(s, nivel, LEVEL_GRIP_PX) === nivel ? sectionPickAt(s) : undefined;
        if (mark && hit !== undefined && (hit === null || hit.kind === 'site')) {
          const y = screenToWorld(vNow, s).y;
          sectionLevelDrag.current = { levelId: nivel, startZ: mark.z, startY: y, z: mark.z, start: s };
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          if (paneState().hover) useUi.setState({ hover: null });
          return;
        }
      }
      const sectionTool = editor.activeTool.id !== 'select';
      if (sectionTool && e.button === 0 && !spaceDown.current && !e.altKey && !isMiddleBtn) {
        // A vista pode ainda estar no primeiro quadro depois de abrir o corte; não entregue ponto sem viewport.
        if (!editor.viewport()) return;
        drag.current = { mode: 'tool', start: s, last: s, moved: false, pick: false };
        if (paneState().hover) useUi.setState({ hover: null });
        editor.pointer('down', info(e, s));
        return;
      }
      // Sem ferramenta ativa, o botão esquerdo faz caixa de seleção como na planta; sem arrasto, seleciona (decisão 0016).
      // Meio, Espaço e Alt arrastam a vista (pan).
      if (gestoDoBotaoNoCorte({ botao: e.button, espaco: spaceDown.current, alt: e.altKey }) === 'caixa') {
        drag.current = { mode: 'marquee', start: s, last: s, moved: false, pick: true };
        if (paneState().hover) useUi.setState({ hover: null });
        return;
      }
      drag.current = { mode: 'pan', start: s, last: s, moved: false, pick: e.button === 0 && !spaceDown.current };
      if (paneState().hover) useUi.setState({ hover: null });
      return;
    }
    if (isPanReq || isMiddleBtn) {
      drag.current = { mode: 'pan', start: s, last: s, moved: false, pick: false };
      return;
    }
    // Chamada numerada do preventivo/placa: o botão esquerdo na Selecionar agarra o círculo e arrasta (um passo de desfazer).
    if (e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !spaceDown.current && !emPrevia && !insercaoAtiva && editor.activeTool.id === 'select') {
      const v = editor.viewport();
      const stC = paneState();
      if (v && stC.view === 'plan') {
        const mundo = screenToWorld(v, s);
        const escala = editor.viewScale();
        const idChamada = pickChamadaPreventivo(editor.project, stC.levelId, mundo, 8 / v.zoom, escala);
        if (idChamada) {
          chamadaDrag.current = { id: idChamada, sessao: {}, start: s };
          drag.current = { mode: 'chamada', start: s, last: s, moved: false, pick: false };
          if (paneState().hover) useUi.setState({ hover: null });
          return;
        }
      }
    }
    drag.current = { mode: 'tool', start: s, last: s, moved: false, pick: false, shiftPending: shiftDraw };
    // Com Shift pendente, o 'down' só vai ao soltar (ver onUp), para não começar um gesto da ferramenta antes de saber se é pan.
    if (shiftDraw) return;
    // Sem vista (logo após load/newProject), adiar em vez de descartar: o render a recria no quadro seguinte (D1).
    if (!editor.viewport()) { adiarDown(e, s); return; }
    editor.pointer('down', info(e, s));
  };

  const onMove = (e: RPointerEvent): void => {
    if (!isActiveRef.current) return;
    marcarPonteiro();
    const s = local(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, s);
    if (rightPress.current) { if (Math.hypot(s.x - rightPress.current.start.x, s.y - rightPress.current.start.y) > 4) rightPress.current.moved = true; return; }
    const view = paneState().view;
    if (gesture.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Pt, Pt];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (view !== '3d') {
        editor.pan(mid.x - gesture.current.mid.x, mid.y - gesture.current.mid.y);
        editor.zoomWheel(mid, -(d - gesture.current.dist) * 2.4);
      } else {
        marcarInteracao();
        model.current.orbit.zoom(-(d - gesture.current.dist) * 3);
        model.current.orbit.pan(mid.x - gesture.current.mid.x, mid.y - gesture.current.mid.y);
        pedirQuadroDoGesto();
      }
      gesture.current = { dist: d, mid };
      return;
    }
    const d = drag.current;
    const insercao = useInsercaoBloco.getState().ativo;
    if (insercao && d.mode === 'none') {
      if (view === '3d') {
        moverInsercao3d(s, e.altKey, modsDe(e));
        return;
      }
      if (view === 'plan') {
        const v = editor.viewport();
        if (v) moverInsercaoBloco(screenToWorld(v, s), { semEncaixe: e.altKey });
        return;
      }
    }
    if (view === '3d') {
      if (d.mode === 'alca') {
        const a = alcaArrasto.current;
        if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) {
          d.moved = true;
          if (a && !a.iniciada) {
            if (a.vertical ? iniciarTuboDaLigacao(editor, a.componentId, a.ligacaoId) === null : comecarPuxada(a.componentId, a.ligacaoId)) {
              a.iniciada = true;
              if (a.vertical) (editor.activeTool as unknown as { alternarVertical?: (ativo?: boolean) => boolean }).alternarVertical?.(true);
            } else alcaArrasto.current = null;
          }
        }
        if (d.moved && a?.iniciada) {
          if (a.vertical) editor.pointer('move', infoDe(s, modsDe(e)));
          else moverPuxada(s, infoDe(s, modsDe(e)), elementoSelecionavel3d(s)?.id ?? null, model.current.orbit.camera, host.current!.getBoundingClientRect());
          if (useUi.getState().hover) useUi.setState({ hover: null });
        }
        d.last = s;
        return;
      }
      if (d.mode === 'gizmo') {
        const g = gizmoDrag.current;
        if (g) {
          if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
          if (d.moved) {
            const rect = host.current!.getBoundingClientRect();
            const ndc = ndcDoPonto(s, rect);
            const cam = model.current.orbit.camera;
            if (g.alca === 'girar') {
              const pt = pontoNoPlanoHorizontal(cam, ndc, g.alvo.z);
              if (pt) {
                const rotacao = calcularRotacaoGizmo(centroComponenteMundo(g.alvo), g.pontoInicio, pt, g.rotacaoInicial, !e.altKey);
                const versao = editor.store.version;
                editor.store.transaction(
                  'Girar componente',
                  () => {
                    editor.store.exec({ type: 'updateComponent', id: g.alvo.id, patch: { rotation: rotacao } });
                  },
                  g.sessao,
                );
                if (editor.store.version !== versao) g.aplicou = true;
                const graus = Math.round((rotacao * 180) / Math.PI);
                useUi.setState({ status: `Rotação: ${graus}° · Alt rotação livre · Esc cancela` });
              }
            } else if (g.alca === 'mover_x' || g.alca === 'mover_y') {
              const pontoAtual = pontoNoMelhorPlanoDoEixo(cam, ndc, g.pontoInicio, g.eixo);
              if (pontoAtual) {
                const deslocM = deslocamentoGizmoNoEixoM(g.eixo, g.pontoInicio, pontoAtual, e.shiftKey ? 1 : 10);
                const versao = editor.store.version;
                editor.store.transaction(
                  'Mover componente',
                  () => {
                    editor.store.exec({
                      type: 'updateComponent',
                      id: g.alvo.id,
                      patch: { x: g.posInicial.x + g.eixo.x * deslocM, y: g.posInicial.y + g.eixo.y * deslocM },
                    });
                  },
                  g.sessao,
                );
                if (editor.store.version !== versao) g.aplicou = true;
                useUi.setState({ status: `Deslocamento: ${Math.round(deslocM * 1000)} mm · Shift precisão 1 mm · Esc cancela` });
              }
            } else {
              const pontoAtual = pontoNoMelhorPlanoDoEixo(cam, ndc, g.pontoInicio, g.eixo);
              if (pontoAtual) {
                const paramKey = g.alca === 'dim_L' ? 'L' : g.alca === 'dim_A' ? 'A' : 'P';
                const limites = limitesParametroComponente(editor.project, g.alvo.id, paramKey);
                let novaMm = calcularNovaMedidaGizmoMm(
                  g.alvo,
                  g.alca,
                  g.pontoInicio,
                  pontoAtual,
                  g.medidaInicialMm,
                  limites.min,
                  limites.max,
                  e.shiftKey ? 1 : 10,
                );
                const c = editor.project.elements[g.alvo.id];
                if (isComponent(c)) {
                  let snappou = false;
                  let patch: Partial<Omit<Component, 'id' | 'kind' | 'order'>> = {
                    values: { ...(c.values ?? {}), [paramKey]: novaMm },
                  };
                  if (g.alca === 'dim_P') {
                    if (!e.altKey) {
                      const vizinhos = corposDoNivel(editor.project, c.levelId, new Set([c.id]));
                      const snapped = snapProfundidadeNoVizinho(g.alvo, g.medidaInicialMm, novaMm, vizinhos);
                      const minLim = limites.min ?? 100;
                      const maxLim = limites.max !== undefined ? Math.max(minLim, limites.max) : Infinity;
                      const limitado = Math.min(maxLim, Math.max(minLim, snapped));
                      if (limitado !== novaMm) {
                        novaMm = limitado;
                        snappou = true;
                      }
                    }
                    const pos = compensarPosicaoAoAlterarMedida(g.alvo, g.alca, g.medidaInicialMm, novaMm);
                    patch = {
                      x: pos.x,
                      y: pos.y,
                      values: { ...(c.values ?? {}), P: novaMm },
                    };
                  }
                  const versao = editor.store.version;
                  editor.store.transaction(
                    'Redimensionar componente',
                    () => {
                      editor.store.exec({
                        type: 'updateComponent',
                        id: c.id,
                        patch,
                      });
                    },
                    g.sessao,
                  );
                  if (editor.store.version !== versao) g.aplicou = true;
                  const sufixoSnap = snappou ? ' (alinhado ao vizinho)' : '';
                  useUi.setState({ status: `${paramKey}: ${Math.round(novaMm)} mm${sufixoSnap} · Shift precisão 1 mm · Alt solta encaixe · Esc cancela` });
                }
              }
            }
          }
          d.last = s;
          pedirQuadroDoGesto();
        }
        return;
      }
      if (d.mode === 'componente') {
        if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
        if (d.moved) moverArrastoNoPonto(arrastoComp.current, model.current.orbit.camera, s, host.current!.getBoundingClientRect(), e.altKey, paredeSobCursor3d(s));
        d.last = s;
        pedirQuadroDoGesto();
        return;
      }
      if (d.mode === 'marquee') {
        if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
        if (d.moved) mostrarCaixa(d.start, s);
        d.last = s;
        return;
      }
      // Órbita e pan: os deltas só viram um `orbit()`/`pan()` + um `previewTick` no próximo quadro (WP-A1).
      if (d.mode === 'orbit') { marcarInteracao(); coalescedorDaOrbita().acumular(s.x - d.last.x, s.y - d.last.y); }
      else if (d.mode === 'pan') { marcarInteracao(); coalescedorDoPan3d().acumular(s.x - d.last.x, s.y - d.last.y); }
      if (d.mode !== 'none') {
        if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
        d.last = s;
      } else if (!paneState().pastePreview) pickHover3d(s, modsDe(e));
      return;
    }
    if (d.mode === 'chamada') {
      if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
      const cd = chamadaDrag.current;
      const vv = editor.viewport();
      if (d.moved && cd && vv) {
        const mundo = screenToWorld(vv, s);
        moverChamadaPreventivo(editor.store, cd.id, mundo, cd.sessao);
      }
      d.last = s;
      return;
    }
    if (d.mode === 'pan') {
      if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
      marcarInteracao();
      coalescedorDoPan2d().acumular(s.x - d.last.x, s.y - d.last.y);
      d.last = s;
      return;
    }
    // Sem botão pressionado, o corte realça o elemento sob o cursor (decisão 0016). Com ferramenta, o pointer
    // segue o mesmo fluxo da planta, em coordenadas (t,z).
    if (view === 'section') {
      if (d.mode === 'marquee') {
        if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
        if (d.moved) mostrarCaixa(d.start, s);
        return;
      }
      if (sectionDimDrag.current) {
        const v = editor.viewport();
        if (v) {
          sectionDimDrag.current.at = screenToWorld(v, s);
          useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
        }
        return;
      }
      if (sectionLevelDrag.current) {
        const v = editor.viewport();
        const ld = sectionLevelDrag.current;
        if (v) {
          if (Math.hypot(s.x - ld.start.x, s.y - ld.start.y) >= LEVEL_DRAG_MIN_PX) ld.z = levelDragElevation(ld.startZ, ld.startY, screenToWorld(v, s).y);
          // Um redesenho por quadro, não um por evento do ponteiro (só a prévia muda; o corte não é recalculado).
          pedirQuadroDoGesto();
        }
        return;
      }
      if (sectionLevelHeadDrag.current) {
        const v = editor.viewport();
        const hd = sectionLevelHeadDrag.current;
        if (v && Math.hypot(s.x - hd.start.x, s.y - hd.start.y) >= LEVEL_DRAG_MIN_PX) {
          hd.head = levelHeadAfterDrag(hd.startHead, hd.from, screenToWorld(v, s));
          pedirQuadroDoGesto();
        }
        return;
      }
      if (sectionLevelGripDrag.current) {
        const v = editor.viewport();
        const gd = sectionLevelGripDrag.current;
        const result = paneState().sectionId ? editor.sectionOf(paneState().sectionId) : null;
        if (v && result && Math.hypot(s.x - gd.start.x, s.y - gd.start.y) >= LEVEL_DRAG_MIN_PX) {
          const ext = editor.project.views.find((x) => x.id === paneState().sectionId)?.levelExtents;
          gd.extent = levelExtentAfterGrip(result.length, ext, gd.levelId, gd.grip, screenToWorld(v, s).x);
          pedirQuadroDoGesto();
        }
        return;
      }
      if (sectionHandleDrag.current) {
        const v = editor.viewport();
        if (v) {
          sectionHandlePreview.current = screenToWorld(v, s).y;
          useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
        }
        return;
      }
      if (sectionHeightDrag.current) {
        const v = editor.viewport();
        if (v) {
          const hd = sectionHeightDrag.current;
          hd.z = cotaComSnapNoCorte(editor.project, screenToWorld(v, s).y, 8 / v.zoom);
          pedirQuadroDoGesto();
        }
        return;
      }
      if (d.mode === 'tool') {
        if (!editor.viewport()) return;
        if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
        const inf = info(e, s);
        editor.pointer(d.moved ? 'drag' : 'move', inf);
        marcaSemAlvo();
        // A barra de status também acompanha o corte: as coordenadas já vêm em (t,z) e o tipo de snap é o da inferência.
        useUi.setState({ cursor: inf.raw, snapKind: editor.activeTool.inference()?.kind ?? '' });
        d.last = s;
        return;
      }
      if (d.mode === 'none') {
        // Sem ferramenta, o ponteiro só realça o elemento (Selecionar); com ferramenta, ele alimenta a inferência para
        // a prévia e a barra de status acompanharem o cursor mesmo entre cliques (como na planta).
        const inf = editor.viewport() ? info(e, s) : null;
        const ferramentaAtiva = editor.activeTool.id !== 'select';
        if (inf && ferramentaAtiva) {
          editor.pointer('move', inf);
          marcaSemAlvo();
        }
        if (inf) useUi.setState({ cursor: inf.raw, snapKind: ferramentaAtiva ? (editor.activeTool.inference()?.kind ?? '') : '' });
        if (!ferramentaAtiva) hoverSectionAt(s);
        // Cursor de alça sobre a alça da cota selecionada (o resto do tempo, a seta da Selecionar).
        const vh = editor.viewport();
        if (host.current && vh && !ferramentaAtiva) {
          const stH = paneState();
          const sobre = stH.selection.length > 0 && !!sectionDimensionGripAt(editor.project, stH.sectionId, stH.selection, screenToWorld(vh, s), 8 / vh.zoom, 10 / vh.zoom, editor.viewScale());
          // Nível selecionado: alça da ponta (horizontal) e linha (vertical) pedem o cursor do eixo em que arrastam.
          const nivelSel = stH.selection.length === 0 ? stH.selectedLevel : null;
          const cabecaSel = nivelSel ? sectionLevelHeadHandleAt(s, nivelSel) : null;
          const cursorNivel = cabecaSel ? (cabecaSel === 'break' ? 'pointer' : 'move') : nivelSel ? (sectionLevelGripAt(s, nivelSel) ? 'ew-resize' : sectionLevelAt(s, nivelSel, LEVEL_GRIP_PX) ? 'ns-resize' : null) : null;
          // Nível sob o cursor (ou não selecionado): ponteiro, como no hover dos elementos do corte.
          const nivelHover = resolveSectionLevelHover(sectionPickAt(s), sectionLevelAt(s), stH.selectedLevel);
          host.current.style.cursor = cursorNivel ?? (nivelHover ? 'pointer' : sobre ? 'move' : 'default');
        }
      }
      return;
    }
    // Shift pendente que passou do limiar é arrasto da vista (pan), como antes; a ferramenta não recebe o gesto.
    if (d.shiftPending && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) {
      d.shiftPending = false; d.mode = 'pan'; d.moved = true;
      editor.pan(s.x - d.start.x, s.y - d.start.y);
      d.last = s;
      return;
    }
    // Down adiado (D1): a ferramenta ainda não recebeu 'down', então nada de move/drag antes dele. O deslocamento
    // local continua sendo medido para o click/arrasto ser decidido no quadro em que a vista aparecer.
    if (downAdiado.current) {
      if (d.mode === 'tool') {
        if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
        d.last = s;
      }
      return;
    }
    const v = editor.viewport();
    if (!v) return;
    blurFocusedControl();
    if (d.mode === 'none' && editor.activeTool.id !== 'select') {
      // Ferramenta ativa sem botão: a prévia acompanha o cursor, mas vários eventos no mesmo quadro viram um só cálculo.
      agendarPreviaPonteiro(s, modsDe(e));
      return;
    }
    const inf = info(e, s);
    const snapKind = editor.activeTool.inference()?.kind ?? '';
    if (d.mode === 'tool') {
      useUi.setState({ cursor: inf.raw, snapKind });
      if (!d.moved && passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y))) d.moved = true;
      editor.pointer(d.moved ? 'drag' : 'move', inf);
      marcaSemAlvo();
      d.last = s;
    } else {
      editor.pointer('move', inf, { cursor: inf.raw, snapKind });
    }
  };

  const onUp = (e: RPointerEvent): void => {
    if (ponteiroEmControle(e.target)) return;
    if (!isActiveRef.current) return;
    soltarPreviaPonteiro();
    encerrarGesto();
    // Aplica os últimos pixels do gesto e cancela o quadro que ainda não rodou (o fim do `up` já pede o desenho).
    soltarGestoCoalescido();
    const s = local(e);
    pointers.current.delete(e.pointerId);
    if (sectionDimDrag.current) {
      const { grip, start } = sectionDimDrag.current;
      sectionDimDrag.current = null;
      const v = editor.viewport();
      const sid = paneState().sectionId;
      // Corpo da cota: clique sem arrasto (até 4 px) só seleciona, não grava nada.
      const clique = (grip.body === true || grip.kind === 'text' || grip.kind === 'elbow') && Math.hypot(s.x - start.x, s.y - start.y) <= 4;
      const cmd = v && sid && !clique ? sectionDimensionGripCommand(editor.project, sid, grip, screenToWorld(v, s), editor.viewScale()) : null;
      if (cmd) {
        editor.applyCommand(cmd);
        const msg = grip.kind === 'noteText' ? t('cvv_note_moved') : grip.kind === 'text' || grip.kind === 'elbow' ? t('cvv_dim_text_moved') : t('cvv_dim_offset_updated');
        useUi.setState({ status: { key: 'cvv_undo_hint', args: { msg } } });
      }
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      return;
    }
    if (sectionLevelDrag.current) {
      const ld = sectionLevelDrag.current;
      sectionLevelDrag.current = null;
      // Soltar grava pelo mesmo caminho do painel (reajusta escadas/rampas; conflito abre o diálogo): um passo de desfazer.
      if (Math.hypot(s.x - ld.start.x, s.y - ld.start.y) >= LEVEL_DRAG_MIN_PX && ld.z !== ld.startZ) commitLevelElevation(ld.levelId, ld.z);
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      return;
    }
    if (sectionLevelHeadDrag.current) {
      const hd = sectionLevelHeadDrag.current;
      sectionLevelHeadDrag.current = null;
      const sid = paneState().sectionId;
      // Só grava depois de arrastar de fato (acima do limiar): um clique na bolinha não muda nada.
      const cmd = sid && hd.head !== hd.startHead ? sectionLevelHeadCommand(editor.project, sid, hd.levelId, hd.head) : null;
      if (cmd) {
        editor.applyCommand(cmd);
        useUi.setState({ status: { key: 'cvv_undo_hint', args: { msg: t('cvv_level_head_moved') } } });
      }
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      return;
    }
    if (sectionLevelGripDrag.current) {
      const gd = sectionLevelGripDrag.current;
      sectionLevelGripDrag.current = null;
      const sid = paneState().sectionId;
      const cmd = sid ? sectionLevelExtentCommand(editor.project, sid, gd.levelId, gd.extent) : null;
      if (cmd) {
        editor.applyCommand(cmd);
        useUi.setState({ status: { key: 'cvv_undo_hint', args: { msg: t('cvv_level_extent_updated') } } });
      }
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      return;
    }
    if (sectionHandleDrag.current) {
      const dragHandle = sectionHandleDrag.current;
      sectionHandleDrag.current = null;
      const v = editor.viewport();
      const z = v ? screenToWorld(v, s).y : sectionHandlePreview.current;
      sectionHandlePreview.current = null;
      if (z !== null) {
        const cmd = sectionHandleCommand(editor.project, dragHandle.handle, z);
        if (cmd) {
          editor.applyCommand(cmd);
          const kindKey = dragHandle.handle.kind === 'sill' ? 'cvv_sill_updated' : dragHandle.handle.kind === 'head' ? 'cvv_head_updated' : 'cvv_side_updated';
          useUi.setState({ status: { key: 'cvv_undo_hint', args: { msg: t(kindKey) } } });
        }
      }
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      return;
    }
    if (sectionHeightDrag.current) {
      const hd = sectionHeightDrag.current;
      sectionHeightDrag.current = null;
      const r = sectionHeightCommand(editor.project, hd.grip, hd.z);
      if (r.command) {
        editor.applyCommand(r.command);
        // A rampa continua sendo editada; o aviso de inclinação acima do limite do tipo (a mesma tabela do painel)
        // substitui o "altura atualizada" para não esconder o risco.
        if (r.notice?.code === 'ramp-over-slope') {
          const pct = (v: number): string => formatQuantity(unitsOf(editor.project), 'slope', v, { lang });
          useUi.setState({ status: { key: 'cvv_height_ramp_slope', args: { slope: pct(r.notice.slope), max: pct(r.notice.max) } } });
        } else {
          useUi.setState({ status: { key: 'cvv_undo_hint', args: { msg: t('cvv_head_updated') } } });
        }
      } else if (r.reason === 'locked') {
        useUi.setState({ status: { key: 'cvv_height_locked' } });
      } else if (r.reason === 'min') {
        useUi.setState({ status: { key: 'cvv_height_min' } });
      } else if (r.reason === 'roof-shape') {
        useUi.setState({ status: { key: 'cvv_height_roof_shape' } });
      }
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      return;
    }
    if (drag.current.mode === 'chamada') {
      chamadaDrag.current = null;
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      const stU = useUi.getState();
      if (stU.status) useUi.setState({ status: '' });
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      return;
    }
    if (rightPress.current && e.button === 2) {
      const rp = rightPress.current;
      rightPress.current = null;
      // Alvo sob o cursor: 3D e corte pelo pick da vista; planta pelo realce da Selecionar (sem ferramenta, é null).
      if (!rp.moved) {
        // Na prévia do Colar alinhado o botão direito não abre o menu de edição.
        if (paneState().pastePreview) return;
        const stR = paneState();
        const vR = editor.viewport();
        const mundoR = stR.view === 'plan' && vR ? screenToWorld(vR, s) : undefined;
        let alvo: Id | null = stR.view === '3d' ? (elementAt3d(s)?.id ?? null) : stR.view === 'section' ? (sectionPickAt(s)?.id ?? null) : stR.hover;
        let section: SectionMarkMenuTarget | undefined;
        if (stR.view === 'plan' && vR && mundoR) {
          const mpp = 1 / vR.zoom;
          const grip = sectionMarkGripAt(editor.project, useUi.getState().selection, mundoR, mpp);
          if (grip?.kind === 'vertex') {
            section = { kind: 'vertex', id: grip.id, index: grip.index };
            alvo = grip.id;
          } else {
            const line = sectionMarkLineAt(editor.project, undefined, mundoR, mpp);
            if (line) {
              section = { kind: 'line', id: line.viewId, segment: line.segment, at: line.at };
              alvo = line.viewId;
            }
          }
        }
        abrirMenuDeContexto(e.clientX, e.clientY, alvo, viewDoMenu(stR.view), mundoR, section);
      }
      return;
    }
    if (gesture.current) {
      if (pointers.current.size < 2) gesture.current = null;
      return;
    }
    if (downAdiado.current) {
      // O `up` chegou antes de a vista existir: registra e deixa o rAF fechar down → up → click; nada de click solto.
      const a = downAdiado.current;
      a.estado = decidirCliqueAdiado(a.estado, { tipo: 'soltar' }).estado;
      a.soltura = { ponto: s, mods: modsDe(e) };
      return;
    }
    const d = drag.current;
    if (d.mode === 'gizmo') {
      const g = gizmoDrag.current;
      gizmoDrag.current = null;
      if (g && !d.moved) {
        if (g.alca === 'girar') {
          girarComponentesSelecionados(editor.project, [g.alvo.id], e.shiftKey ? Math.PI / 2 : -Math.PI / 2);
        } else if (g.alca === 'dim_L' || g.alca === 'dim_A' || g.alca === 'dim_P') {
          const rect = host.current!.getBoundingClientRect();
          gizmoInputRef.current?.abrir(
            {
              id: g.alvo.id,
              alca: g.alca,
              valorAtualMm: g.medidaInicialMm,
              ndc: g.hitGizmo.ndc,
            },
            { width: rect.width, height: rect.height },
          );
        }
      }
      if (d.moved && document.activeElement?.tagName === 'SELECT') (document.activeElement as HTMLElement).blur();
      drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
      useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      return;
    }
    if (d.mode === 'alca') {
      const a = alcaArrasto.current;
      alcaArrasto.current = null;
      if (d.moved && a?.iniciada) {
        const inf = infoDe(s, modsDe(e));
        if (!a.vertical) {
          moverPuxada(s, inf, elementoSelecionavel3d(s)?.id ?? null, model.current.orbit.camera, host.current!.getBoundingClientRect());
          soltarPuxada(inf);
          drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
          return;
        }
        editor.pointer('move', inf);
        editor.pointer('click', inf);
        if (a.vertical) (editor.activeTool as unknown as { alternarVertical?: (ativo?: boolean) => boolean }).alternarVertical?.(false);
        drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
        return;
      }
      // Clique na ponta de uma alça, fora de qualquer peça: a seleção fica, com a dica de arrastar.
      if (a && !a.vertical && !d.moved && elementoSelecionavel3d(s) === null) {
        useUi.setState({ status: dicaDeArrasto() });
        drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
        return;
      }
      // Sem arrasto, o gesto cai no clique normal abaixo e seleciona a peça.
    }
    if (d.mode === 'tool') {
      if (!editor.viewport()) return;
      // Shift pendente sem arrasto: é um toque com shift (trava ortogonal) e a ferramenta recebe down, up e click.
      const inf = d.shiftPending ? { ...info(e, s), shift: true } : info(e, s);
      if (d.shiftPending) editor.pointer('down', inf);
      for (const ev of eventosDeSolta(d.moved)) editor.pointer(ev, inf);
    }
    // Caixa do 3D e do corte: arrasto solta a caixa; sem arrasto, cai no clique abaixo (seleciona o elemento ou limpa o vazio).
    if (d.mode === 'marquee') {
      ocultarCaixa(); // Soltou longe do início sem `move` entre os dois: foi caixa, nunca clique.
      if ((d.moved ||= passouDoLimiar(Math.hypot(s.x - d.start.x, s.y - d.start.y)))) {
        if (paneState().view === '3d') aplicarCaixaDa3d(d.start, s, e.shiftKey || e.ctrlKey);
        else aplicarCaixaDoCorte(d.start, s, e.shiftKey || e.ctrlKey);
      }
    }
    // Clique sem arrasto na vista 3D. Com ferramenta que aceita pick3d: vai o ponto da superfície sob o cursor (no plano).
    // Sem essa ferramenta (seleção): seleciona o elemento sob o cursor; Shift/Ctrl acrescenta ou alterna (decisão 0016 §3).
    // Clique no vazio deseleciona.
    if (!d.moved && d.pick && paneState().view === '3d') {
      if (useNegativaApoio.getState().ativo) {
        const hitNegativa = pick3dAt(s);
        const elNegativa = elementoSelecionavel3d(s);
        editor.pointer('click', { raw: hitNegativa ?? { x: 0, y: 0 }, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, hit3d: elNegativa?.id ?? null, hitZ: elNegativa?.point.z });
        drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
        return;
      }
      const direcaoPick = useUi.getState().direcaoPick;
      if (direcaoPick) {
        const hitDirecao = pick3dAt(s);
        const elDirecao = elementoSelecionavel3d(s);
        editor.pointer('click', { raw: hitDirecao ?? { x: 0, y: 0 }, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, hit3d: elDirecao?.id ?? null, hitZ: elDirecao?.point.z });
        drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
        return;
      }
      const fp = paneState().facePaint;
      if (!useContaGotas3d.getState().ativo && !fp.active && editor.activeTool.id === 'select') {
        // Clique num disjuntor ou cabo de um quadro aberto: destaca só aquele circuito.
        const r = host.current!.getBoundingClientRect();
        clicarNaFiacao3d(model.current.scene, model.current.orbit.camera, { x: (s.x / r.width) * 2 - 1, y: 1 - (s.y / r.height) * 2 }, editor.project);
      }
      if (useContaGotas3d.getState().ativo) {
        // Conta-gotas de material: captura o material sob o cursor e destaca todas as superfícies que o usam.
        const r = host.current!.getBoundingClientRect();
        const ndc = { x: (s.x / r.width) * 2 - 1, y: 1 - (s.y / r.height) * 2 };
        const achado = acharMaterialSob(model.current.scene, model.current.orbit.camera, ndc);
        if (achado) useContaGotas3d.getState().capturar({ materialId: achado.materialId, elementId: achado.elementId });
        else useContaGotas3d.getState().definirAtivo(false);
      } else if (fp.active) {
        const r = host.current!.getBoundingClientRect();
        const ndc = { x: (s.x / r.width) * 2 - 1, y: 1 - (s.y / r.height) * 2 };
        const hit = pickFace(model.current.scene, model.current.orbit.camera, ndc, editor.project);
        if (hit) {
          if (fp.mode === 'studioPick' || e.shiftKey) {
            openFaceStudioTab(hit.elementId, hit.face, fp.layerMode === 'layer' ? hit.layerIndex : 'all');
            useUi.setState((u) => ({
              facePaint: { ...u.facePaint, active: false, mode: 'paint', hoverHit: null },
            }));
          } else if (fp.eraseMode) {
            editor.store.exec({
              type: 'removeFacePaint',
              elementId: hit.elementId,
              face: hit.face,
              ...(fp.layerMode === 'layer' ? { layer: hit.layerIndex } : {}),
            });
          } else {
            const p = editor.project;
            const materialId = p.materials[fp.materialId] ? fp.materialId : (Object.keys(p.materials)[0] ?? fp.materialId);
            const targetLayer = fp.layerMode === 'layer' ? hit.layerIndex : 'all';
            const el = p.elements[hit.elementId];
            const prev = isFacePaintableElement(el) ? findExactFacePaint(el.facePaints, hit.face, targetLayer) : undefined;
            editor.store.exec({
              type: 'setFacePaint',
              elementId: hit.elementId,
              entry: { ...prev, face: hit.face, layer: targetLayer, materialId },
            });
          }
        }
      } else if (editor.activeTool.pick3d && editor.activeTool.preview3d) {
        // Ponto de ligação livre perto do clique (tolerância em PIXELS de tela): começa o traçado DAQUELE ponto, sem
        // selecionar nem mover a peça. Só no primeiro passo; com origem já escolhida o clique segue o fluxo da ferramenta.
        const t = editor.activeTool;
        if (conectorLigaNoClique(t.id) && !t.emAndamento?.()) {
          const vis = visibilityOf(editor.project, paneState());
          const alca = alcaLigacao3dSob(editor.project, model.current.orbit.camera, host.current!.getBoundingClientRect(), s, { hidden: vis.hidden, bloqueados: vis.bloqueados });
          if (alca) {
            if (t.id === 'ligar' ? t.iniciarNaLigacao?.(alca.componentId, alca.ligacaoId) === true : iniciarTuboDaLigacao(editor, alca.componentId, alca.ligacaoId) === null) {
              useUi.setState({ hover: null, ligacaoSelecionada: null });
              drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
              return;
            }
          }
        }
        editor.pointer('click', infoDe(s, modsDe(e)));
      } else if (precisaAvisoNoTresD(editor.activeTool.id as ToolId)) {
        // Contrato de modos (0.2.9): ferramenta de desenho que ainda não existe no 3D avisa, em vez de cair na seleção em silêncio.
        useUi.setState({ status: { key: 'eds_msg_ferramenta_sem_3d', args: { ferramenta: toolLabel(editor.activeTool.id as ToolId, useI18n.getState().lang) } } });
      } else {
        const hit = pick3dAt(s);
        const bruto = elementBrutoAt3d(s);
        const el = comoElementoDoProjeto(bruto);
        // O bloqueado por disciplina não é alvo: o clique só avisa a quem pertence.
        if (el && editor.bloqueadoNaVista(el.id)) editor.avisarBloqueado(el.id);
        else if (editor.activeTool.pick3d) {
          if (hit || el) {
            editor.pointer('click', { raw: hit ?? { x: 0, y: 0 }, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, hit3d: el?.id ?? null, hitZ: el?.point.z });
          } else {
            // Clique no vazio cancela/sai para a ferramenta de seleção
            editor.activeTool.cancel();
            clickSelect3d(null, false);
            useUi.setState({ status: { key: 'cvv_select_mode' } });
          }
        } else {
          // Um elemento sob o cursor tem prioridade: a anotação do nível (texto/bolha) não pode bloquear parede/telhado.
          // O conector MEP não entra neste clique: com a Selecionar (ou outra ferramenta que não seja de traçado), clicar
          // na peça seleciona a peça; a ligação só começa com Eletroduto/Tubo ativo ou arrastando a alça da peça selecionada.
          const comum = !(e.shiftKey || e.ctrlKey || e.metaKey);
          if (el) {
            const antes = paneState().selection;
            editor.selecionarNaVista(el.id, !comum);
            // Esquadria da célula da cortina: o clique nela escolhe a esquadria (subelemento `opening`) de uma vez, sem a parede antes.
            // Parede cortina já selecionada sozinha: o clique sobre a linha ou o painel escolhe o subelemento (sem nada, a parede inteira).
            const daEsquadria = comum && bruto ? alvoDoPickDaMalha(bruto.id, (id) => subelementoDaEsquadriaCortina(editor.project, id)).sub : null;
            useUi.setState({ ligacaoSelecionada: null, subElemento: daEsquadria ?? (comum && antes.length === 1 && antes[0] === el.id ? subelementoDaCortinaEm(editor.project, el.id, el.point, TOLERANCIA_SUB_3D) : null) });
          }
          else if (!selecionarNivelNoClique(model.current, host.current!.getBoundingClientRect(), s)) clickSelect3d(null, e.shiftKey || e.ctrlKey || e.metaKey);
        }
      }
    }
    // Duplo clique no quadro 3D (Selecionar): abre a janela "Montar quadro".
    if (!d.moved && d.pick && e.button === 0 && editor.activeTool.id === 'select' && paneState().view === '3d') {
      const el = comoElementoDoProjeto(elementBrutoAt3d(s));
      const agora: CliqueAnterior = { t: performance.now(), x: s.x, y: s.y };
      if (el && !editor.bloqueadoNaVista(el.id) && ehDuploClique(ultimoClique3d.current, agora)) {
        ultimoClique3d.current = null;
        abrirMontagemSeForQuadro(editor.store.project, el.id);
      } else ultimoClique3d.current = el ? agora : null;
    }
    // Clique sem arrasto no corte ou na elevação: o mesmo caminho da 3D (clickSelect3d, que usa selectionAfterClick).
    if (!d.moved && d.pick && paneState().view === 'section') {
      const aditivo = e.shiftKey || e.ctrlKey || e.metaKey;
      const ligSec = !aditivo ? pickSectionLigacaoAt(s) : null;
      if (ligSec && ligacaoPuxavel(editor.project, paneState().selection, ligSec.componentId, ligSec.ligacaoId)) {
        iniciarTuboDaLigacao(editor, ligSec.componentId, ligSec.ligacaoId);
      } else if (ligSec) {
        useUi.setState({ selection: [ligSec.componentId], selectedLevel: null, ligacaoSelecionada: { componentId: ligSec.componentId, ligacaoId: ligSec.ligacaoId } });
      } else {
        // Elementos vencem a linha de nível; o nível vence o terreno e o vazio e vai para o painel de Propriedades.
        const alvo = resolveSectionClick(sectionPickAt(s), sectionLevelAt(s), aditivo);
        if (alvo.kind === 'level') selectLevel(alvo.id);
        else editor.selecionarNaVista(alvo.id, aditivo);
      }
    }
    // Duplo clique em cota permanente (Selecionar, planta ou corte): abre o editor de valor (dimEditId, frente I3).
    if (!d.moved && e.button === 0 && editor.activeTool.id === 'select' && paneState().view !== '3d') {
      const agora: CliqueAnterior = { t: performance.now(), x: s.x, y: s.y };
      if (ehDuploClique(ultimoCliqueSel.current, agora)) {
        ultimoCliqueSel.current = null;
        const st2 = paneState();
        const vv = editor.viewport();
        if (vv) {
          const alvo = st2.view === 'section'
            ? ({ vista: 'section', sectionId: st2.sectionId, hitId: sectionPickAt(s)?.id ?? null } as const)
            : ({ vista: 'plan', levelId: st2.levelId, planId: st2.planKind === 'area' ? (st2.areaPlanId ?? undefined) : planViewIdDe(st2), mpp: 1 / vv.zoom } as const);
          const mundo = screenToWorld(vv, s);
          const id = cotaParaEditar(editor.project, alvo, mundo);
          const regiaoId = !id && st2.view === 'plan' ? regiaoParaEditar(editor.project, st2.levelId, st2.planKind === 'area' ? (st2.areaPlanId ?? undefined) : planViewIdDe(st2), mundo) : null;
          if (id) useUi.setState({ dimEditId: id });
          // Duplo clique numa região preenchida da planta reabre o contorno (mesmo caminho do botão "Editar perímetro").
          // Só quando o clique anterior selecionou a própria região (um elemento do modelo por cima não perde o duplo clique).
          else if (regiaoId && useUi.getState().selection.length === 1 && useUi.getState().selection[0] === regiaoId) {
            editor.perimetro.edit(regiaoId);
          }
          // Duplo clique no quadro de distribuição selecionado abre a janela "Montar quadro" (como na vista 3D).
          else if (st2.view === 'plan' && useUi.getState().selection.length === 1 && abrirMontagemSeForQuadro(editor.project, useUi.getState().selection[0]!)) { /* aberta */ }
          // Duplo clique na linha de um corte/elevação selecionado acrescenta um vértice na projeção do clique.
          else if (st2.view === 'plan' && st2.planKind !== 'area') {
            const line = sectionMarkLineAt(editor.project, useUi.getState().selection, mundo, 1 / vv.zoom);
            if (line) {
              const err = insertSectionVertexAction(editor.store, line.viewId, line.segment, line.at);
              if (err) useUi.setState({ status: err });
            }
            // Duplo clique no terreno (borda, curva de nível ou contorno de região) entra no modo Editar terreno; a mesma tolerância do clique de seleção.
            else entrarPorDuploClique(editor.project, st2.levelId, mundo, 6 / vv.zoom, (t) => editor.setTool(t), editor.ocultosDaPlanta());
          }
        }
      } else ultimoCliqueSel.current = agora;
    }
    // Arrasto que começou sobre o seletor de escala deixa o foco no <select>, e aí Delete e os atalhos são ignorados: solta o foco.
    if (d.moved && document.activeElement?.tagName === 'SELECT') (document.activeElement as HTMLElement).blur();
    if (d.mode === 'componente' && !d.moved && useUi.getState().status === DRAG_STATUS_COMPONENTE) useUi.setState({ status: '' });
    arrastoComp.current = null;
    drag.current = { mode: 'none', start: s, last: s, moved: false, pick: false };
    // O cursor é derivado do ref de arraste; sem este quadro ele ficaria em `grabbing` ao soltar o pan.
    useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
  };

  /**
   * Cancelamento do navegador (toque interrompido, perda de captura): não é clique e não pode gerar geometria.
   * Zera o gesto sem enviar `up`/`click` à ferramenta (D4). Só cancela a ferramenta quando o gesto era dela e o
   * `down` já havia saído — com down adiado (D1) ou Shift pendente a ferramenta nem começou, não há estado a desfazer.
   */
  const onCancel = (e: RPointerEvent): void => {
    if (!isActiveRef.current) return;
    cancelarPreviaPonteiro();
    encerrarGesto();
    soltarGestoCoalescido();
    const fim = pointers.current.get(e.pointerId) ?? drag.current.last;
    pointers.current.delete(e.pointerId);
    gesture.current = null;
    rightPress.current = null;
    if (sectionDimDrag.current || sectionLevelDrag.current || sectionLevelGripDrag.current || sectionLevelHeadDrag.current || sectionHeightDrag.current) { sectionDimDrag.current = null; sectionLevelDrag.current = null; sectionLevelGripDrag.current = null; sectionLevelHeadDrag.current = null; sectionHeightDrag.current = null; useUi.setState((st) => ({ previewTick: st.previewTick + 1 })); }
    const d = drag.current;
    if (d.mode === 'marquee') ocultarCaixa();
    if (d.mode === 'alca') {
      if (alcaArrasto.current?.iniciada) editor.activeTool.cancel?.();
      cancelarPuxada();
      alcaArrasto.current = null;
    }
    if (d.mode === 'gizmo') {
      if (gizmoDrag.current?.aplicou) editor.store.undo();
      gizmoDrag.current = null;
    }
    if (d.mode === 'componente') { cancelarArrasto3d(arrastoComp.current); arrastoComp.current = null; }
    if (d.mode === 'chamada') { chamadaDrag.current = null; }
    if (d.mode === 'tool' && !downAdiado.current && !d.shiftPending) editor.activeTool.cancel?.();
    cancelarDownAdiado();
    drag.current = { mode: 'none', start: fim, last: fim, moved: false, pick: false };
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!isActiveRef.current) return;
    marcarInteracao();
    soltarPreviaPonteiro();
    const st = paneState();
    const s = local(e);
    if (st.view === '3d') {
      const pend = roda3dPendente.current;
      pend.deltaY += e.deltaY;
      pend.screen = s;
      if (pend.timer === null) {
        pend.timer = requestAnimationFrame(() => {
          pend.timer = null;
          const dy = pend.deltaY;
          const pt = pend.screen;
          pend.deltaY = 0;
          if (dy === 0) return;
          // Aproxima e afasta com o ponto do modelo sob o cursor parado na tela.
          const r = host.current?.getBoundingClientRect();
          if (r && drag.current.mode === 'none') ancoraDoZoom.current.passo(model.current, ndcDoPonto(pt, r), dy, pickGpu.current);
          else model.current.orbit.zoom(dy);
          agendarQuadroDiretoRef.current();
        });
      }
    } else {
      const pend = roda2dPendente.current;
      pend.deltaY += e.deltaY;
      pend.screen = s;
      if (pend.raf === null) {
        pend.raf = requestAnimationFrame(() => {
          pend.raf = null;
          const dy = pend.deltaY;
          const pt = pend.screen;
          pend.deltaY = 0;
          if (dy !== 0 && editor.zoomWheelDireto(pt, dy)) agendarQuadroDiretoRef.current();
        });
      }
    }
  };
  useEffect(() => {
    const el = host.current!;
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      if (roda3dPendente.current.timer !== null) { cancelAnimationFrame(roda3dPendente.current.timer); roda3dPendente.current.timer = null; }
      if (roda2dPendente.current.raf !== null) { cancelAnimationFrame(roda2dPendente.current.raf); roda2dPendente.current.raf = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Retira o foco de menus `<select>`/`<button>` ao entrar no canvas para que Espaço não os reabra. */
  const blurFocusedControl = (): void => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && (el.tagName === 'SELECT' || el.tagName === 'BUTTON')) el.blur();
  };

  /** Saiu do canvas: o realce do 3D e o do corte somem (o da planta não é tocado). */
  const onLeave = (): void => {
    soltarPreviaPonteiro();
    const stNow = paneState();
    if (isActiveRef.current && ['3d', 'section'].includes(stNow.view)) {
      if (stNow.hover) useUi.setState({ hover: null });
      if (hover3d.current.alca) {
        hover3d.current.alca = null;
        setAlcaHover(false);
        useUi.setState((st) => ({ previewTick: st.previewTick + 1 }));
      }
      if (stNow.facePaint.active && stNow.facePaint.hoverHit) {
        useUi.setState((u) => ({ facePaint: { ...u.facePaint, hoverHit: null } }));
      }
    }
    setSemAlvo(false); if (temFantasma3d(editor.activeTool)) { editor.activeTool.esconderPrevia3d(); useUi.setState((st) => ({ previewTick: st.previewTick + 1 })); }
  };
  /** Lê do ponteiro da ferramenta ativa se ela recusa o cursor (sem alvo): o cursor vira "não permitido" (cursor.ts). */
  const marcaSemAlvo = (): void => {
    const recusa = editor.activeTool.blocked?.() === true;
    if (recusa !== semAlvo) setSemAlvo(recusa);
  };
  aplicarPreviaPonteiro.current = (s, mods, tool) => {
    if (!isActiveRef.current || editor.activeTool.id !== tool || paneState().view !== 'plan') return;
    const inf = infoDe(s, mods);
    const snapKind = editor.activeTool.inference()?.kind ?? '';
    editor.pointer('move', inf, { cursor: inf.raw, snapKind });
    marcaSemAlvo();
  };

  /** Solta a família no ponto do mundo da vista ativa; fora da planta/3D o ponto é nulo e nada acontece. */
  const onDrop = (e: RDragEvent<HTMLDivElement>): void => {
    const familiaId = idDaFamiliaArrastada(e.dataTransfer);
    if (!familiaId) return;
    soltarPreviaPonteiro();
    e.preventDefault();
    const st = useUi.getState();
    const pt = local(e);
    const paredeAlvo = st.view === '3d' ? paredeSobCursor3d(pt) : undefined;
    soltarDaPaleta({ familiaId, view: st.view, pontoLocal: pt, tamanho: host.current!.getBoundingClientRect(), camera: model.current.orbit.camera, viewport: editor.viewport(), projeto: editor.project, store: editor.store, levelId: st.levelId, ...(paredeAlvo ? { paredeAlvo } : {}) });
  };

  // Uma única política para as três vistas (cursor.ts): Selecionar é sempre a seta, a mão só existe durante pan/orbit,
  // alças do corte pedem o eixo e as ferramentas de desenho usam texto/mover/mira.
  const handleKind = sectionHandleDrag.current?.handle.kind;
  const handleAxis = sectionLevelDrag.current ? 'vertical' : sectionLevelGripDrag.current ? 'horizontal' : handleKind ? (handleKind === 'sill' || handleKind === 'head' ? 'vertical' : 'horizontal') : null;
  const cursorCss =
    ui.view === '3d' && drag.current.mode === 'none' && hover3d.current.gizmo !== null
      ? 'grab'
      : ui.view === '3d' && drag.current.mode === 'none' && alcaHover
        ? 'pointer'
        : cursorForView({
          view: ui.view,
          tool: ui.tool,
          // A caixa usa a seta (Selecionar), como a planta; só pan/orbit (e o arrasto de componente/gizmo já pegado) pedem a mão.
          drag:
            drag.current.mode === 'marquee' || drag.current.mode === 'alca'
              ? 'none'
              : drag.current.mode === 'chamada'
                ? drag.current.moved
                  ? 'pan'
                  : 'none'
                : drag.current.mode === 'componente' || drag.current.mode === 'gizmo'
                  ? drag.current.moved
                    ? 'pan'
                    : 'none'
                  : drag.current.mode,
          moved: drag.current.moved,
          handle: handleAxis,
          // A ferramenta confere no próprio render: uma troca de ferramenta não deixa o "não permitido" para trás.
          blocked: semAlvo && editor.activeTool.blocked?.() === true,
          facePaintMode: ui.view === '3d' ? facePaintMode : null,
        });
  return (
    <div
      ref={host}
      className={revealing ? 'canvas-wrap revealing' : 'canvas-wrap'}
      style={{ cursor: cursorCss }}
      onPointerEnter={blurFocusedControl}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
      onPointerLeave={onLeave}
      onDragOver={prepararArrastoDeFamilia}
      onDrop={onDrop}
      onContextMenu={(e) => e.preventDefault()}
    >
      <PlanLabels ref={labelLayer} labels={ui.view !== '3d' && labelView ? labels : NO_LABELS} v={labelView} />
      <ViewportOverlays host={host} model={model.current} selection={selection} ui={ui} paneId={pane.paneId} />
      <NivelCotaEditor ref={cotaRef} />
      {(ui.view === '3d' || ui.view === 'section') && <ArmadurasHud />}
      {ui.view === '3d' && !temFantasma3d(editor.activeTool) && <PlanoBarra niveis={editor.project.levels} />}
      {ui.view === '3d' && <ContaGotas3D scene={model.current.scene} />}
      {ui.view === '3d' && (
        <Cotas3DOverlay
          vista={() => { const r = host.current?.getBoundingClientRect(); return r && r.width > 0 ? { camera: model.current.orbit.camera, rect: r } : null; }}
          aoDigitar={aoDigitarCota3d}
        />
      )}
      {ui.view === '3d' && (
        <Saidas3DOverlay selecao={selection} sobCursor={() => hover3d.current.alca} vista={() => { const r = host.current?.getBoundingClientRect(); return r && r.width > 0 ? { camera: model.current.orbit.camera, rect: r } : null; }} />
      )}
      {ui.view === '3d' && (
        <CotasEsquadria3DOverlay vista={() => { const r = host.current?.getBoundingClientRect(); return r && r.width > 0 ? { camera: model.current.orbit.camera, rect: r } : null; }} />
      )}
      <GizmoInput3D ref={gizmoInputRef} />
      <div ref={caixaRef} style={CAIXA_DE_SELECAO_STYLE} />
      <div className="labels" aria-hidden="true">
        <span ref={levelChipRef} className="dim-label" style={{ left: 0, top: 0, display: 'none' }} />
        <span ref={snap3dTipRef} data-testid="snap-3d-tip" className="dim-label" style={{ left: 0, top: 0, display: 'none' }} />
      </div>
      {ui.view === '3d' && <Progresso3D />}
      <ProgressoAbertura />
    </div>
  );
}
