import { create } from 'zustand';
import type { Discipline, FaceLayerTarget, FaceSlot, Id, LocationLine, OpeningDimRef, SubelementoCortina, WallDimRef } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { Backend, FaceHit } from '@hestia/render';
import type { ResumoSistema } from '@hestia/engine';
import { DEFAULT_DISJOIN, DEFAULT_RAMP_OPTIONS, DEFAULT_SNAP, DEFAULT_STAIR_RUN_OPTIONS, RAMP_SHAPES, STAIR_RUN_SHAPES, type DimCustomTarget, type SnapOptions, type ToolId, type ToolOptions } from '@hestia/tools';
import { safeGet, safeSet } from './storage.ts';
import { lerFormaUltima } from './formaUltima.ts';
import { guardarGravidade, lerGravidade } from './sessao.ts';
import { selectionAfterClick } from './selectionClick.ts';
import { activeViewOf, addView, type OpenView, type PlanKind } from './openViews.ts';
import type { RibbonTabId } from '../ui/ribbon/model.ts';
import { loadDock, type DockLayout } from './dockLayout.ts';
import type { TempViewVisibility } from './viewVisibility.ts';
import type { PastePreviewState } from './pasteLevels/types.ts';
import type { ProgressoImportacao } from './ifcImport.ts';
import { fmtNum, useI18n, type TextLike } from './i18n.ts';

export type ViewKind = 'plan' | '3d' | 'section' | 'sheet' | 'detalhe' | 'face' | 'render';
export type ThemePref = 'system' | 'light' | 'dark';

export type FaceStudioShape =
  | 'line'
  | 'rect'
  | 'poly-inscribed'
  | 'poly-circumscribed'
  | 'circle'
  | 'arc-3pt'
  | 'arc-center'
  | 'arc-tangent'
  | 'ellipse';

export type FaceStudioTool = 'select' | 'paintBucket' | 'shape';
export type FaceStudioSelection = { kind: 'base' } | { kind: 'region'; id: string } | { kind: 'dxf'; id: string };

export interface FaceStudioState {
  tool: FaceStudioTool;
  shape: FaceStudioShape;
  activeMaterialId: Id;
  bandWidth: number;
  asBand: boolean;
  snapGrid: boolean;
  selection: FaceStudioSelection;
}
/**
 * Tema ao abrir o app: claro, mesmo que o sistema esteja no escuro (o app não herda a preferência do Windows).
 * Quem quiser seguir o sistema ou usar o escuro escolhe no menu Arquivo; a escolha vale só para a sessão.
 */
export const DEFAULT_THEME: ThemePref = 'light';
export type DialogKind = 'wallType' | 'floorType' | 'materials' | 'levels' | 'openingType' | 'start' | 'shortcuts' | 'shortcutsConfig' | 'about' | 'schedule' | 'floorSchedule' | 'slabType' | 'slabSchedule' | 'ceilingType' | 'ceilingSchedule' | 'roofType' | 'roofSchedule' | 'stairType' | 'stairSchedule' | 'rampType' | 'guardaCorpoType' | 'massSecoes' | 'normaGuardaCorpo' | 'rampSchedule' | 'guardaCorpoSchedule' | 'openingSchedule' | 'vegetacaoSchedule' | 'vegetacaoType' | 'graphicsVisibility' | 'projections' | 'filledRegionTypes' | 'disciplineConfig' | 'lineWeights' | 'lineStyles' | 'dxfLayers' | 'sheet' | 'addView' | 'renumberSheets' | 'revision' | 'publish' | 'roomSchedule' | 'roomCategories' | 'cotasAuto' | 'dimensionFamilies' | 'tagFamilies' | 'roomLabelFamilies' | 'tagAll' | 'renumerarMarcas' | 'textFamilies' | 'spotFamilies' | 'revisionCloudFamilies' | 'northArrowFamilies' | 'terrainTypes' | 'terrainContourFamilies' | 'terrainSpotFamilies' | 'lotFamilies' | 'moveLevel' | 'levelMoveConflict' | 'gridType' | 'units' | 'dimensions' | 'hostedLoss' | 'confirmacao' | 'roofStep' | 'alerta' | 'areaMerge' | 'importCad' | 'manageCad' | 'redeDiagnostico' | 'circuitos' | 'quantitativosEletricos' | 'quantitativosHidraulicos' | 'quadroDeCargas' | 'diagramaUnifilar' | 'sistemas' | 'etiquetasMep' | 'notasProjeto' | 'tabelasDimensionamento' | 'pecasDoTipo' | 'aparelhoSanitario' | 'experimentos' | 'optionalComponents' | 'selectLevels' | 'updatePrompt' | 'salvarSemPasta' | 'externalTools' | 'collab' | 'columnType' | 'beamType' | 'footingType' | 'pileType' | 'columnSchedule' | 'beamSchedule' | 'footingSchedule' | 'massSchedule' | 'massPisos' | 'massParedes' | 'wallTilt' | null | 'pluginDialog' | 'pluginManager' | 'pluginResult' | 'pluginBatchPreview' | 'pluginSchedule' | 'importFurniture' /* SUPLEMENTOS: diálogos de suplemento */ | 'montarQuadro' | 'penSets' | 'guia' | 'stampEditor' | 'sheetTemplates' | 'sheetLayout' | 'titleData';

export interface UiState {
  tool: ToolId;
  view: ViewKind;
  levelId: Id;
  /** Vista de corte ou elevação aberta quando `view` é 'section'. */
  sectionId: Id | null;
  /** Prancha aberta quando `view` é 'sheet' (decisão 0022). */
  sheetId: Id | null;
  /** Elemento aberto na aba de desenho do detalhamento quando `view` é 'detalhe'. */
  detalheElementId: Id | null;
  /** Estúdio da face (2D) ativo quando `view` é 'face'. */
  faceView: { elementId: Id; face: FaceSlot; layer: FaceLayerTarget } | null;
  /** Modo de pintura direta de faces no 3D. */
  facePaint: { active: boolean; mode: 'paint' | 'studioPick'; materialId: Id; layerMode: 'all' | 'layer'; eraseMode: boolean; hoverHit: FaceHit | null };
  /** Estado da barra contextual e propriedades do Estúdio da Face (2D). */
  faceStudio: FaceStudioState;
  /** Planta de piso, de cobertura ou de área quando `view` é 'plan' (sessão; a cobertura liga `roofPlanMode`). */
  planKind: PlanKind;
  /** Planta de área ativa quando `planKind` é 'area'. */
  areaPlanId: Id | null;
  /** Planta de disciplina ativa (planta de piso adicional do nível, decisão 0060); null = planta padrão. Só vale com `planKind` 'floor'. */
  planViewId: Id | null;
  /** Vista 3D salva ativa (`Project.view3dViews`); null = 3D padrão. Só vale com `view` '3d'. */
  view3dViewId: Id | null;
  /** @deprecated Decisão 0063: a disciplina é a da vista. Valor de sessão antigo é ignorado e não é mais inicializado. */
  minhaDisciplina?: Discipline | null;
  /**
   * “Editar outras disciplinas” (sessão, plano de UX de 2026-11-23): libera selecionar e editar elementos de outras
   * disciplinas na vista ativa. Padrão falso; nunca vai para o projeto.
   */
  liberarEdicao: boolean;
  /** Rótulo em arraste (fantasma), compartilhado por qualquer planta. */
  tagDrag: { planId: Id; roomId: Id; at: Vec2; rotation?: number } | null;
  /** Ferramenta Alinhar ativa na prancha (sessão; decisão 0039). */
  sheetAlign: boolean;
  /** Ferramenta Mover ativa na prancha (sessão; decisão 0039). */
  sheetMove: boolean;
  /** Hide/isolate/reveal temporários por vista (sessão; não vai para o projeto). */
  viewTemp: Record<string, TempViewVisibility>;
  selection: Id[];
  /** Fluxo destacado (circuito ou disjuntor do quadro), só de sessão. */ circuitoDestaque?: Id | null; moduloDestaque?: { quadroId: Id; moduloId: Id } | null;
  /** Modo "Editar terreno" (T2): terreno em edição, ou null fora do modo. Vale só com a ferramenta `terrainEdit` ativa (ver `terrenoEdicao.ts`). */
  terrenoEdicao: { terrenoId: Id } | null;
  /**
   * Modo de edição do sistema (sessão): só a rede de `sistemaId` fica selecionável e o resto vai para meio-tom. Com
   * `adicionando`, as peças fora da rede podem ser escolhidas para entrar no sistema. Não vai para o arquivo do projeto.
   */
  edicaoSistema: { sistemaId: Id; adicionando: boolean } | null;
  /** Resumo do último "Concluir" do modo de edição do sistema, mostrado no navegador de sistemas (sessão). */
  resumoSistema: ResumoSistema | null;
  /** Mapa de corte e aterro ligado na planta (U2): corte em vermelho e aterro em azul sobre o terreno. Desligado por padrão. */
  mapaCorteAterro: boolean;
  /** Prévia do colar alinhado a vários níveis; null fora do modo de conferência. */
  pastePreview: PastePreviewState | null;
  /** Nível selecionado no 3D (a seleção de elementos fica vazia quando há um). */
  selectedLevel: Id | null;
  hover: Id | null;
  options: ToolOptions;
  theme: ThemePref;
  gpu: Backend | 'cpu' | 'pending';
  /** Tela ativa: a inicial de projetos (biblioteca em pasta) ou o editor. */
  tela: 'home' | 'editor';
  status: TextLike;
  typed: string;
  prompt: string | null;
  dialog: DialogKind;
  dialogArg: string | null;
  /** Parede em conflito destacada em amarelo na vista (decisão 0044); null = nenhuma. */
  avisoParede: Id | null;
  showGrid: boolean;
  /** Eixos X/Y/Z da origem na planta e no 3D (preferência da tela, não do projeto). */
  showOrigemEixos: boolean;
  /** Intervalo da grade de pontos (m); 0 = automático pelo zoom. Vale para o desenho e para a captura. */
  gridStep: number;
  showUnderlay: boolean;
  /** Pavimento de referência escolhido nas propriedades da vista (null = o de baixo). */
  underlayLevel: string | null;
  /** Projeção tracejada do contorno da cobertura acima do corte (opção da planta, decisão 0013 §2). */
  showRoofProjection: boolean;
  /** Paleta de propriedades e navegador de projeto abertos. */
  propsOpen: boolean;
  browserOpen: boolean;
  /** Disposição dos painéis acoplados (lado do navegador, larguras, divisória). */
  dock: DockLayout;
  tutorial: boolean;
  /** Incrementa quando a pré-visualização da ferramenta muda (força novo desenho). */
  previewTick: number;
  /** Referências de cota escolhidas na sessão (`${provedor}:${ponta}` ou `${dimKey}:${ponta}` → referência). */
  dimOverrides: Record<string, WallDimRef | OpeningDimRef>;
  /** Alvos personalizados arrastados pela alça azul das cotas temporárias (`${dimKey}` → alvo). */
  dimTargets: Record<string, DimCustomTarget>;
  /** Escolha de nova referência de uma ponta de cota permanente (Shift+clique na alça): o próximo clique na planta é o alvo. */
  dimRefPick: { dimId: string; slot: 'a' | 'b' } | null; direcaoPick: Id | null;
  /** Família que o diálogo de famílias abre selecionada (botão "Editar família…" da cota); some ao abrir. */
  dimFamilyFocus: string | null;
  tagFamilyFocus: string | null;
  /**
   * Versão do projeto em que a seleção virou cotas permanentes (botão "I"): enquanto o projeto estiver nela, as cotas
   * temporárias da seleção ficam suspensas para não se sobrepor às pretas. Some na próxima seleção ou alteração.
   */
  dimsSuspendedVersion: number | null;
  /** Cota permanente em edição de valor (duplo clique): o editor de valor lê este id e aplica `drivenEditCommands`. */
  dimEditId: string | null;
  /** Chave da cota (`TempDim.key`) com o campo de valor do overlay focado; a planta tira o texto dela enquanto o campo estiver aberto. */
  dimValorEditandoKey: string | null;
  cursor: { x: number; y: number } | null;
  snapKind: string;
  /** Gravidade (G1): o elemento novo nasce na cota do terreno proposto sob o primeiro clique. Guardada na sessão da aba. */
  gravidade: boolean;
  seen3d: boolean;
  /** Aba da faixa escolhida; 'ctx' é a aba contextual verde. */
  ribbon: RibbonTabId;
  /** Aba de antes da contextual: volta para ela quando a contextual some. */
  ribbonBack: RibbonTabId;
  /** Faixa recolhida (só as abas). Em telas baixas/estreitas o corpo da faixa sai de cena; o botão na linha alterna. */
  ribbonMin: boolean;
  /** Menu Arquivo aberto (aba Arquivo da faixa). */
  /** `fileMenuIA` abre o menu Arquivo direto em Opções ▸ Inteligência artificial (atalho do painel do chat). */
  fileMenu: boolean; fileMenuIA: boolean;
  /** Importação IFC em andamento (barra de progresso sobre a área de trabalho); null = nenhuma. */
  ifcImport: ProgressoImportacao | null;
  /**
   * Vistas abertas na barra, na ordem das abas (sessão, não vai para o projeto). A vista ativa é sempre uma delas:
   * `view`/`levelId`/`sectionId`/`sheetId` continuam sendo a fonte da vista ativa, e esta lista é sincronizada com eles.
   */
  openViews: OpenView[];
  /**
   * Subelemento da parede cortina escolhido com o Tab ou com o clique (ADR 0056, fase 2): a parede continua na seleção comum; isto é a linha, o
   * segmento ou a célula dentro dela. null = a parede inteira. Sessão, não vai para o projeto.
   */
  subElemento: SubelementoCortina | null;
  /** Ligação MEP selecionada no corte/elevação ou no 3D (M21). Sessão, não vai para o projeto. */
  ligacaoSelecionada: { componentId: Id; ligacaoId: string } | null;
}

const SNAP_KEY = 'hestia.snap';
const SNAP_FLAGS = Object.keys(DEFAULT_SNAP) as Array<keyof SnapOptions>;

/** Capturas guardadas no navegador (preferência da tela, não do projeto). Sem armazenamento ou dado inválido: padrão. */
function loadSnap(): SnapOptions {
  try {
    const raw = localStorage.getItem(SNAP_KEY);
    if (!raw) return DEFAULT_SNAP;
    const saved = JSON.parse(raw) as Partial<Record<keyof SnapOptions, unknown>>;
    const out: SnapOptions = { ...DEFAULT_SNAP };
    for (const k of SNAP_FLAGS) {
      const v = saved[k];
      if (typeof v === 'boolean') out[k] = v;
    }
    return out;
  } catch {
    return DEFAULT_SNAP;
  }
}

const GRID_STEP_KEY = 'hestia.gridStep';

/** Intervalo da grade guardado no navegador; sem armazenamento ou valor inválido: automático (0). */
function loadGridStep(): number {
  try {
    const n = Number(localStorage.getItem(GRID_STEP_KEY));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** Define o intervalo da grade (m; 0 = automático) e o guarda no navegador. */
export function setGridStep(step: number): void {
  const n = Number.isFinite(step) && step > 0 ? step : 0;
  useUi.setState({ gridStep: n });
  try {
    localStorage.setItem(GRID_STEP_KEY, String(n));
  } catch {
    // Armazenamento indisponível: o intervalo vale só nesta sessão.
  }
}

const RIBBON_MIN_KEY = 'hestia.ribbonMin';

/**
 * Faixa recolhida: guardada no navegador. Sem escolha anterior, começa recolhida em telas estreitas ou baixas
 * (celular em pé e deitado), onde os 84 px do corpo da faixa pesam na área de desenho.
 */
function loadRibbonMin(): boolean {
  const raw = safeGet(RIBBON_MIN_KEY);
  if (raw === '1' || raw === '0') return raw === '1';
  return typeof window !== 'undefined' && (window.innerWidth <= 700 || window.innerHeight <= 500);
}

/** Recolhe ou expande a faixa e guarda a escolha. */
export function setRibbonMin(v: boolean): void {
  useUi.setState({ ribbonMin: v });
  safeSet(RIBBON_MIN_KEY, v ? '1' : '0');
}

/** Leitura pontual da largura (para ações fora do React); a versão reativa é `ui/useNarrow`. */
export const telaEstreita = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches;

/** Altera capturas (em parte ou todas) e guarda no navegador para sobreviver ao recarregamento. */
export function setSnap(patch: Partial<SnapOptions>): void {
  const snap: SnapOptions = { ...(useUi.getState().options.snap ?? DEFAULT_SNAP), ...patch };
  // A grade de pontos e a captura por grade são uma chave só: o que se vê é o que se captura.
  useUi.setState((s) => ({ options: { ...s.options, snap }, ...(patch.grid === undefined ? {} : { showGrid: patch.grid }) }));
  try {
    localStorage.setItem(SNAP_KEY, JSON.stringify(snap));
  } catch {
    // Armazenamento indisponível (janela privada, dados bloqueados): a captura vale só nesta sessão.
  }
}

/** Liga/desliga a gravidade (cota inicial do elemento vinda do terreno) e guarda a escolha na sessão. */
export function toggleGravidade(): boolean {
  const next = !useUi.getState().gravidade;
  guardarGravidade(next);
  useUi.setState({ gravidade: next, status: { key: next ? 'ui_gv_status_on' : 'ui_gv_status_off' } });
  return next;
}

/** Liga/desliga o modo ortogonal global (F8): só a projeção nos eixos 0°/90° enquanto ativo. */
export function toggleOrtho(): boolean {
  const s = useUi.getState();
  const am = s.options.angleMode ?? { ortho: s.options.orthoLock, polar: false, polarIncrementDeg: 15 };
  const next = !am.ortho;
  useUi.setState({
    options: { ...s.options, orthoLock: next, angleMode: { ...am, ortho: next } },
    status: { key: next ? 'eds_ortho_on' : 'eds_ortho_off' },
  });
  return next;
}

/** Liga/desliga o rastreamento polar (F10) nos múltiplos do incremento do grupo Orto/Polar. */
export function togglePolar(): boolean {
  const s = useUi.getState();
  const am = s.options.angleMode ?? { ortho: s.options.orthoLock, polar: false, polarIncrementDeg: 15 };
  const next = !am.polar;
  const lang = useI18n.getState().lang;
  useUi.setState({
    options: { ...s.options, angleMode: { ...am, polar: next } },
    status: next
      ? { key: 'eds_polar_on', args: { deg: fmtNum(am.polarIncrementDeg, Number.isInteger(am.polarIncrementDeg) ? 0 : 1, lang) } }
      : { key: 'eds_polar_off' },
  });
  return next;
}

/** Incremento polar personalizado em graus (15, 22,5, 30, 45...); valores fora de 0–180 são recusados. */
export function setPolarIncrement(deg: number): void {
  if (!Number.isFinite(deg) || deg <= 0 || deg > 180) {
    useUi.setState({ status: { key: 'eds_polar_increment_error' } });
    return;
  }
  const s = useUi.getState();
  const am = s.options.angleMode ?? { ortho: s.options.orthoLock, polar: false, polarIncrementDeg: 15 };
  const lang = useI18n.getState().lang;
  useUi.setState({
    options: { ...s.options, angleMode: { ...am, polarIncrementDeg: deg } },
    status: { key: 'eds_polar_increment', args: { deg: fmtNum(deg, Number.isInteger(deg) ? 0 : 1, lang) } },
  });
}

/**
 * Projeção tracejada da cobertura acima do corte (decisão 0013 §2): preferência da tela, não do projeto, como a captura.
 * Guardada no navegador; sem armazenamento ou valor inválido, vale ligada (padrão).
 */
export const ROOF_PROJECTION_KEY = 'hestia.roofProjection';

/** Lê a preferência guardada. Ausente, inválida ou armazenamento indisponível: ligada. */
export function readRoofProjection(): boolean {
  return safeGet(ROOF_PROJECTION_KEY) !== 'false';
}

/** Liga ou desliga a projeção da cobertura e guarda a escolha. Sem armazenamento, vale só nesta sessão. */
export function setRoofProjection(on: boolean): void {
  useUi.setState({ showRoofProjection: on });
  safeSet(ROOF_PROJECTION_KEY, on ? 'true' : 'false');
}

/** Alterna a projeção da cobertura (alternador da faixa, aba Vista, e a caixa de Propriedades usam o mesmo estado). */
export function toggleRoofProjection(): void {
  setRoofProjection(!useUi.getState().showRoofProjection);
}

/**
 * Clique na vista 3D (sem arrasto, decisão 0016 §3): o elemento sob o cursor vai para a seleção comum (planta, árvore e
 * propriedades). `hit` null é o vazio. Com `additive` (Shift/Ctrl), entra ou sai da seleção.
 */
export function clickSelect3d(hit: Id | null, additive: boolean): void {
  const ui = useUi.getState();
  const next = selectionAfterClick(ui.selection, hit, additive);
  useUi.setState({ selection: next, selectedLevel: null });
}

/** Seleciona um nível no 3D (ou limpa); a seleção de elementos fica vazia quando há um nível. */
export function selectLevel(id: Id | null): void {
  useUi.setState({ selectedLevel: id, ...(id ? { selection: [] } : {}) });
}

/**
 * Teclas de exclusão nas vistas 3D e de corte (decisão 0016 §5): Delete e Backspace excluem a seleção por `remove`.
 * Esc não passa por aqui: segue o da planta no controlador. Devolve se a tecla foi consumida (sem seleção, nada é consumido).
 */
export function key3d(k: string, selection: readonly Id[], remove: () => void): boolean {
  if (!selection.length || !['Delete', 'Backspace'].includes(k)) return false;
  remove();
  return true;
}

export const DEFAULT_OPTIONS: ToolOptions = {
  snap: loadSnap(),
  wallTypeId: 'wt_alv14',
  locationLine: 'wallCenter' as LocationLine,
  wallHeight: 2.8,
  chain: true,
  wallShape: 'line',
  wallPolygonSides: 6,
  wallPolygonCircumscribed: false,
  wallFitTol: 0.005,
  doorTypeId: 'ot_p80',
  windowTypeId: 'ot_j120',
  openingFacingMode: 'cursor',
  openingToward: 'cursor',
  openingAnchor: 'center',
  openingClear: 0.1,
  orthoLock: false,
  angleMode: { ortho: false, polar: false, polarIncrementDeg: 15 },
  arrayCount: 3,
  arrayKind: 'linear',
  arrayAngle: 360,
  arrayAnchor: 'second',
  alignPrefer: 'faces',
  offsetDistance: 1,
  trimMode: 'canto',
  rotateCopy: false,
  mirrorCopy: true,
  offsetCopy: true,
  offsetChain: true,
  moveDisjoin: DEFAULT_DISJOIN.move,
  rotateDisjoin: DEFAULT_DISJOIN.rotate,
  mirrorDisjoin: DEFAULT_DISJOIN.mirror,
  floorTypeId: 'ft_ceram',
  floorOffset: 0,
  slabTypeId: 'ls_mac12',
  slabOffset: 0,
  slabSlopePercent: 2,
  ceilingTypeId: 'ct_gesso',
  ceilingOffset: 2.6,
  roofTypeId: 'rt_ceramica',
  roofSlope: 30,
  roofOverhang: 0.5,
  roofOffset: null,
  stair: { primitive: 'line', baseOffset: 0, topOffset: 0, height: 2.8, topLevelId: null },
  // A forma lembrada (`formaUltima`) vale no lugar do padrão do pacote: quem prefere a reta não troca a cada uso.
  stairRun: { ...DEFAULT_STAIR_RUN_OPTIONS, shape: lerFormaUltima('stairRun', STAIR_RUN_SHAPES, DEFAULT_STAIR_RUN_OPTIONS.shape) },
  ramp: { ...DEFAULT_RAMP_OPTIONS, shape: lerFormaUltima('ramp', RAMP_SHAPES, DEFAULT_RAMP_OPTIONS.shape) },
  columnMode: 'vertical',
  columnDepthMode: 'height',
  columnHeight: 2.8,
  columnBaseOffset: 0,
  columnTopOffset: 0,
  columnRotation: 0,
  beamJustify: 'center',
  beamZOffset: 0,
  footingMode: 'free',
  footingRotation: 0,
  footingHeightOffset: 0,
};

/**
 * Padrão ao abrir o projeto (decisão a confirmar): só o nível ativo fica aberto. Ver o relatório da frente D.
 * Para mudar para "todos os níveis", troque esta constante por uma lista com todas as plantas (ou calcule-a ao carregar).
 */
export const DEFAULT_OPEN_VIEWS: OpenView[] = [{ kind: 'plan', levelId: 'lv_0' }];

export const useUi = create<UiState>(() => ({
  tool: 'select',
  view: 'plan',
  levelId: 'lv_0',
  planKind: 'floor',
  areaPlanId: null,
  planViewId: null,
  view3dViewId: null,
  liberarEdicao: false,
  tagDrag: null,
  sheetAlign: false,
  sheetMove: false,
  viewTemp: {},
  sectionId: null, sheetId: null,
  detalheElementId: null, faceView: null,
  facePaint: { active: false, mode: 'paint', materialId: 'mat_tinta', layerMode: 'all', eraseMode: false, hoverHit: null },
  faceStudio: { tool: 'select', shape: 'rect', activeMaterialId: 'mat_tinta', bandWidth: 0.15, asBand: false, snapGrid: false, selection: { kind: 'base' } },
  selection: [],
  circuitoDestaque: null, moduloDestaque: null,
  terrenoEdicao: null,
  edicaoSistema: null,
  resumoSistema: null,
  mapaCorteAterro: false,
  pastePreview: null,
  selectedLevel: null,
  hover: null,
  options: DEFAULT_OPTIONS,
  theme: DEFAULT_THEME,
  gpu: 'pending',
  tela: 'home',
  status: { key: 'eds_ready' },
  typed: '',
  prompt: null,
  dialog: null,
  dialogArg: null,
  avisoParede: null,
  // Os pontos e a captura por grade são uma chave só: abrem como a captura foi deixada (`setSnap({ grid })` mantém os dois juntos).
  showGrid: loadSnap().grid,
  showOrigemEixos: safeGet('hestia.origemEixos') !== 'false',
  gridStep: loadGridStep(),
  showUnderlay: true,
  underlayLevel: null,
  showRoofProjection: readRoofProjection(),
  propsOpen: typeof window === 'undefined' || window.innerWidth > 900,
  browserOpen: typeof window === 'undefined' || window.innerWidth > 900,
  dock: loadDock(),
  tutorial: false,
  previewTick: 0,
  dimOverrides: {},
  dimTargets: {},
  dimRefPick: null, direcaoPick: null,
  dimFamilyFocus: null,
  tagFamilyFocus: null,
  dimsSuspendedVersion: null,
  dimEditId: null,
  dimValorEditandoKey: null,
  cursor: null,
  snapKind: '',
  gravidade: lerGravidade(),
  seen3d: false,
  ribbon: 'arquitetura',
  ribbonBack: 'arquitetura',
  ribbonMin: loadRibbonMin(),
  fileMenu: false, fileMenuIA: false,
  ifcImport: null,
  openViews: DEFAULT_OPEN_VIEWS.map((v) => ({ ...v })),
  subElemento: null,
  ligacaoSelecionada: null,
}));

/** Mesmos ids, na mesma ordem. */
const mesmosIds = (a: readonly Id[], b: readonly Id[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Subelemento de cortina (Tab, ADR 0056 fase 2) vale só enquanto a seleção, a ferramenta, o nível e a vista são os de quando foi escolhido. Qualquer
 * outra mudança dessas o descarta; quem escolhe o subelemento o põe depois da seleção (ver `clickSelect3d` e a ferramenta Selecionar).
 */
useUi.subscribe((s, prev) => {
  if (s.subElemento === null) return;
  if (s.tool !== prev.tool || s.levelId !== prev.levelId || s.view !== prev.view || !mesmosIds(s.selection, prev.selection)) useUi.setState({ subElemento: null });
});

/**
 * Toda vista ativa entra na lista de vistas abertas (abrir um nível já aberto só ativa, pois `addView` não duplica).
 * Assim, qualquer caminho que muda a vista (árvore, ribbon, corte, prancha, ferramenta de planta) abre a aba sem
 * precisar de cada chamador. O fechamento é feito por `closeView` (ver ViewTabs em ui/ViewTabs.tsx).
 */
/** Botão do aplicativo ("H"): o menu Arquivo fechado abre e o aberto fecha. */
export function alternaFileMenu(aberto: boolean): boolean {
  return !aberto;
}

/** Alterna o menu Arquivo pelo botão da barra de título. */
export function toggleFileMenu(): void {
  useUi.setState((s) => ({ fileMenu: alternaFileMenu(s.fileMenu) }));
}

useUi.subscribe((s, prev) => {
  if (s.view === prev.view && s.levelId === prev.levelId && s.planKind === prev.planKind && s.areaPlanId === prev.areaPlanId && s.planViewId === prev.planViewId && s.view3dViewId === prev.view3dViewId && s.sectionId === prev.sectionId && s.sheetId === prev.sheetId && s.detalheElementId === prev.detalheElementId && s.faceView === prev.faceView) return;
  const active = activeViewOf(s);
  if (!active) return;
  const next = addView(s.openViews, active);
  if (next !== s.openViews) useUi.setState({ openViews: next });
  // Em tela estreita os painéis são gavetas: trocar de vista devolve a área de desenho (sem esconder o menu de abas).
  if (telaEstreita()) {
    const cur = useUi.getState();
    if (cur.propsOpen || cur.browserOpen) useUi.setState({ propsOpen: false, browserOpen: false });
  }
});

useUi.subscribe((s, prev) => {
  if (!s.facePaint.active) return;
  if (s.view !== '3d' || (prev.facePaint.active && s.tool !== prev.tool)) {
    useUi.setState({ facePaint: { ...s.facePaint, active: false, mode: 'paint', hoverHit: null } });
  }
});

/** Escolhe, só para a sessão, a referência de uma ponta de cota (alça ou troca rápida). */
export function setDimOverride(key: string, ref: WallDimRef | OpeningDimRef): void {
  useUi.setState((s) => ({ dimOverrides: { ...s.dimOverrides, [key]: ref } }));
}

/** Grava o alvo personalizado arrastado pela alça azul de uma cota temporária (`dimKey`). */
export function setDimTarget(dimKey: string, target: DimCustomTarget): void {
  useUi.setState((s) => ({ dimTargets: { ...s.dimTargets, [dimKey]: target } }));
}

/** Remove o alvo personalizado de uma cota temporária (volta ao vizinho mais próximo). */
export function clearDimTarget(dimKey: string): void {
  useUi.setState((s) => {
    if (!(dimKey in s.dimTargets)) return s;
    const { [dimKey]: _r, ...resto } = s.dimTargets;
    return { dimTargets: resto };
  });
}

/** Remove a troca de uma ponta (volta ao padrão do projeto). */
export function clearDimOverride(key: string): void {
  useUi.setState((s) => { const { [key]: _r, ...resto } = s.dimOverrides; return { dimOverrides: resto }; });
}

/** Limpa as referências de sessão (volta ao padrão do projeto). */
export function clearDimOverrides(): void {
  const st = useUi.getState();
  if (Object.keys(st.dimOverrides).length > 0 || Object.keys(st.dimTargets).length > 0) {
    useUi.setState({ dimOverrides: {}, dimTargets: {} });
  }
}

/**
 * Suspende as cotas temporárias da seleção depois de ela virar cotas permanentes (botão "I"). A suspensão vale só
 * enquanto o projeto estiver na `version` da conversão: a próxima seleção ou alteração (inclusive o desfazer) a desfaz.
 */
export function suspendSelectionDims(version: number): void {
  useUi.setState({ dimsSuspendedVersion: version });
}

/** Devolve as cotas temporárias da seleção (fim da suspensão). */
export function clearDimsSuspension(): void {
  if (useUi.getState().dimsSuspendedVersion !== null) useUi.setState({ dimsSuspendedVersion: null });
}

// As trocas de referência permanecem gravadas na sessão ao desselecionar; só a suspensão de "I" é limpa.
useUi.subscribe((s, prev) => {
  if (s.tool === prev.tool && s.selection === prev.selection) return;
  clearDimsSuspension();
});
