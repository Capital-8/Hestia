/* eslint-disable max-lines */
import { criarTuboAPartirDaqui, iniciarTracadoComOrigem, iniciarTuboDaLigacao } from './tuboAqui.ts';
import { disciplinaParaTracar } from './disciplinaDoTraco.ts';
import { ofertarMudancaDeDisciplina } from './ofertaDisciplina.ts';
import { useSyncExternalStore } from 'react';
import { CorteProvisorio } from './sectionLevelOptimistic.ts';
import type { Vec2 } from '@hestia/geom';
import { aoMudarKernelPendente, esvaziarCacheDeJuncao, kernelPendente, cotasAutomaticas, cotasAutomaticasSubstituidas, cotasSecaoAutomaticasSubstituidas, cotasVerticaisSecao, KernelPendente, LevelResolveCache, limparCacheCorposPlaca, limparCacheCorteCorpos, limparCacheCsgCorpos, limparCacheMalhasMundo, limparCacheSecaoElementos, limparCachesDeConteudo, limparSecoesIncrementais, resolveRooms, servicoTerreno, subelementosDaCortina, temTerreno, type AutoCotaOptions, type AutoCotaSecaoOptions, type ResolvedLevel, type SectionResult } from '@hestia/engine';
import {
  ProjectStore,
  copyLinkOf, syncWholeLinkCommand,
  annotationIdsIn, projectGrids, areaPlanOf, levelDimensions, planAnnotationsOf, planViewById, areaPlansOfLevel, DEFAULT_AREA_GRAPHICS, isRoom,
  planAnnotationIds,
  levelRoomSeparators,
  planGraphicsOf,
  planViewsOf,
  sectionGraphicsOf,
  buildTemplate, comTabelaDePenas,
  criarProjetoComDados,
  type DadosNovoProjeto,
  createEmptyProject,
  migrateProject,
  serializeProject,
  newId,
  isBeam,
  isComponent,
  isSlab,
  type DirecaoArmaduraLaje,
  disciplineOfElement,
  rotuloDaDisciplina,
  sectionAnnotationsOf,
  setSectionDimensionResolver,
  type SectionAnnotations,
  type AnnotationCommand,
  type Command,
  type Id,
  type Project,
  type RoomTag,
  type SectionView,
  type TemplateId,
} from '@hestia/model';
import { annotationAt, roomTagAt, precisaAvisoNoTresD, DEFAULT_SNAP, createTool, execWithHostedLoss, idsByFilter, isStairTool, reencaixarLampadasPorTrocaDeTipo, resetWallPlacementOptions, resolveSectionAnnotations, roofStepMessage, sectionInferContext, sectionSnapIndexDoProjeto, setPasteClip, type HostedApplyResult, type PointerInfo, type SelectionFilter, type ShortcutCommand, type Tool, type ToolEnv, type ToolId, pickBeamAt, pickRefCommands, PluginTool, type PluginToolBridge, type PluginToolSpec } from '@hestia/tools';
import { podeSelecionar } from '@hestia/tools/src/visibilidade.ts';
import { ResolucaoCancelada } from '@hestia/engine/src/worker/protocolo.ts';
import { agendarNovaTentativaDoCorte, ESPERAS_CORTE_MS, guardaResultadoDoCorte, resultadoDeCorteVazio } from './corteTentativa.ts';
import type { ClienteResolucao } from '@hestia/engine/src/worker/cliente.ts';
import { encerrarClientesAvisos } from './avisosCliente.ts';
import { LIMITE_ELEMENTOS_PREAQUECER_3D } from '../ui/preparo3dOcioso.ts';
import { vperf } from './vperf.ts';
import { aquecerCorteNoWorker, emOciosidade, temParedeInclinada } from './aquecimentoCorte.ts';
import { transfer } from './transfer.ts';
import type { PastePreviewState } from './pasteLevels/types.ts';
import { consumirManterCameraDaPrevia, guardarOrigemDoColar, limparOrigemDoColar, limparPreviaPreparada, manterCameraDaPrevia, origemDoColar, prepararPrevia, previaPreparada, type OrigemDoColar } from './pastePreview.ts';
import { startCreateSimilar } from './createSimilar.ts';
import { desfazerOuRefazer } from './historyStatus.ts';
import { keptFloorType } from './typeActions.ts'; import { keptSlabType } from './slabTypeActions.ts'; import { PerimeterMode } from './perimeterMode.ts';
import { gravarAutosave } from './autosave.ts';
import { AUTOSAVE_KEY, AUTOSAVE_SALVO_KEY, safeGet, safeSet } from './storage.ts';
import { t, toolLabel, useI18n } from './i18n.ts';
import { pedirConfirmacaoHostedLoss } from './hostedLossPrompt.ts';
import { pedirConfirmacaoDegrauTelhado } from './roofStepPrompt.ts';
import { pedirAlerta } from './alertaPrompt.ts';
import { caixaDaSecaoHorizontalPilar, fitBox, levelFrameBox, liberarCenaVetorial, liberarTexturasDeMoveis, limparCacheComponentes, limparCachePlanView, limparCacheVista3d, linhasDoTerrenoNoCorte, panBy, referenceAt, roomTagLines, sectionBox, sectionFrame, sectionItems, sheetCacheStats, tagBoxModel, underlayIdOf, effectiveGridStep, zoomAt, type Viewport, pontoNaCaixaDoRotulo, pontoNaCaixaGirada, rotulosDosAmbientesNoNivel } from '@hestia/render';
import { encerrarSheetPartsWorker } from '../ui/sheet/sheetPartsWorker.ts';
import { encerrarVista3dWorker, limparCacheVista3dWorker } from '../ui/sheet/vista3dCliente.ts';
import { viewKeyOf, type ViewKeyFields } from './viewKey.ts';
import { normalizaPlanViewId, planKey, planViewIdDe, viewKey as identityKey } from './viewIdentity.ts';
import { opcoesDeEncaixeAtuais } from './encaixeComponente.ts';
import { alternarModoGizmo, tabTrocaModoGizmo } from './modoGizmo.ts';
import { clickSelect3d, key3d, setSnap, toggleOrtho, togglePolar, useUi, type UiState } from './state.ts';
import { defaultOpenViews, type PlanKind } from './openViews.ts';
import { casador, useAtalhos } from './shortcutConfig.ts'; import { clearSelectionForTool } from './toolSelection.ts';
import { pedirConfirmacao } from './confirmacaoPrompt.ts';
import { autoElevationDerive, elevationAutoBox, elevationBackToAutoCommand, elevationCommand, type PlanBox } from './elevations.ts';
import { deleteSelectionIn } from './deleteIds.ts';
import { deleteSectionAnnotationsIn, sectionAnnotationIdsIn } from './sectionHandles.ts';
import { hideSelectedCategoryInView, hideSelectionInView, limparVisibilidadeMemo, resetAllTemporary, temporaryHideSelection, temporaryIsolateSelection, temporarySelectedCategory, toggleRevealHidden, unhideAllInView, unhideSelectedCategoryInView, unhideSelectionInView, visibilityOf, ocultosDoSitio } from './viewVisibility.ts';
import { destinoDoDelete, ligarSincroniaDaEdicao } from './terrenoEdicao.ts';
import { concluirEdicaoSistema } from './edicaoSistema.ts';
import { caixaDoCorteComTerreno } from './terrenoVista.ts';
import { deleteViewAction, renameViewAction, updateViewAction } from './sectionViewActions.ts';
import { entregarArquivo } from './entregarArquivo.ts';
import { bibliotecaDoAmbiente, type Biblioteca } from './biblioteca/biblioteca.ts';
import type { PastaProjeto } from '../render/captura/pasta.ts';
import type { PastaId } from './biblioteca/tipos.ts';
import { publicarBiblioteca } from './biblioteca/aoVivo.ts';
import { capturarMiniatura3d } from './miniatura.ts';
import { abrirCopiaCasaExemplo } from './casaExemplo.ts';
import { safeFilename } from './nomeArquivo.ts';
import { avisarTamanhoDoProjeto } from './furniture/saveWarning.ts';
import { FluxoEdicao } from './fluxoEdicao.ts';
import { hiddenCreationWarning } from './profileWarning.ts';
import { CacheGeometria } from './geometryCache.ts';
import { abrirComCache, agendarGravacao, limparCacheDeGeometria, TETO_GEOMETRIA_BYTES, type PortasAbertura, type RestauradoDoCache } from './geometriaAbertura.ts';
import { clearDecodedImages } from './sheetImages.ts';
import { limparPreparoArraste } from './detalheArraste.ts';
import { atualizarVistasDetalhadasSalvas } from './pranchaComposicao.ts';
import { abrirLocalizacao, abrirLocalizacaoComNorte } from '../ui/dialogs/localizacaoAberta.ts';
import { aceitaCaractereNumerico } from './entradaNumerica.ts';
import { ligarMassa } from './massaLigacao.ts';
import { collabManager, useCollab } from '../collab/session.ts';
import { definirPreviaFerramenta, emMovimento, marcarPonteiro } from './interacaoAtiva.ts';
import { limparConferenciaIfc } from './ifcConferencia.ts';
import './curtainLineGrip.ts'; // alças da linha de grade da cortina (registra no select)
import { acharAlvoDirecaoArmadura, direcaoDoAlvoArmadura } from './direcaoArmaduraPick.ts';
import { desativarNegativaApoio, selecionarVigaNegativaApoio, useNegativaApoio, vigaNegativaNoPonto } from './negativaApoio.ts';


/**
 * Ferramentas que continuam disponíveis na planta de área: anotação e as ferramentas de área (ambiente e separador).
 * O resto (parede, porta, piso, laje, forro, telhado, escada, grade...) é do modelo e fica bloqueado nela.
 */
export const AREA_PLAN_TOOLS: readonly ToolId[] = ['select', 'measure', 'dimension', 'spotElevation', 'spotCoordinate', 'text', 'tag', 'detailLine', 'filledRegion', 'revisionCloud', 'northArrow', 'room', 'roomsep'];

/** A ferramenta pode rodar na planta de área? */
export const areaPlanToolAllowed = (id: ToolId): boolean => AREA_PLAN_TOOLS.includes(id);

/** Comandos de anotação que, na planta de área, moram em `plan.annotations` (não no nível). */
const PLAN_ANNOTATION_TYPES = new Set<Command['type']>([
  'addDimension', 'updateDimension', 'removeDimension',
  'addText', 'updateText', 'removeText',
  'addDetailLine', 'updateDetailLine', 'removeDetailLine',
  'addDetailRegion', 'updateDetailRegion', 'removeDetailRegion',
  'addTag', 'updateTag', 'removeTag',
  'addSpot', 'updateSpot', 'removeSpot',
  'addRevisionCloud', 'updateRevisionCloud', 'removeRevisionCloud',
  'addSymbol', 'updateSymbol', 'removeSymbol',
]);

const isPlanAnnotation = (c: Command): c is AnnotationCommand => PLAN_ANNOTATION_TYPES.has(c.type);

/** Id da seção ativa, quando a vista atual é corte/elevação. */
const activeSectionId = (): Id | null => {
  const st = useUi.getState();
  return st.view === 'section' ? st.sectionId : null;
};

/** Ambiente cujo rótulo está sob um ponto (mundo), com tolerância de 0,10 m além da caixa — girada quando o rótulo gira. */
function labelHit(p: Project, levelId: Id, scale: number, planId: Id | null, at: Vec2, area: boolean): { roomId: Id; at: Vec2; rotation: number; commitRotation?: number } | null {
  if (!area) {
    // Planta de piso: a caixa é exatamente a reservada pelo desenho do ambiente (com o giro de 90° em cômodo estreito).
    const rotulos = rotulosDosAmbientesNoNivel(p, levelId, scale, useI18n.getState().lang);
    for (const [roomId, r] of rotulos) if (pontoNaCaixaDoRotulo(r.caixa, at, 0.1)) return { roomId, at: r.at, rotation: r.rotation, commitRotation: r.rotation };
    return null;
  }
  const plan = planId ? areaPlanOf(p, planId) : areaPlansOfLevel(p, levelId)[0];
  const graphics = plan?.graphics ?? DEFAULT_AREA_GRAPHICS;
  const resolved = resolveRooms(p, levelId);
  for (const r of resolved) {
    const room = p.elements[r.roomId];
    if (!isRoom(room) || !r.polygon) continue;
    const tag = plan?.tags.find((t) => t.roomId === room.id);
    const labelAt = tag?.at ?? room.labelPosition ?? referenceAt(room, r);
    const draft: RoomTag = tag ?? {
      id: `auto:${room.id}`,
      planId: plan?.id ?? '',
      roomId: room.id,
      at: labelAt,
      orientation: 'horizontal',
      leader: graphics.tagDefault.leader,
      fields: [...graphics.tagDefault.fields],
      visible: true,
    };
    const box = tagBoxModel(roomTagLines(p, room, r, draft), scale);
    const rotation = room.labelRotation ?? (tag?.orientation === 'vertical' ? 90 : 0);
    if (pontoNaCaixaGirada(labelAt, box.w, box.h, rotation, at, 0.1)) return { roomId: room.id, at: labelAt, rotation, ...(room.labelRotation !== undefined ? { commitRotation: rotation } : {}) };
  }
  return null;
}

/**
 * Controlador do editor: junta projeto (histórico), ferramenta ativa, seleção e vistas.
 * A interface só lê estado e chama ações; as regras vivem aqui e nos pacotes.
 */
/** HR ganha uma ação própria (reexibir tudo), além dos comandos do perfil de atalhos. */
type VisCommand = ShortcutCommand | 'unhideAll';

/** Sequências de visibilidade que funcionam no 3D e no corte mesmo com outro perfil de atalhos. */
const VIS_SEQUENCES: Record<string, VisCommand> = {
  HH: 'temporaryHide', HC: 'temporaryCategory', HI: 'temporaryIsolate', IC: 'isolateCategory', HR: 'unhideAll',
  EH: 'hideInView', VH: 'hideCategoryInView', RH: 'revealHidden', EU: 'unhideInView', VU: 'unhideCategoryInView',
  V1: 'temporaryHide', V2: 'temporaryCategory', V3: 'temporaryIsolate', V4: 'isolateCategory', V5: 'unhideAll',
  V6: 'hideInView', V7: 'hideCategoryInView', V8: 'revealHidden', V9: 'unhideInView', V0: 'unhideCategoryInView',
};

/** Ferramentas que funcionam na vista de corte/elevação. As demais continuam exclusivas da planta. Espelho do contrato de modos (`modosFerramenta.ts`): `modosFerramenta.test.ts` confere que as duas listas são iguais. */
const SECTION_TOOLS = new Set<ToolId>(['select', 'measure', 'level', 'dimension', 'angularDimension', 'spotElevation', 'spotCoordinate', 'text', 'detailLine', 'filledRegion', 'revisionCloud', 'northArrow', 'tag', 'align', 'move', 'copy', 'tubo', 'eletroduto', 'bandeja', 'ligar', 'pecaLinha', 'component', 'door', 'window', 'beam']);

export class Editor {
  readonly store = new ProjectStore(createEmptyProject(useI18n.getState().lang));
  /** Arraste de rótulo de ambiente em andamento (mundo); vale na planta de piso e na de área. */
  private tagDrag: { planId: Id | null; roomId: Id; offset: Vec2; at: Vec2; rotation: number; commitRotation?: number; moved: boolean } | null = null;
  private suppressNextClick = false;
  /** Buffer próprio dos atalhos de visibilidade no 3D/corte (não depende do perfil configurado). */
  private visBuf = '';
  private visTimer: ReturnType<typeof setTimeout> | undefined;
  private tool: Tool;
  private viewports = new Map<Id, Viewport>();
  /** Resolução por nível: uma edição recalcula só o nível editado e os que dependem dele (ver `LevelResolveCache`). */
  private readonly levels = new LevelResolveCache();
  readonly fluxo = new FluxoEdicao({ aoMudar: () => this.bump(), exatoAssincrono: true }); // provisório na hora, exato em segundo plano (fluxoEdicao.ts)
  readonly provisorios = this.fluxo.provisorios; // a planta os desenha (ui/quadroPlanta.ts); ler aqui liga o cálculo a cada edição
  /** Modo "Criar/Editar perímetro" (perimeterMode.ts): abre-se pelas ferramentas Telhado, Piso, Laje e Forro. */
  readonly perimetro = new PerimeterMode({
    env: () => this.env,
    projeto: () => this.project,
    ativar: (t) => (t ? this.activate('perimeter', t) : this.activate('select')),
    atualizar: () => this.bump(),
    confirmarDegrauTelhado: (roof, steps) => pedirConfirmacaoDegrauTelhado(roofStepMessage(this.project, roof, steps, useI18n.getState().lang)),
  });
  /** Cache de geometria por projeto: na abertura restaura os níveis (ver `geometriaAbertura.ts`); só a abertura grava. */
  readonly portasAbertura: PortasAbertura = {
    cache: new CacheGeometria({ tetoBytes: TETO_GEOMETRIA_BYTES }),
    atual: () => this.store.project,
    lerNivel: (id) => this.fluxo.nivelPronto(id) ?? this.levels.get(this.store.project, id),
    pendente: (id) => this.fluxo.pendente(id),
    semear: (id, valor) => this.fluxo.resolucao.semear(id, valor),
  };
  /** Corte por vista: o último resultado válido (pode ser de um projeto anterior, ver `sectionOf`) e o projeto para o qual há pedido em andamento. */
  private static readonly TETO_SECTION_CACHE = 6;
  private static readonly TETO_SECTION_CACHE_BYTES = 24 * 1024 * 1024;
  private sectionCache = new Map<Id, { project: Project; value: SectionResult; geracao: number; bytes: number }>();
  private sectionCacheBytes = 0;
  private sectionPending = new Map<Id, { project: Project; geracao: number }>();
  /** Geração do kernel: muda quando o wasm fica pronto; cortes pedidos antes não entram no cache. */
  private kernelGeracao = 0;
  private corteProvisorio = new CorteProvisorio();
  private sectionClient: ClienteResolucao | null = null;
  /** Vistas de corte abertas antes de o primeiro resultado chegar: ao chegar, enquadram a vista (como se a caixa existisse na criação). */
  private sectionToFrame = new Set<Id>();
  /** Caixa pedida antes de a vista ter viewport (ex.: enquadrar um CAD ao abrir a planta dele): aplicada na criação. */
  private pendingBox: PlanBox | null = null;
  private autosaveAvisado = false;
  /** Casa-exemplo recém-aberta e sem edição: não vira "projeto não salvo" nem ocupa a cópia de recuperação de outro. */
  private exemploIntacto: Project | null = null;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  fileName = 'projeto.hestia.json';

  constructor() {
    this.tool = createTool('select', this.env);
    // Elevações automáticas acompanham o edifício no mesmo passo de desfazer da edição (ver `autoElevationDerive`).
    this.store.derive = (before, after, patches) => [
      ...reencaixarLampadasPorTrocaDeTipo(before, after, patches),
      ...autoElevationDerive(before, after, patches, newId, useI18n.getState().lang),
    ];
    // Modo Editar terreno: `terrenoEdicao` volta a null ao trocar para qualquer outra ferramenta (Esc, Concluir, outro botão).
    ligarSincroniaDaEdicao();
    // Kernel ficou pronto: os cortes calculados sem ele deixam de ser atuais (a geração muda) e as vistas abertas são
    // pedidas de novo; o último desenho fica na tela como reserva até o recálculo chegar (sem piscar vazio).
    aoMudarKernelPendente(() => {
      if (kernelPendente()) return;
      this.kernelGeracao++;
      this.bump();
    });
    this.store.subscribe(() => {
      this.pruneSelection();
      this.scheduleAutosave(); this.fluxo.atualizar(this.project, this.store.version);
      this.aquecerCorteSeInclinada();
      this.agendarPrecalculoDeVistas();
      useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    });
  }

  private corteAquecido = false;

  private precalculoTimer: ReturnType<typeof setTimeout> | null = null;
  private precalculando = false;
  private preparoEmCurso = false;
  /** Sinalizado por `aberturaProjeto.ts` para evitar duplicar pré-cálculo de cortes durante a fase 2. */
  definirPreparoEmCurso(ativo: boolean): void {
    this.preparoEmCurso = ativo;
  }
  /** Máximo de vistas calculadas em segundo plano por projeto (as primeiras da lista). */
  private static readonly MAX_PRECALCULO = 12;
  private static readonly MAX_PRECALCULO_GRANDE = 2;

  /**
   * D5: depois que o projeto assenta (600 ms sem edição) e o navegador está ocioso, o worker calcula, uma vista por vez, os cortes e elevações que ainda não estão
   * prontos para o projeto atual. Abrir a vista passa a ler o resultado do cache (o cálculo no projeto do dono leva 0,4 a 1,1 s e o pedido na hora de abrir esperava por ele).
   */
  private agendarPrecalculoDeVistas(atrasoMs = 1200): void {
    if (typeof Worker === 'undefined' || this.preparoEmCurso) return;
    if (this.precalculoTimer) clearTimeout(this.precalculoTimer);
    this.precalculoTimer = setTimeout(() => {
      this.precalculoTimer = null;
      if (emMovimento()) {
        this.agendarPrecalculoDeVistas(400);
        return;
      }
      emOciosidade(() => {
        if (emMovimento()) {
          this.agendarPrecalculoDeVistas(400);
          return;
        }
        this.precalcularProximaVista();
      });
    }, atrasoMs);
  }

  private pedidoEmAndamento(id: Id): boolean {
    const e = this.sectionPending.get(id);
    return !!e && e.project === this.project && e.geracao === this.kernelGeracao;
  }

  private precalcularProximaVista(): void {
    const p = this.project;
    const limite = Object.keys(p.elements).length > LIMITE_ELEMENTOS_PREAQUECER_3D ? Editor.MAX_PRECALCULO_GRANDE : Editor.MAX_PRECALCULO;
    const alvo = p.views.slice(0, limite).find((v) => !this.sectionFresh(v.id) && !this.pedidoEmAndamento(v.id));
    if (!alvo) { this.precalculando = false; return; }
    this.precalculando = true;
    this.sectionOf(alvo.id);
  }

  /**
   * Etapa W: compila no worker (JIT) os caminhos do corte/elevação inclinados, em ociosidade, uma vez por sessão do
   * worker; e, com vista de corte aberta, calcula-a em segundo plano. Chamado ao carregar e quando surge parede inclinada.
   */
  aquecerCorteSeInclinada(forcar = false): void {
    if (typeof Worker === 'undefined') return;
    if (!this.corteAquecido && (forcar || temParedeInclinada(this.project))) {
      this.corteAquecido = true;
      this.sectionClient ??= this.fluxo.resolucao.clienteResolucao;
      void aquecerCorteNoWorker(this.sectionClient, undefined, () => {
        const st = useUi.getState();
        if (st.view === 'section' && st.sectionId) this.sectionOf(st.sectionId);
      });
    }
  }

  // ---------- ambiente entregue às ferramentas ----------
  private env: ToolEnv = {
    project: () => this.store.project,
    levelId: () => useUi.getState().levelId,
    isSectionView: () => { const st = useUi.getState(); return st.view === 'section' && !!st.sectionId; },
    is3dView: () => useUi.getState().view === '3d',
    section: () => {
      const st = useUi.getState();
      if (st.view !== 'section' || !st.sectionId) return null;
      const view = this.project.views.find((v) => v.id === st.sectionId);
      const result = view ? this.sectionOf(view.id) : null;
      if (!view || !result) return null;
      return {
        id: view.id,
        annotations: () => sectionAnnotationsOf(this.project.views.find((v) => v.id === view.id)),
        setAnnotations: (annotations) => this.exec({ type: 'setSectionAnnotations', sectionId: view.id, annotations }),
        inferContext: (extra) => sectionInferContext(result, this.project, st.levelId, 1 / (this.viewport()?.zoom ?? 60), effectiveGridStep(this.viewport()?.zoom ?? 60, st.gridStep), {
          line: { a: view.a, b: view.b, depth: view.depth },
          snap: st.options.snap,
          // Hide in View da vista: o que está oculto não pode virar alvo de captura (grades incluídas).
          hidden: visibilityOf(this.project, st).hidden,
          // Linhas de detalhe do corte ativo como alvo de captura (mesma referência enquanto as anotações não mudam).
          detailLines: sectionAnnotationsOf(this.project.views.find((v) => v.id === view.id)).detailLines,
          ...extra,
        }),
        result: () => result,
        line: { a: view.a, b: view.b, depth: view.depth },
        elevation: view.kind === 'elevation',
        hidden: () => visibilityOf(this.project, useUi.getState()).hidden,
      };
    },
    // Contrato do ToolEnv (subagente de modelo): as ferramentas de anotação gravam com `planId` quando há planta de área.
    areaPlanId: () => this.areaPlanIdNow(),
    // Planta de disciplina (0060): só a de piso com `planViewId` válido; `viewPlanId(env)` o prefere ao da planta de área.
    planViewId: () => this.planViewIdNow(),
    hiddenInView: () => this.ocultosDaPlanta(),
    halftoneInView: () => this.meioTomDaPlanta(),
    bloqueados: () => this.bloqueadosDaVista(),
    mensagemBloqueado: (id) => this.mensagemBloqueado(id),
    abrirTracado: (id) => { queueMicrotask(() => { criarTuboAPartirDaqui(this, [id]); }); },
    iniciarTracadoEm: (origem) => { queueMicrotask(() => { iniciarTracadoComOrigem(this, origem); }); },
    iniciarTuboDaLigacao: (id, ligacaoId, destino) => { queueMicrotask(() => { iniciarTuboDaLigacao(this, id, ligacaoId, destino); }); },
    underlayLevelId: () => { const st = useUi.getState(); return underlayIdOf(this.store.project, st.levelId, st.showUnderlay, st.underlayLevel); },
    selection: () => useUi.getState().selection,
    setSelection: (ids) => useUi.setState({ selection: ids, ...(ids.length ? { selectedLevel: null } : {}) }),
    // Subelementos da cortina (fase 2): só na planta e na 3D; no corte e na prancha a parede é só a parede.
    subelementos: (wallId) => (useUi.getState().view === 'plan' || useUi.getState().view === '3d' ? subelementosDaCortina(this.store.project, wallId) : null),
    subelemento: () => useUi.getState().subElemento,
    setSubelemento: (sub) => useUi.setState({ subElemento: sub }),
    // Porta/janela na cortina: a pergunta de fundir células vizinhas abre o diálogo de confirmação e resolve com a escolha.
    confirm: (message) => pedirConfirmacao(message),
    exec: (c) => this.exec(c),
    transaction: (l, fn, session) => this.avisandoOculto(() => this.store.transaction(l, fn, session)),
    metersPerPixel: () => 1 / (this.viewport()?.zoom ?? 60),
    // Gravidade (G1): a cota do terreno proposto vem do serviço do kernel; sem botão ligado, null.
    cotaDoTerreno: (x, y) => (useUi.getState().gravidade ? servicoTerreno().cotaDoTerreno(this.store.project, [{ x, y }], 1)?.[0]?.z ?? null : null),
    opcoesEncaixe: (alt) => opcoesDeEncaixeAtuais(alt),
    viewScale: () => this.viewScale(),
    gridStep: () => effectiveGridStep(this.viewport()?.zoom ?? 60, useUi.getState().gridStep),
    say: (m) => { if (useUi.getState().status !== m) useUi.setState({ status: m }); }, lang: () => useI18n.getState().lang, confirmHostedLoss: (losses, message) => pedirConfirmacaoHostedLoss(losses, message),
    alert: (m, ids) => pedirAlerta(m, ids),
    done: () => this.setTool('select'),
    trocarFerramenta: (id) => this.setTool(id),
    openView: (id) => this.openSection(id),
    // "Definir norte na planta": o diálogo Localização reabre preenchido (ou sem mudança no Esc); nada é gravado aqui.
    definirNorteNaPlanta: (anguloGraus) => abrirLocalizacaoComNorte(anguloGraus),
    cancelarDefinirNorte: () => abrirLocalizacao(),
    options: () => useUi.getState().options, setOptions: (patch) => useUi.setState({ options: { ...useUi.getState().options, ...patch } }),
  };

  get project(): Project { return this.store.project; }

  /** Planta de área ativa (só quando a vista atual é a planta de área), ou null. */
  private areaPlanIdNow(): Id | null {
    const st = useUi.getState();
    return st.view === 'plan' && st.planKind === 'area' ? st.areaPlanId : null;
  }

  /** Planta de disciplina ativa (só a planta de piso com `planViewId` existente no nível), ou null. */
  private planViewIdNow(): Id | null {
    const st = useUi.getState();
    const id = planViewIdDe(st);
    return id ? normalizaPlanViewId(this.project, st.levelId, st.planKind, id) : null;
  }

  /**
   * Planta dona das anotações da vista de planta ativa: a de disciplina ou a de área (nunca as duas: a de disciplina só
   * existe na planta de piso); null = planta padrão, cujas anotações moram no nível. Único ponto que decide o `planId`
   * das anotações. A planta de ÁREA continua pedindo `areaPlanIdNow` onde a regra é só dela (somente leitura, perfil,
   * etiquetas de ambiente e o aviso R1).
   */
  plantaDonaDasAnotacoes(): Id | null {
    return this.planViewIdNow() ?? this.areaPlanIdNow();
  }

  /**
   * Escala de impressão (1:N) da vista ativa: a da planta de área, a do nível ou a do corte/elevação. É a escala que
   * converte mm de papel em metros de desenho — a mesma na tela, na prancha e no DXF.
   */
  viewScale(f?: ViewKeyFields & { sectionId: Id | null }): number {
    const st = f ?? useUi.getState();
    if (st.view === 'section') {
      const s = sectionGraphicsOf(this.project).scale;
      return Number.isFinite(s) && s > 0 ? s : 100;
    }
    if (st.view === 'plan' && st.planKind === 'area' && st.areaPlanId) {
      const s = areaPlanOf(this.project, st.areaPlanId)?.scale;
      if (s !== undefined && Number.isFinite(s) && s > 0) return s;
    }
    const s = planGraphicsOf(this.project, st.levelId, planViewIdDe(st)).scale;
    return Number.isFinite(s) && s > 0 ? s : 100;
  }

  /**
   * Roteia um comando: na planta de área, as anotações recebem `planId` e o modelo as guarda em `plan.annotations`
   * (não no nível). As ferramentas já mandam `planId`; o preenchimento aqui é a rede de segurança para comandos
   * antigos e para o modo de compatibilidade sem o contrato novo.
   */
  private exec(c: Command): void {
    this.avisandoOculto(() => this.exec1(c));
  }

  /** Comando vindo de um gesto da vista (alças, por exemplo): passa pelo mesmo aviso/fluxo das ferramentas. */
  applyCommand(c: Command): void {
    this.exec(c);
  }

  /** Política R1: criar na planta de área algo que o perfil oculta não bloqueia a ferramenta, mas avisa na barra de status. */
  private avisandoOculto(run: () => void): void {
    const planId = this.areaPlanIdNow();
    if (!planId) { run(); return; }
    const antes = this.store.project;
    run();
    const aviso = hiddenCreationWarning(antes, this.store.project, planId);
    if (aviso) useUi.setState({ status: aviso });
  }

  private exec1(c: Command): void {
    // Anotação criada/editada com uma vista de corte aberta mora na vista (SectionView.annotations), pelo MESMO comando
    // por item da planta. Rede de segurança para comandos antigos/sem `sectionId` explícito.
    const sectionId = activeSectionId();
    if (sectionId && isPlanAnnotation(c) && (!('sectionId' in c) || c.sectionId === undefined)) {
      this.store.exec({ ...c, sectionId } as AnnotationCommand);
      return;
    }
    const planId = this.plantaDonaDasAnotacoes();
    if (planId && isPlanAnnotation(c) && (!('planId' in c) || c.planId === undefined)) {
      this.store.exec({ ...c, planId } as AnnotationCommand);
      return;
    }
    this.store.exec(c);
  }

  // ---------- vistas ----------
  /** Chave do viewport: cada planta tem o seu (a de cobertura tem outro, do mesmo nível); cada corte ou elevação tem o próprio. */
  private viewKey(f?: ViewKeyFields): Id { return viewKeyOf(f ?? useUi.getState()); }

  /** Câmera 2D da vista (sem `f`: a vista ativa do app; com `f`: a vista dada, ex.: a de um painel que acabou de sair de cena). */
  viewport(f?: ViewKeyFields): Viewport | null {
    return this.viewports.get(this.viewKey(f)) ?? null;
  }

  setViewport(v: Viewport, f?: ViewKeyFields): void {
    this.viewports.set(this.viewKey(f), v);
    useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
  }

  /** Atualiza a câmera 2D sem disparar `previewTick` global (a vista agenda o próprio rAF). */
  setViewportDireto(v: Viewport, f?: ViewKeyFields): void {
    this.viewports.set(this.viewKey(f), v);
  }

  /**
   * Ocultos da planta para a seleção e a captura: os da vista (`visibilityOf`: vista, Hide in View e temporário) mais o terreno, a região e o lote ocultos pela categoria `site` ou `lot` ou pelo
   * Hide in View (`ocultosDoSitio`). Vale para a ferramenta ativa: oculto não é selecionável nem dá snap.
   */
  ocultosDaPlanta(): ReadonlySet<Id> {
    const p = this.store.project;
    const st = useUi.getState();
    const daVista = visibilityOf(p, st).hidden;
    return ocultosDoSitio(p, daVista, planGraphicsOf(p, st.levelId, planViewIdDe(st)), () => daVista);
  }

  /**
   * Meio-tom da planta ativa (tom `halftone` da disciplina do elemento). Vale para captura e cota, mas não para
   * seleção por clique/caixa (decisão 0060 §4.1); a seleção por 3D e pela árvore não depende da planta.
   */
  meioTomDaPlanta(): ReadonlySet<Id> {
    return visibilityOf(this.store.project, useUi.getState()).halftone;
  }

  /** Elementos bloqueados por disciplina na vista ativa (visíveis, mas fora da edição sem “Liberar edição”). */
  bloqueadosDaVista(): ReadonlySet<Id> {
    return visibilityOf(this.store.project, useUi.getState()).bloqueados;
  }

  /** O elemento está bloqueado na vista ativa? */
  bloqueadoNaVista(id: Id): boolean {
    return this.bloqueadosDaVista().has(id);
  }

  /** “Pertence a <disciplina>; troque a disciplina da vista ou libere a edição.”, no idioma da interface. */
  mensagemBloqueado(id: Id): string | null {
    const p = this.store.project;
    const el = p.elements[id];
    if (!el) return null;
    const lang = useI18n.getState().lang;
    const dono = disciplineOfElement(el, p);
    const disciplina = dono === 'geral' ? t(lang, 'cvn_catgrp_general') : rotuloDaDisciplina(p, lang, dono);
    const msg = t(lang, 'eds_msg_blocked_discipline', { disciplina });
    // Ficha M61: o aviso vem com o botão "Mudar para <disciplina>" na barra (a troca mantém este elemento na seleção).
    if (dono !== 'geral') ofertarMudancaDeDisciplina(dono, msg, [id], p);
    return msg;
  }

  /** Avisa na barra que o elemento clicado pertence a outra disciplina. */
  avisarBloqueado(id: Id): void {
    const msg = this.mensagemBloqueado(id);
    if (msg) useUi.setState({ status: msg });
  }

  /**
   * Clique de seleção nas vistas 3D e de corte (e no menu de contexto): o bloqueado por disciplina não entra na seleção;
   * a barra diz a quem pertence. A planta passa pela ferramenta Selecionar, que usa o mesmo conjunto.
   */
  selecionarNaVista(id: Id | null, additive: boolean): void {
    if (id && this.bloqueadoNaVista(id)) { this.avisarBloqueado(id); return; }
    clickSelect3d(id, additive);
  }

  /** Caixa do corte para enquadrar: a do `SectionResult` ampliada na vertical pela faixa de cota do terreno visível (o terreno vem do kernel, fora do `SectionResult`). */
  private caixaDoCorte(r: SectionResult): PlanBox {
    const p = this.project;
    const caixa = sectionBox(r);
    return temTerreno(p) ? caixaDoCorteComTerreno(caixa, linhasDoTerrenoNoCorte(p, r, visibilityOf(p, useUi.getState()).hidden)) : caixa;
  }

  /** Caixa para enquadrar a vista atual: o nível na planta, o corte na vista de corte. */
  frameBox(f?: ViewKeyFields & { sectionId: Id | null }): PlanBox | null {
    const st = f ?? useUi.getState();
    if (st.view === 'section') {
      const view = st.sectionId ? this.project.views.find((v) => v.id === st.sectionId) : undefined;
      if (view?.kind === 'columnSection' && view.columnId) {
        return caixaDaSecaoHorizontalPilar(this.project, view.columnId, { ...(view.cutOffsetM !== undefined ? { cutOffsetM: view.cutOffsetM } : {}) });
      }
      const r = this.sectionOf(st.sectionId);
      return r ? this.caixaDoCorte(r) : null;
    }
    return levelFrameBox(this.project, st.levelId);
  }

  ensureViewport(width: number, height: number): Viewport {
    const id = this.viewKey();
    const cur = this.viewports.get(id);
    if (cur && cur.width === width && cur.height === height) return cur;
    const base: Viewport = cur ?? { cx: 5, cy: 3.5, zoom: 60, width, height };
    const v = { ...base, width, height };
    if (!cur) {
      const box = this.frameBox();
      if (box) Object.assign(v, fitBox(v, box));
      else if (id.startsWith('section:') && !this.sectionFresh(id.slice(8))) this.sectionToFrame.add(id.slice(8));
    }
    if (!cur && this.pendingBox) {
      Object.assign(v, fitBox(v, this.pendingBox));
      this.pendingBox = null;
    }
    this.viewports.set(id, v);
    return v;
  }

  /**
   * Enquadra a vista atual numa caixa (m). Sem viewport ainda (a vista acabou de ser aberta e o canvas vai montar),
   * guarda a caixa para `ensureViewport` aplicar na criação.
   */
  zoomToBox(box: PlanBox | null): void {
    if (!box) return;
    const v = this.viewport();
    if (!v) {
      this.pendingBox = box;
      return;
    }
    this.setViewport(fitBox(v, box));
  }

  zoomExtents(): void {
    const v = this.viewport();
    if (!v) return;
    const box = this.frameBox();
    this.setViewport(box ? fitBox(v, box) : { ...v, cx: 5, cy: 3.5, zoom: 60 });
  }

  /**
   * Corte de uma vista. Nunca calcula na thread da tela: devolve na hora o resultado do projeto atual, se já existe; senão
   * o último resultado válido (de um projeto anterior, que continua na tela) e pede o novo em segundo plano (worker, com as
   * partes por pavimento reaproveitadas, ver `SecaoIncremental`). Quando o novo chega, publica e redesenha. Na primeira
   * abertura, sem resultado anterior, devolve `null` até o cálculo terminar.
   */
  sectionOf(id: Id | null): SectionResult | null {
    if (!id) return null;
    const view = this.project.views.find((x) => x.id === id);
    if (!view) return null;
    const hit = this.sectionCache.get(id);
    if (hit && hit.project === this.project && hit.geracao === this.kernelGeracao) return hit.value;
    this.requestSection(id);
    // Sem piscar: enquanto o recálculo da nova geração (kernel pronto) ou do projeto novo não chega, o último
    // resultado do projeto atual continua na tela; noutro projeto, a cota nova do nível já aparece (ver `CorteProvisorio`).
    if (hit && hit.project === this.project) return hit.value;
    return hit ? this.corteProvisorio.de(hit.value, hit.project, this.project) : null;
  }

  /** Último corte calculado da vista (do projeto atual ou de um anterior), sem pedir cálculo. */
  sectionLast(id: Id): SectionResult | null {
    return this.sectionCache.get(id)?.value ?? null;
  }

  /** O corte desta vista está calculado para o projeto atual e a geração atual do kernel? (falso enquanto a tela mostra o resultado anterior ou nada) */
  sectionFresh(id: Id | null): boolean {
    if (!id) return false;
    const hit = this.sectionCache.get(id);
    return !!hit && hit.project === this.project && hit.geracao === this.kernelGeracao;
  }

  /** Corte pronto para o projeto atual (espera o cálculo em segundo plano). Para testes e fluxos que precisam do resultado exato. */
  async sectionReady(id: Id): Promise<SectionResult | null> {
    for (let i = 0; i < 1000 && !this.sectionFresh(id); i++) {
      if (!this.project.views.some((x) => x.id === id)) return null;
      this.sectionOf(id);
      await new Promise((r) => setTimeout(r, 20));
    }
    return this.sectionCache.get(id)?.value ?? null;
  }

  private requestSection(id: Id, tentativa = 0): void {
    const project = this.project;
    const geracao = this.kernelGeracao;
    const atual = this.sectionPending.get(id);
    if (atual && atual.project === project && atual.geracao === geracao) return;
    const pedido = { project, geracao };
    this.sectionPending.set(id, pedido);
    this.sectionClient ??= this.fluxo.resolucao.clienteResolucao;
    const version = this.store.version;
    const kernelProntoNoPedido = !kernelPendente();
    const encerrarPedido = (): void => {
      if (this.sectionPending.get(id) === pedido) this.sectionPending.delete(id);
    };
    void this.sectionClient.resolver('corte', id, project, version).then(
      (value) => {
        encerrarPedido();
        const kernelPronto = kernelProntoNoPedido && !kernelPendente();
        // Resultado nulo, vazio antes do kernel pronto ou de geração antiga não entra no cache; com geração antiga ou
        // nulo a vista é redesenhada para pedir de novo, e vazio com kernel ainda pendente espera o aviso dele.
        if (!guardaResultadoDoCorte(value, geracao, this.kernelGeracao, kernelPronto)) {
          if (geracao !== this.kernelGeracao || !resultadoDeCorteVazio(value)) this.bump();
          return;
        }
        vperf?.mark('cache');
        const prevSec = this.sectionCache.get(id);
        if (prevSec) {
          this.sectionCacheBytes -= prevSec.bytes;
          this.sectionCache.delete(id);
        }
        const sr = value as SectionResult;
        const secBytes = (sr.cut?.length ?? 0) * 128 + (sr.beyond?.length ?? 0) * 128 + (sr.openings?.length ?? 0) * 256 + (sr.silhouette?.length ?? 0) * 64;
        this.sectionCache.set(id, { project, value: sr, geracao, bytes: secBytes });
        this.sectionCacheBytes += secBytes;
        while (this.sectionCache.size > Editor.TETO_SECTION_CACHE || (this.sectionCache.size > 1 && this.sectionCacheBytes > Editor.TETO_SECTION_CACHE_BYTES)) {
          const oldest = this.sectionCache.keys().next().value;
          if (oldest === undefined) break;
          const rem = this.sectionCache.get(oldest);
          if (rem) this.sectionCacheBytes -= rem.bytes;
          this.sectionCache.delete(oldest);
        }
        if (this.sectionToFrame.delete(id)) {
          const key = identityKey({ kind: 'section', viewId: id });
          const vp = this.viewports.get(key);
          const box = this.caixaDoCorte(value as SectionResult);
          if (vp && box) this.viewports.set(key, fitBox(vp, box));
        }
        // A prévia da ferramenta foi calculada com o corte anterior: relê a vista no mesmo ponteiro antes de desenhar,
        // senão a linha tracejada/halo fica presa na geometria antiga até o próximo movimento do mouse.
        const st = useUi.getState();
        if (st.view === 'section' && st.sectionId === id) this.tool.refreshPreviewAtPointer?.();
        this.bump();
        if (this.precalculando) emOciosidade(() => this.precalcularProximaVista());
      },
      (e: unknown) => {
        encerrarPedido();
        if (e instanceof ResolucaoCancelada) {
          if (this.precalculando) this.agendarPrecalculoDeVistas();
          return;
        }
        // Falha (ex.: o kernel/geometria ainda não estavam prontos no worker): sem nova tentativa a vista ficava vazia
        // até a próxima edição. Tenta de novo com espera crescente ou quando o kernel avisar; depois desiste e loga.
        if (tentativa >= ESPERAS_CORTE_MS.length) { console.error('corte', e); return; }
        agendarNovaTentativaDoCorte(
          tentativa,
          () => {
            if (this.project !== project || !this.project.views.some((x) => x.id === id)) return;
            if (this.sectionFresh(id)) return;
            this.requestSection(id, tentativa + 1);
          },
          aoMudarKernelPendente,
        );
      },
    );
  }

  zoomWheel(screen: { x: number; y: number }, deltaY: number): void { const v = this.viewport(); if (v) this.setViewport(zoomAt(v, screen, Math.exp(-deltaY * 0.0015))); }
  zoomWheelDireto(screen: { x: number; y: number }, deltaY: number): boolean { const v = this.viewport(); if (!v) return false; this.setViewportDireto(zoomAt(v, screen, Math.exp(-deltaY * 0.0015))); return true; }

  pan(dx: number, dy: number): void { const v = this.viewport(); if (v) this.setViewport(panBy(v, dx, dy)); }
  panDireto(dx: number, dy: number): boolean { const v = this.viewport(); if (!v) return false; this.setViewportDireto(panBy(v, dx, dy)); return true; }

  resolved(levelId: Id, exigirExato = true): ResolvedLevel { return this.fluxo.resolvido(levelId, () => this.levels.get(this.project, levelId), levelId === useUi.getState().levelId, exigirExato); }

  /** Resolução do nível já pronta em segundo plano (ou do cache de geometria), sem calcular. Para a montagem da 3D. */
  resolucaoPronta(levelId: Id): ResolvedLevel | null { return this.fluxo.nivelPronto(levelId); }

  /** Sobe a cada carga de projeto (novo ou aberto): quem guarda estado derivado do projeto anterior o descarta. */
  geracaoDoProjeto = 0;

  private readonly ouvintesDaIdentidade = new Set<() => void>();

  /** Avisa quando o projeto aberto muda de identidade (carga, abrir/salvar numa pasta). Quem guarda dados POR projeto (o chat). */
  assinarIdentidade(ouvinte: () => void): () => void {
    this.ouvintesDaIdentidade.add(ouvinte);
    return () => {
      this.ouvintesDaIdentidade.delete(ouvinte);
    };
  }

  private avisarIdentidade(): void {
    for (const ouvinte of [...this.ouvintesDaIdentidade]) ouvinte();
  }

  /** Pasta do projeto aberto na biblioteca. `null`: arquivo avulso, projeto novo ou ambiente sem pastas. */
  private pastaDaBiblioteca: string | null = null;

  /**
   * Local fora da pasta raiz onde o projeto foi gravado com "Salvar como…" (`null`: o projeto está na raiz da biblioteca).
   * Enquanto houver um, as gravações vão SÓ para lá (dentro dele, na subpasta `pastaDaBiblioteca`); a cópia antiga da
   * raiz fica como estava e o projeto não é indexado na tela inicial. Vale só nesta sessão.
   */
  private localExterno: PastaId | null = null;

  /** Pasta do projeto na biblioteca (a tela inicial e o título mostram isto), ou `null` (também quando está fora da raiz). */
  get pastaNaBiblioteca(): string | null {
    return this.localExterno ? null : this.pastaDaBiblioteca;
  }

  /**
   * W35b: raiz + pasta do projeto aberto para a galeria de render. Só no desktop (a raiz é um
   * caminho real); no navegador a pasta é um id da File System Access API e o render do disco não
   * existe. Projeto ainda não salvo devolve `null` (a captura usa o fallback de Documentos).
   */
  pastaDoProjetoParaRender(): PastaProjeto | null {
    if (!this.pastaDaBiblioteca) return null;
    const biblioteca = bibliotecaDoAmbiente();
    if (!biblioteca || biblioteca.estado.origem !== 'desktop') return null;
    const raiz = this.localExterno ?? biblioteca.estado.raiz;
    if (!raiz) return null;
    return { raiz, pasta: this.pastaDaBiblioteca };
  }

  /** Libera os caches de um nível (viewport da planta e resolução). Chamado ao fechar uma aba de planta. */
  releaseLevel(levelId: Id): void {
    this.viewports.delete(planKey(levelId));
    for (const pv of this.project.planViews ?? []) if (pv.levelId === levelId) this.viewports.delete(planKey(levelId, pv.id));
    this.levels.release(levelId); this.fluxo.liberar(levelId);
  }

  // ---------- ferramentas ----------
  get activeTool(): Tool { return this.tool; }
  /** Ambiente das ferramentas, para gestos da vista que aplicam um plano pronto. */
  get ambiente(): ToolEnv { return this.env; }

  /** Aplica comandos pela mesma regra das aberturas hospedadas usada pelas ferramentas (cotas temporárias). */
  applyCommands(label: string, commands: readonly Command[]): HostedApplyResult { return execWithHostedLoss(this.env, label, commands); }

  /** Grava a feição clicada como nova referência da ponta da cota (ver `pickRefCommands`). */
  private escolherReferenciaCota(pick: { dimId: string; slot: 'a' | 'b' }, info: PointerInfo): void {
    const r = pickRefCommands(this.project, useUi.getState().levelId, pick.dimId, pick.slot, info.raw, this.env.metersPerPixel() * 12, useI18n.getState().lang);
    if ('error' in r) { useUi.setState({ status: r.error }); return; }
    const applied = this.applyCommands('eds_undo_dim_ref', r.commands);
    useUi.setState({ dimRefPick: null, status: applied.status === 'cancelled' ? '' : { key: 'eds_msg_dim_ref_changed' } });
  }

  /** Realce da armadura negativa: só vigas elegíveis, pela consulta espacial em cache (sem recalcular armadura). */
  private hoverNegativaApoio(info: PointerInfo): void {
    const ui = useUi.getState();
    if (ui.view !== 'plan') return;
    const id = vigaNegativaNoPonto(this.project, ui.levelId, info.raw, this.env.metersPerPixel());
    if (useUi.getState().hover !== id) useUi.setState({ hover: id });
  }

  /** Clique na escolha da armadura negativa: planta e 3D entram pela mesma seleção de viga. */
  private clicarNegativaApoio(info: PointerInfo): void {
    const project = this.project;
    const ui = useUi.getState();
    const mpp = this.env.metersPerPixel();
    let beamId: Id | null = null;
    if (ui.view === '3d' && info.hit3d && isBeam(project.elements[info.hit3d])) {
      beamId = info.hit3d;
    } else {
      beamId = vigaNegativaNoPonto(project, ui.levelId, info.raw, mpp) ?? pickBeamAt(project, ui.levelId, info.raw, mpp);
    }
    if (!beamId) {
      useUi.setState({ status: { key: 'neg_msg_sem_alvo' } });
      return;
    }
    selecionarVigaNegativaApoio(project, beamId, info.shift);
  }

  /** Programa a escolha da borda ou viga da direção da armadura no próximo clique do desenho. */
  private escolherDirecaoArmadura(slabId: Id, info: PointerInfo): void {
    const ui = useUi.getState();
    const project = this.project;
    const slab = project.elements[slabId];
    if (!isSlab(slab)) {
      useUi.setState({ direcaoPick: null, status: '' });
      return;
    }
    let direcao: DirecaoArmaduraLaje | null = null;
    if (ui.view === '3d' && info.hit3d && isBeam(project.elements[info.hit3d])) {
      direcao = direcaoDoAlvoArmadura(project, slabId, { tipo: 'viga', vigaId: info.hit3d });
    } else {
      const alvo = acharAlvoDirecaoArmadura(project, slabId, info.raw, Math.max(this.env.metersPerPixel() * 12, 0.02));
      if (alvo) direcao = direcaoDoAlvoArmadura(project, slabId, alvo);
    }
    if (!direcao) {
      useUi.setState({ status: { key: 'prd_msg_dir_escolhendo' } });
      return;
    }
    const applied = this.applyCommands(t(useI18n.getState().lang, 'prd_undo_change_dir_armadura'), [{ type: 'updateElements', ids: [slabId], patch: { direcaoArmadura: direcao } }]);
    useUi.setState({ direcaoPick: null, status: applied.status === 'cancelled' ? '' : { key: 'prd_msg_dir_aplicada' } });
  }

  /** Zera a sequência de visibilidade em andamento (troca de vista/projeto). */
  private limparVisibilidadeBuffer(): void {
    this.visBuf = '';
    if (this.visTimer !== undefined) {
      clearTimeout(this.visTimer);
      this.visTimer = undefined;
    }
  }

  /**
   * Atalhos de visibilidade no 3D/corte com buffer próprio. Eles não passam pelo perfil (o perfil simples usa `H`
   * para reancorar, então `HH` não existiria nele); as sequências do Revit e as do perfil simples são aceitas aqui.
   * Devolve `null` quando a tecla não pertence a nenhuma sequência.
   */
  private atalhoVisibilidadeDaVista(k: string, e: KeyboardEvent): boolean | null {
    // Se o casador já está no meio de uma ferramenta (ME, DI, MV...), a tecla pertence a ela.
    if (casador.pendente) return null;
    if (e.altKey || useUi.getState().typed || this.tool.freeText) return null;
    if (!/^[A-Za-z0-9]$/.test(k)) {
      this.limparVisibilidadeBuffer();
      return null;
    }
    const tentativa = this.visBuf + k.toUpperCase();
    const exato = VIS_SEQUENCES[tentativa];
    if (exato) {
      this.limparVisibilidadeBuffer();
      return this.executaComandoDeVisibilidade(exato);
    }
    if (Object.keys(VIS_SEQUENCES).some((seq) => seq.startsWith(tentativa))) {
      this.visBuf = tentativa;
      if (this.visTimer !== undefined) clearTimeout(this.visTimer);
      this.visTimer = setTimeout(() => {
        this.visTimer = undefined;
        this.visBuf = '';
        const atual = useUi.getState().status;
        if (typeof atual !== 'string' && atual.key === 'eds_msg_shortcut_buffer' && atual.args?.seq === tentativa) useUi.setState({ status: '' });
      }, 2000);
      useUi.setState({ status: { key: 'eds_msg_shortcut_buffer', args: { seq: tentativa } } });
      return true;
    }
    this.limparVisibilidadeBuffer();
    return null;
  }

  /** Executa um atalho de visibilidade; falso quando o comando é de ferramenta (o chamador decide). */
  private executaComandoDeVisibilidade(cmd: VisCommand): boolean {
    switch (cmd) {
      case 'temporaryHide': temporaryHideSelection(); return true;
      case 'temporaryCategory': temporarySelectedCategory(false); return true;
      case 'temporaryIsolate': temporaryIsolateSelection(); return true;
      case 'isolateCategory': temporarySelectedCategory(true); return true;
      // HR (perfil ou sequência própria) reexibe tudo na vista: Hide in View + temporário, num passo de desfazer.
      case 'resetTemporary': unhideAllInView(); return true;
      case 'unhideAll': unhideAllInView(); return true;
      case 'hideInView': hideSelectionInView(); return true;
      case 'hideCategoryInView': hideSelectedCategoryInView(); return true;
      case 'revealHidden': toggleRevealHidden(); return true;
      case 'unhideInView': unhideSelectionInView(); return true;
      case 'unhideCategoryInView': unhideSelectedCategoryInView(); return true;
      default: return false;
    }
  }

  /**
   * Zera o arraste de rótulo e o clique suprimido: os dois valem só para o gesto em que começaram. Sem isto, um
   * `down` no rótulo seguido de `up` com arrasto (que não emite `click`) deixa o clique suprimido armado, e o
   * `tagDrag` residual passa a mover o rótulo antigo no próximo arrasto, em qualquer vista ou projeto.
   */
  private limparArrasteRotulo(): void {
    this.tagDrag = null;
    this.suppressNextClick = false;
    if (useUi.getState().tagDrag) useUi.setState({ tagDrag: null });
  }

  private activate(id: ToolId, tool: Tool = createTool(id, this.env)): void {
    this.limparArrasteRotulo();
    (this.tool as { dispose?: () => void }).dispose?.(); // SUPLEMENTOS: ferramenta de suplemento descarta respostas atrasadas
    this.tool = ligarMassa(tool);
    definirPreviaFerramenta(id !== 'select');
    useUi.setState({ tool: id, typed: '', prompt: null, hover: null });
    this.tool.start();
    this.bump();
  }

  // Perímetro: Telhado, Piso, Laje e Forro abrem o modo; com o modo aberto, trocar de ferramenta não conclui (a barra pede Concluir ou Cancelar).
  setTool(id: ToolId): void {
    // Trocar de ferramenta encerra qualquer arraste de rótulo em andamento (inclusive nos retornos antecipados abaixo).
    this.limparArrasteRotulo();
    if (id !== 'select' && useNegativaApoio.getState().ativo) desativarNegativaApoio();
    const collab = useCollab.getState();
    if (collab.mode === 'guest' && collab.myRole === 'viewer' && id !== 'select' && id !== 'measure') {
      useUi.setState({ status: { key: 'collab_readonly_error' } });
      return;
    }
    const st = useUi.getState();
    // A planta de área é de anotação: ferramentas de modelo não entram nela (nem por atalho, nem ao voltar de um corte).
    if (st.planKind === 'area' && st.view !== '3d' && !areaPlanToolAllowed(id)) {
      useUi.setState({ status: { key: 'eds_msg_area_tools_only' } });
      return;
    }
    if (this.perimetro.intercepta(id)) return;
    // No corte/elevação só entram as ferramentas suportadas ali. As de planta não devem expulsar o usuário da vista.
    if (st.view === 'section' && !SECTION_TOOLS.has(id)) {
      const view = st.sectionId ? this.project.views.find((v) => v.id === st.sectionId) : undefined;
      useUi.setState({ status: { key: view?.kind === 'elevation' ? 'm20_ferramenta_nao_elevacao' : 'eds_msg_section_tools_only' } });
      return;
    }
    if (clearSelectionForTool(id)) useUi.setState({ selection: [] });
    const disciplinaRede = disciplinaParaTracar(id, st, this.store.project);
    const avisarRede = disciplinaRede !== null;
    this.activate(id);
    // Contrato de modos (0.2.9): ferramenta de desenho sem versão 3D avisa já ao ser escolhida no 3D (o clique também avisa).
    if (st.view === '3d' && precisaAvisoNoTresD(id)) {
      useUi.setState({ status: { key: 'eds_msg_ferramenta_sem_3d', args: { ferramenta: toolLabel(id, useI18n.getState().lang) } } });
    }
    // Decisão do dono (B9): a disciplina NÃO muda; só avisa que a rede fica em meio-tom e não se seleciona. A barra oferece o botão
    // "Mudar para <disciplina>" (ficha M61), que continua sendo uma escolha do usuário.
    if (avisarRede) {
      useUi.setState({ status: { key: 'eds_msg_trace_discipline_halftone' } });
      ofertarMudancaDeDisciplina(disciplinaRede, { key: 'eds_msg_trace_discipline_halftone' }, [], this.store.project);
    }
  }

  /** SUPLEMENTOS (fase H): ativa a ferramenta interativa de um suplemento; respeita as mesmas restrições de vista de `setTool`. */
  startPluginTool(spec: Omit<PluginToolSpec, 'redraw'>, bridge: PluginToolBridge): boolean {
    const st = useUi.getState();
    if (st.view === 'section' || (st.planKind === 'area' && st.view !== '3d')) { useUi.setState({ status: { key: 'supui_tool_busy' } }); return false; }
    this.activate('plugin', new PluginTool(this.env, { ...spec, redraw: () => this.bump() }, bridge));
    return true;
  }

  bump(extra?: Partial<UiState>): void {
    // Sem campo numérico a caixa some; o buffer digitado não pode sobreviver a ela, senão prende os atalhos de letra sem aviso.
    useUi.setState((s) => {
      const prompt = this.tool.inputPrompt();
      return { ...extra, previewTick: s.previewTick + 1, prompt, typed: prompt ? s.typed : '' };
    });
  }

  pointer(kind: 'move' | 'down' | 'drag' | 'up' | 'click', info: PointerInfo, extra?: Partial<UiState>): void {
    marcarPonteiro();
    const ui = useUi.getState();
    if (useNegativaApoio.getState().ativo) {
      if (kind === 'click') { this.clicarNegativaApoio(info); this.bump(); }
      else if (kind === 'move') { this.hoverNegativaApoio(info); }
      return;
    }
    // Escolha da borda ou viga da direção da armadura: o próximo clique no desenho é a referência; o gesto não seleciona.
    if (ui.direcaoPick) {
      if (kind === 'click') { this.escolherDirecaoArmadura(ui.direcaoPick, info); this.bump(); }
      return;
    }
    // Escolha de nova referência de cota (Shift+clique na alça): o próximo clique na planta define a ponta.
    if (kind === 'click' && ui.dimRefPick) { this.escolherReferenciaCota(ui.dimRefPick, info); this.bump(); return; }
    // Rótulo do ambiente: alvo do arraste na planta de piso e na de área. Só com a ferramenta Selecionar:
    // com Cota/Texto/Etiqueta/Detalhe/Medir ativos, o clique é da ferramenta (a planta de área é de anotação).
    // A posição é do MODELO (vale em todas as vistas).
    if (ui.tool === 'select' && ui.view === 'plan' && (ui.planKind === 'area' || ui.planKind === 'floor')) {
      const levelPlan = ui.planKind === 'area' ? (ui.areaPlanId ? areaPlanOf(this.project, ui.areaPlanId) : undefined) : areaPlansOfLevel(this.project, ui.levelId)[0];
      const planId = levelPlan?.id ?? null;
      const scale = ui.planKind === 'area' ? (levelPlan?.scale ?? 50) : this.viewScale();
      if (kind === 'down') {
        // A anotação da vista fica por cima do rótulo do ambiente: com uma cota/texto sob o cursor, o clique é dela.
        // Planta de disciplina: a anotação sob o cursor é a dela (nunca a da planta de área do nível, nem a do nível).
        const anotacao = annotationAt(this.project, ui.levelId, info.raw, this.env.metersPerPixel(), this.planViewIdNow() ?? planId ?? undefined);
        // Etiqueta de ambiente (RoomTag) da vista: é selecionável e arrastável pelo `selectTool` (grava em RoomTag.at).
        const etiqueta = ui.planKind === 'area' && planId ? roomTagAt(this.project, info.raw, this.env.metersPerPixel(), planId) : null;
        // A seleção por clique que o próprio controlador faz (sem passar pela ferramenta) obedece à tabela da §4.1:
        // meio-tom e oculto não selecionam, então o rótulo de uma disciplina que não é a da planta não pega o clique.
        const sobCursor = anotacao || etiqueta ? null : labelHit(this.project, ui.levelId, scale, planId, info.raw, ui.planKind === 'area');
        const hit = sobCursor && podeSelecionar(this.env, sobCursor.roomId, 'clique') ? sobCursor : null;
        if (hit) {
          this.tagDrag = { planId, roomId: hit.roomId, offset: { x: hit.at.x - info.raw.x, y: hit.at.y - info.raw.y }, at: hit.at, rotation: hit.rotation, ...(hit.commitRotation !== undefined ? { commitRotation: hit.commitRotation } : {}), moved: false };
          useUi.setState({ status: { key: 'eds_msg_room_tag_drag_hint' } });
          return;
        }
      }
      if (kind === 'drag' && this.tagDrag) {
        this.tagDrag.at = { x: info.raw.x + this.tagDrag.offset.x, y: info.raw.y + this.tagDrag.offset.y };
        this.tagDrag.moved = true;
        useUi.setState({ tagDrag: { planId: this.tagDrag.planId ?? '', roomId: this.tagDrag.roomId, at: this.tagDrag.at, ...(this.tagDrag.rotation ? { rotation: this.tagDrag.rotation } : {}) } });
        return;
      }
      if (kind === 'up' && this.tagDrag) {
        const d = this.tagDrag;
        this.tagDrag = null;
        if (d.moved) {
          this.store.exec({ type: 'setRoomLabel', id: d.roomId, position: d.at, ...(d.commitRotation ? { rotation: d.commitRotation } : {}) }, 'eds_undo_move_tag');
          this.suppressNextClick = true;
          useUi.setState({ tagDrag: null, status: { key: 'eds_msg_room_tag_moved' } });
        } else {
          // Clique sem arrastar: seleciona o ambiente para configurar o rótulo no painel.
          this.suppressNextClick = true;
          useUi.setState({ tagDrag: null, selection: [d.roomId] });
        }
        return;
      }
      if (kind === 'click' && this.suppressNextClick) {
        this.suppressNextClick = false;
        return;
      }
    }
    // Planta de área: o `selectTool` decide o alvo (anotação da vista antes do modelo e o ambiente por último). O
    // atalho antigo de pegar o ambiente aqui impedia cotas e textos de receberem o clique.
    const t = this.tool;
    switch (kind) {
      case 'move':
        t.move(info);
        if (useCollab.getState().mode !== 'off') {
          collabManager.publishPresence({
            view: ui.view === 'render' || ui.view === 'detalhe' ? 'plan' : ui.view,
            levelId: ui.levelId,
            sectionId: ui.sectionId,
            sheetId: ui.sheetId,
            cursor: info.raw,
            selection: ui.selection,
          });
        }
        // No corte, Mover, Copiar e Alinhar sem seleção realçam o elemento que o clique vai escolher (o mesmo realce do Selecionar).
        if (t.id === 'select' || (ui.view === 'section' && (t.id === 'move' || t.id === 'copy' || t.id === 'align'))) {
          const first = t.preview().find((i) => i.kind === 'highlight');
          useUi.setState({ hover: first && first.kind === 'highlight' ? (first.ids[0] ?? null) : null });
        }
        break;
      case 'down':
        t.down?.(info);
        break;
      case 'drag':
        if (t.drag) t.drag(info);
        else t.move(info);
        break;
      case 'up':
        t.up?.(info);
        break;
      case 'click':
        t.click(info);
        break;
    }
    // Depois de um clique que grava (a transação pode levar segundos num projeto grande), a folga recomeça daqui:
    // o trabalho de fundo não volta no meio do gesto que acabou de terminar.
    marcarPonteiro();
    this.bump(extra);
  }

  // ---------- teclado ----------
  /** Devolve true se a tecla foi consumida. */
  key(e: KeyboardEvent): boolean {
    const ui = useUi.getState();
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    // Na aba de prancha ou estúdio da face, as teclas de ferramenta e de seleção não valem (o desfazer, com Ctrl, vale).
    if ((ui.view === 'sheet' || ui.view === 'face' || ui.view === 'detalhe') && !mod) return false;
    if (mod && (k === 'z' || k === 'Z')) {
      if (this.stairPickHistory(e.shiftKey)) return true;
      if (e.shiftKey) this.redo();
      else this.undo();
      return true;
    }
    if (mod && (k === 'y' || k === 'Y')) {
      if (this.stairPickHistory(true)) return true;
      this.redo();
      return true;
    }
    if (mod && (k === 's' || k === 'S')) {
      this.save();
      return true;
    }
    if (mod && (ui.view === 'plan' || ui.view === '3d' || ui.view === 'section') && /^[cvx]$/i.test(k) && !this.perimetro.ativo) {
      const tecla = k.toLowerCase();
      if (tecla === 'c') return this.copySelection();
      if (tecla === 'x') return this.cutSelection();
      if (ui.view === 'plan') return this.pasteAligned();
      return this.openPasteLevelsDialog();
    }
    if (mod && /^a$/i.test(k)) {
      if (this.perimetro.ativo) return this.perimetro.selecionarTudo();
      // Decisão existente (teste de contexto): Ctrl+A na 3D não muda a seleção. Na planta e no corte/elevação, seleciona tudo da vista.
      if (ui.typed || (ui.view !== 'plan' && ui.view !== 'section')) return false;
      this.selectAllInView();
      return true;
    }
    if (k === 'F3') {
      const cur = (useUi.getState().options.snap ?? DEFAULT_SNAP).enabled !== false;
      setSnap({ enabled: !cur });
      useUi.setState({ status: !cur ? { key: 'eds_msg_captures_on' } : { key: 'eds_msg_captures_off' } });
      return true;
    }
    if (k === 'F8') {
      toggleOrtho();
      return true;
    }
    if (k === 'F10') {
      togglePolar();
      return true;
    }
    if (k === 'F11') {
      const cur = (useUi.getState().options.snap ?? DEFAULT_SNAP).alignment;
      setSnap({ alignment: !cur });
      useUi.setState({ status: !cur ? { key: 'eds_msg_alignment_on' } : { key: 'eds_msg_alignment_off' } });
      return true;
    }
    if (k === 'Escape' && useNegativaApoio.getState().ativo) {
      desativarNegativaApoio();
      if (useUi.getState().hover) useUi.setState({ hover: null });
      this.bump();
      return true;
    }
    // 3D e corte não trocam de ferramenta: só os atalhos de visibilidade atravessam o `key3d` (HH/HR/RH/EH...).
    if (ui.view === '3d' || ui.view === 'section') {
      const prefixo = this.visBuf;
      const vis = this.atalhoVisibilidadeDaVista(k, e);
      if (vis !== null) return vis;
      // 3D: a primeira letra de uma sequência de visibilidade (R de RH) segurou a tecla; se a segunda quebrou a sequência, a
      // primeira volta ao casador das ferramentas (R + A = Rampa), senão os atalhos que começam por H/E/R nunca valeriam.
      if (ui.view === '3d' && prefixo !== '' && /^[A-Za-z0-9]$/.test(k) && !casador.pendente) for (const ch of prefixo) this.aplicarAtalhoDeFerramenta(ch);
    }
    // Esc no modo de edição do sistema sai pelo "Concluir" (mostra o resumo) antes de qualquer outro cancelamento.
    if (k === 'Escape' && ui.edicaoSistema) {
      concluirEdicaoSistema(this.store.project);
      this.bump();
      return true;
    }
    if (ui.view === 'section') {
      if (k === 'Escape') {
        // Esc no corte/elevação NUNCA fecha a vista: fechar é só pela aba ou pelo botão "Voltar à planta".
        // Ele cancela a ferramenta ativa e o estado pendente dela; já na Selecionar, limpa seleção, realce e status.
        casador.limpar();
        if (ui.typed) useUi.setState({ typed: '' });
        this.limparArrasteRotulo();
        if (this.tool.id !== 'select') {
          this.tool.cancel();
          if (useUi.getState().hover) useUi.setState({ hover: null });
          this.bump();
        } else if (ui.selection.length > 0 || ui.hover || ui.status) {
          useUi.setState({ selection: [], hover: null, status: '' });
        }
        return true;
      }
      // Delete e Backspace excluem a seleção, como na 3D (decisão 0016 §5). As demais teclas seguem para os
      // atalhos normais de ferramenta/anotação; antes o `key3d` engolia ME/DI/TX/AL.
      if (k === 'Delete' || k === 'Backspace') return key3d(k, ui.selection, () => this.deleteSelection());
    }
    // Tab na 3D com um componente selecionado (Selecionar, foco fora de campo/botão): alterna o gizmo Mover/Redimensionar.
    if (tabTrocaModoGizmo({
      key: k, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, view: ui.view, ferramenta: this.tool.id,
      umComponente: ui.selection.length === 1 && isComponent(this.store.project.elements[ui.selection[0]!]),
      dialogoAberto: ui.dialog !== null, alvoTag: (e.target as HTMLElement | null)?.tagName, alvoEditavel: (e.target as HTMLElement | null)?.isContentEditable === true,
    })) { alternarModoGizmo(); return true; }
    // Setas no traçado 3D (T-traço): escolhem o eixo mesmo com o campo numérico aberto; só vale para ferramentas 3D.
    if (
      ui.view === '3d' && !ui.typed && (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight')
      && this.tool.pick3d === true && this.tool.preview3d !== undefined && this.tool.onKey?.(k) === true
    ) { this.bump(); return true; }
    // Na 3D, Esc segue o da planta (cancela a operação, senão volta à Selecionar; decisão 0016 §5). Ferramenta de escolha (Anexar topo): Enter e Tab seguem para a planta, senão a etapa não avança.
    // Tab com a Selecionar passa ao da planta (percorre o subelemento da cortina também na 3D).
    const emEntrada3d =
      this.tool.preview3d !== undefined
      && (k === 'Enter' || k === 'Tab' || k === ' ' || (this.tool.id === 'eletroduto' && (k === 'c' || k === 'C')) || (this.tool.id === 'component' && (k === 'r' || k === 'R' || k === 'm' || k === 'M')) || (k === 'Backspace' && ui.typed.length > 0) || Boolean(this.tool.inputPrompt() && aceitaCaractereNumerico(k, ui.typed)));
    // Atalhos de ferramenta (letras/dígitos, sequências de 2 letras) valem no 3D como na planta: a câmera do 3D é só mouse, então
    // as letras não colidem com a navegação; seguem para o casador (e para `onKey`/`key` da ferramenta) abaixo.
    const atalhoDeFerramenta3d = ui.view === '3d' && !e.altKey && !ui.typed && !this.tool.freeText && /^[A-Za-z0-9]$/.test(k);
    if (ui.view === '3d' && k !== 'Escape' && !emEntrada3d && !atalhoDeFerramenta3d && !(this.tool.pick3d && (k === 'Enter' || k === 'Tab')) && !(k === 'Tab' && this.tool.id === 'select')) return key3d(k, ui.selection, () => this.deleteSelection());
    if (k === 'Escape' && ui.view === '3d' && ui.facePaint.active) {
      useUi.setState({ facePaint: { ...ui.facePaint, active: false, mode: 'paint', hoverHit: null } });
      return true;
    }
    // Esc sai do subelemento da cortina (fica a parede selecionada); só o Esc seguinte limpa a seleção. Com outra ferramenta
    // ativa (a porta na cortina destaca a célula sob o cursor), o Esc é dela: cancela.
    if (k === 'Escape' && ui.subElemento && this.tool.id === 'select') {
      useUi.setState({ subElemento: null });
      this.bump();
      return true;
    }
    if (k === 'Escape') {
      if (ui.direcaoPick) useUi.setState({ direcaoPick: null, status: '' });
      if (ui.dimRefPick) useUi.setState({ dimRefPick: null, status: '' });
      casador.limpar(); if (ui.typed) useUi.setState({ typed: '' });
      // Ferramenta de texto: Esc com texto digitado também cancela o ponto, senão a próxima tecla vira texto.
      if (!ui.typed || this.tool.freeText) { this.limparArrasteRotulo(); if (!this.perimetro.esc()) this.tool.cancel(); }
      this.bump();
      return true;
    }
    // Qualquer outra tecla de controle (Enter, Tab, Delete, Espaço…) interrompe uma sequência em andamento; modificadores não.
    if (k.length > 1 && !['Shift', 'Control', 'Alt', 'Meta'].includes(k)) casador.limpar();
    if (k === 'Enter') {
      if (ui.typed) {
        const ok = this.tool.type(ui.typed);
        if (ok) useUi.setState({ typed: '' });
      } else this.tool.confirm();
      this.bump();
      return true;
    }
    if (k === 'Backspace' && ui.typed) {
      useUi.setState({ typed: ui.typed.slice(0, -1) });
      return true;
    }
    if (k === 'Delete' || k === 'Backspace') {
      // Vértice de piso em foco: a ferramenta o remove antes de a seleção ser excluída.
      const tratou = this.tool.deleteKey?.() === true;
      if (tratou) {
        // Repinta a barra da ferramenta (contador de espelhos, aviso) sem esperar o próximo clique.
        this.bump();
        return true;
      }
      // Editar terreno: sem vértice escolhido o Delete não apaga o terreno em edição (que é a seleção).
      const destino = destinoDoDelete(this.tool.id, tratou);
      if (destino === 'nada') return true;
      if (ui.selection.length && !this.perimetro.ativo) { this.deleteSelection(); return true; }
    }
    if (/^a$/i.test(k) && !ui.typed && this.tool.adjust?.()) { this.bump(); return true; } // A ajusta a rampa livre em andamento
    if (k === 'Tab') {
      this.tool.tab(e.shiftKey);
      this.bump();
      return true;
    }
    if (
      k === ' '
      && !(this.tool.freeText && this.tool.inputPrompt())
      && (
        this.tool.id === 'wall'
        || this.tool.id === 'door'
        || this.tool.id === 'window'
        || this.tool.id === 'curtainDoor'
        || this.tool.id === 'curtainWindow'
        || this.tool.id === 'column'
        || this.tool.id === 'beam'
        || this.tool.id === 'footing'
        || this.tool.id === 'pile'
        || this.tool.id === 'component'
        || this.tool.id === 'furniture'
        || this.tool.id === 'pecaLinha'
      )
    ) {
      this.tool.space?.();
      this.bump();
      return true;
    }
    // Campo numérico: dígitos, operadores e sufixo de unidade (`120cm`, `5'6"`); ferramenta de texto (freeText): qualquer tecla digitável.
    if (this.tool.inputPrompt() && (this.tool.freeText ? k.length === 1 : aceitaCaractereNumerico(k, ui.typed))) {
      useUi.setState({ typed: ui.typed + k });
      return true;
    }
    // Atalho por sequência (ex.: WA) e teclas específicas da ferramenta (ex.: 1–9 em sapatas/pilares/vigas).
    if (e.altKey || ui.typed || this.tool.freeText) return false;
    if (!this.tool.inputPrompt() && this.tool.onKey?.(k)) {
      this.bump();
      return true;
    }
    // Atalho contextual M12: L dentro de Tubo, Eletroduto ou Bandeja abre Ligar, sem roubar L (Alinhar) do perfil simples.
    if (!mod && !e.shiftKey && k.toUpperCase() === 'L' && useAtalhos.getState().pendente === '' && (this.tool.id === 'tubo' || this.tool.id === 'duto' || this.tool.id === 'eletroduto' || this.tool.id === 'bandeja')) {
      this.setTool('ligar');
      return true;
    }
    // Teclas próprias da ferramenta (Componente: R gira, Shift+R gira ao contrário, M espelha), sem sequência de atalho em andamento.
    if (this.tool.key && !mod && useAtalhos.getState().pendente === '' && this.tool.key(k, e.shiftKey)) { this.bump(); return true; }
    return this.aplicarAtalhoDeFerramenta(k);
  }

  /** Alimenta o casador de sequências com a tecla e executa o comando completo (ferramenta, diálogo ou visibilidade). */
  private aplicarAtalhoDeFerramenta(k: string): boolean {
    const r = casador.tecla(k);
    if (!r.tratada) return false;
    if (r.comando === 'atalhos' || r.comando === 'unidades') useUi.setState({ dialog: r.comando === 'atalhos' ? 'shortcutsConfig' : 'units', dialogArg: null });
    else if (r.comando === 'createSimilar') startCreateSimilar(this.project, (id) => this.setTool(id));
    else if (r.comando && this.executaComandoDeVisibilidade(r.comando)) { /* executado */ }
    else if (r.comando) this.setTool(r.comando as ToolId);
    return true;
  }

  /** Aciona uma tecla da ferramenta ativa a partir de controles do painel (ex.: botão de caixa no vértice do Eletroduto). */
  acionarTeclaFerramenta(tecla: string, shift = false): boolean {
    if (!this.tool.key) return false;
    const tratou = this.tool.key(tecla, shift);
    if (tratou) this.bump();
    return tratou;
  }

  // ---------- seleção e edição ----------
  private pruneSelection(): void {
    const sel = useUi.getState().selection;
    const p = this.store.project;
    // A seleção guarda ids de elementos, cotas/textos (do nível ou da planta de área) e vistas: só sai o que sumiu.
    const st = useUi.getState();
    const plan = st.view === 'plan' && st.planKind === 'area' && st.areaPlanId ? areaPlanOf(p, st.areaPlanId) : undefined;
    const notes = new Set([...annotationIdsIn(p, st.levelId, sel, this.planViewIdNow() ?? undefined), ...(plan ? planAnnotationIds(plan).filter((id) => sel.includes(id)) : [])]);
    const views = new Set(p.views.map((v) => v.id));
    const seps = new Set(levelRoomSeparators(p, st.levelId).map((r) => r.id));
    const keep = sel.filter((id) => p.elements[id] || notes.has(id) || sectionAnnotationIdsIn(p).has(id) || views.has(id) || seps.has(id) || projectGrids(p).some((g) => g.id === id));
    if (keep.length !== sel.length) useUi.setState({ selection: keep });
    const lv = useUi.getState().levelId;
    if (!p.levels.some((l) => l.id === lv)) useUi.setState({ levelId: p.levels[0]?.id ?? 'lv_0' });
    const after = useUi.getState();
    if (after.view === 'section' && !p.views.some((v) => v.id === after.sectionId)) useUi.setState({ view: 'plan', sectionId: null });
  }

  // ---------- cortes e elevações ----------
  /** Abre um corte ou elevação na área central, com viewport próprio. */
  openSection(id: Id): void {
    vperf?.mark('abrir');
    if (this.perimetro.bloqueiaNavegacao() || !this.project.views.some((v) => v.id === id)) return;
    // Ao abrir, enquadra de novo: descarta o viewport guardado desta vista.
    this.viewports.delete(identityKey({ kind: 'section', viewId: id }));
    useUi.setState({ view: 'section', sectionId: id, selection: [], hover: null });
    this.activate('select');
  }

  /** Volta à planta do nível ativo. */
  closeSection(): void {
    if (useUi.getState().view !== 'section') return;
    useUi.setState({ view: 'plan', sectionId: null, hover: null });
    this.activate('select');
  }

  updateView(id: Id, patch: Partial<Omit<SectionView, 'id'>>): string | null {
    return updateViewAction(this.store, id, patch);
  }

  renameView(id: Id, name: string): boolean {
    return renameViewAction(this.store, id, name);
  }

  deleteView(id: Id): void {
    deleteViewAction(this.store, id);
  }

  /** Volta uma elevação à posição automática (enquadra o edifício inteiro) e a marca como automática, num passo de desfazer. */
  backToAutoElevation(id: Id): boolean {
    const cmd = elevationBackToAutoCommand(this.project, id);
    if (!cmd) return false;
    this.store.exec(cmd, 'eds_undo_elevations');
    return true;
  }

  /** Gera (ou atualiza) as quatro elevações automáticas do edifício inteiro, em um único passo de desfazer. */
  generateElevations(): void {
    const box = elevationAutoBox(this.project);
    if (!box) {
      useUi.setState({ status: { key: 'eds_msg_no_elements_for_elevations' } });
      return;
    }
    this.store.exec(elevationCommand(this.project.views, box, newId), 'eds_undo_elevations');
    useUi.setState({ status: { key: 'eds_msg_elevations_created' } });
  }

  deleteSelection(): void {
    if (deleteSectionAnnotationsIn(this.store) === 0) return;
    void deleteSelectionIn(this.store);
  }

  /** Copiar (Ctrl+C): paredes selecionadas e suas aberturas, em memória. */
  copySelection(): boolean { return transfer.copy(this.project, useUi.getState().selection); }

  /** A seleção inteira é copiável? (Recortar só apaga o que o buffer consegue levar.) */
  canCutSelection(ids: readonly Id[] = useUi.getState().selection, p: Project = this.project): boolean {
    if (ids.length === 0) return false;
    const copiaveis = transfer.copyableIds(p, ids);
    if (copiaveis.length < ids.length) return false;
    const conjunto = new Set(copiaveis);
    return ids.every((id) => conjunto.has(id));
  }

  /** Recortar (Ctrl+X): copia e apaga a seleção num passo de desfazer. */
  cutSelection(): boolean {
    const ids = useUi.getState().selection;
    if (!this.canCutSelection(ids)) {
      useUi.setState({ status: { key: 'eds_msg_cut_not_allowed' } });
      return false;
    }
    if (!transfer.copy(this.project, ids)) return false;
    this.deleteSelection();
    useUi.setState({ status: { key: 'eds_msg_cut_done' } });
    return true;
  }

  /** Colar (Ctrl+V): entrega o buffer ao modo Colar, que acompanha o cursor até o clique. */
  pasteAligned(): boolean {
    const clip = transfer.clipBuffer();
    if (!clip) {
      useUi.setState({ status: { key: 'eds_msg_nothing_copied' } });
      return false;
    }
    setPasteClip(clip);
    this.setTool('paste');
    return useUi.getState().tool === 'paste';
  }

  /** Abre o diálogo "Selecionar níveis" do Colar alinhado aos níveis selecionados. */
  openPasteLevelsDialog(): boolean {
    if (!transfer.hasClip()) {
      useUi.setState({ status: { key: 'eds_msg_nothing_copied' } });
      return false;
    }
    // Pré-aquece o 3D atrás do diálogo: quando o usuário clicar em "Pré-visualizar", a cena já está montada.
    const st = useUi.getState();
    guardarOrigemDoColar({ view: st.view === 'render' || st.view === 'detalhe' ? 'plan' : st.view, levelId: st.levelId, sectionId: st.sectionId, planKind: st.planKind, areaPlanId: st.areaPlanId, planViewId: st.planViewId });
    limparPreviaPreparada();
    // Primeiro o diálogo aparece; o 3D começa a montar atrás dele no quadro seguinte (assim o clique não trava).
    useUi.setState({ dialog: 'selectLevels', dialogArg: null });
    if (st.view !== '3d') {
      setTimeout(() => {
        if (useUi.getState().dialog === 'selectLevels' && origemDoColar()) this.setView('3d');
      }, 150);
    }
    return true;
  }

  /** Fecha o diálogo sem colar e devolve a vista de onde ele foi aberto. */
  cancelPasteLevelsDialog(): void {
    const origem = origemDoColar();
    limparOrigemDoColar();
    limparPreviaPreparada();
    useUi.setState({ dialog: null });
    if (origem && origem.view !== '3d') this.restaurarVistaDeOrigem(origem);
  }

  /** Restaura planta/corte/elevação de origem (o 3D fica montado em segundo plano). */
  private restaurarVistaDeOrigem(o: OrigemDoColar): void {
    if (o.view === 'section') {
      useUi.setState({ view: 'section', sectionId: o.sectionId, levelId: o.levelId });
    } else if (o.view === 'plan') {
      useUi.setState({ view: 'plan', planKind: o.planKind, areaPlanId: o.areaPlanId, planViewId: normalizaPlanViewId(this.project, o.levelId, o.planKind, o.planViewId), sectionId: null, levelId: o.levelId });
    } else {
      useUi.setState({ view: '3d', view3dViewId: null });
    }
  }

  /**
   * Entra no modo de prévia do colar alinhado: guarda a vista de origem, troca para o 3D enquadrado e abre a aba
   * contextual "Modificar | Colar alinhado" (V confirma, X cancela). Nada é gravado no modelo aqui.
   */
  previewPasteLevels(levelIds: Id[], link: boolean): boolean {
    const clip = transfer.clipBuffer();
    if (!clip) {
      useUi.setState({ status: { key: 'eds_msg_nothing_copied' } });
      return false;
    }
    const niveis = [...new Set(levelIds)];
    if (niveis.length === 0 || niveis.length !== levelIds.length || !niveis.every((id) => this.project.levels.some((l) => l.id === id))) {
      useUi.setState({ status: { key: 'eds_msg_paste_levels_invalid' } });
      return false;
    }
    // Limpa um sinal de confirmação que tenha sobrado de uma prévia anterior.
    consumirManterCameraDaPrevia();
    // Calcula o lote e o rascunho ANTES de trocar de vista: o 3D já abre com todos os fantasmas e o "Colar" reaproveita
    // exatamente este lote (sem recalcular nem trocar os ids).
    performance.mark('colar-preparar-inicio');
    const pronta = prepararPrevia(this.project, clip, niveis, link);
    performance.mark('colar-preparar-fim');
    performance.measure('colar-preparar', 'colar-preparar-inicio', 'colar-preparar-fim');
    if (!pronta) {
      useUi.setState({ status: { key: 'eds_msg_paste_levels_empty' } });
      return false;
    }
    // A vista de origem é a de quando o diálogo abriu (o 3D atrás dele é só pré-aquecimento).
    const origem = origemDoColar();
    const st = useUi.getState();
    const preview: PastePreviewState = {
      levelIds: niveis,
      count: transfer.elementCount(clip) * niveis.length,
      originView: origem?.view ?? (st.view === 'render' || st.view === 'detalhe' ? 'plan' : st.view),
      originLevelId: origem?.levelId ?? st.levelId,
      originSectionId: origem?.sectionId ?? st.sectionId,
      originPlanKind: origem?.planKind ?? st.planKind,
      originAreaPlanId: origem?.areaPlanId ?? st.areaPlanId,
      originPlanViewId: origem ? (origem.planViewId ?? null) : st.planViewId,
      link,
    };
    performance.mark('colar-vista-inicio');
    this.setView('3d');
    useUi.setState({
      pastePreview: preview,
      selection: [],
      status: preview.count === 1
        ? { key: niveis.length === 1 ? 'eds_msg_paste_preview_one_one' : 'eds_msg_paste_preview_one_many', args: { m: niveis.length } }
        : { key: niveis.length === 1 ? 'eds_msg_paste_preview_many_one' : 'eds_msg_paste_preview_many_many', args: { n: preview.count, m: niveis.length } },
    });
    performance.mark('colar-vista-fim');
    performance.measure('colar-vista', 'colar-vista-inicio', 'colar-vista-fim');
    return true;
  }

  /** Confirma a prévia: grava tudo num único passo de desfazer e sai do modo de conferência. */
  confirmPasteLevels(): boolean {
    const preview = useUi.getState().pastePreview;
    if (!preview) return false;
    const pronta = previaPreparada();
    const mesmaPrevia = pronta !== null
      && pronta.link === preview.link
      && pronta.levelIds.length === preview.levelIds.length
      && pronta.levelIds.every((id, i) => id === preview.levelIds[i]);
    const ok = mesmaPrevia
      ? transfer.applyPrepared(this.store, pronta)
      : transfer.pasteToLevels(this.store, preview.levelIds, preview.link) !== null;
    if (ok) manterCameraDaPrevia();
    limparPreviaPreparada();
    limparOrigemDoColar();
    useUi.setState({ pastePreview: null });
    return ok;
  }

  /** Cancela a prévia e volta para a vista de origem, sem tocar no modelo. */
  cancelPasteLevels(): void {
    const preview = useUi.getState().pastePreview;
    limparPreviaPreparada();
    limparOrigemDoColar();
    useUi.setState({ pastePreview: null });
    if (!preview) return;
    this.restaurarVistaDeOrigem({
      view: preview.originView,
      levelId: preview.originLevelId,
      sectionId: preview.originSectionId,
      planKind: preview.originPlanKind ?? 'floor',
      areaPlanId: preview.originAreaPlanId ?? null,
      planViewId: preview.originPlanViewId ?? null,
    });
    useUi.setState({ status: { key: 'eds_msg_paste_cancelled' } });
  }

  /** Cola direto, sem prévia (caminho do botão "Colar" do diálogo). */
  pasteLevelsDirect(levelIds: Id[], link: boolean): boolean {
    const origem = origemDoColar();
    limparOrigemDoColar();
    limparPreviaPreparada();
    const ok = transfer.pasteToLevels(this.store, levelIds, link) !== null;
    // O 3D atrás do diálogo era só pré-aquecimento: quem cola direto volta para a vista de onde abriu.
    if (ok && origem && origem.view !== '3d' && useUi.getState().view === '3d') this.restaurarVistaDeOrigem(origem);
    return ok;
  }

  /** Primeiro vínculo de andar-tipo na seleção (o elemento pode ser a origem ou uma cópia). */
  private linkedSelection(): { linkId: Id; fromId: Id } | null {
    for (const id of useUi.getState().selection) {
      const link = copyLinkOf(this.project, id);
      if (link) return { linkId: link.id, fromId: id };
    }
    return null;
  }

  /** "Sincronizar": leva a geometria/parâmetros do elemento selecionado para as cópias vinculadas. */
  syncLinkedSelection(): boolean {
    const found = this.linkedSelection();
    if (!found) {
      useUi.setState({ status: { key: 'eds_msg_copy_link_select_sync' } });
      return false;
    }
    const command = syncWholeLinkCommand(this.project, found.linkId, found.fromId);
    if (!command) {
      useUi.setState({ status: { key: 'eds_msg_copy_link_none_sync' } });
      return false;
    }
    this.store.exec(command, 'eds_undo_sync_links');
    useUi.setState({ status: { key: 'eds_msg_copy_link_synced' } });
    return true;
  }

  /** "Desvincular": as cópias continuam no projeto, mas deixam de fazer parte do andar-tipo. */
  unlinkLinkedSelection(): boolean {
    const found = this.linkedSelection();
    if (!found) {
      useUi.setState({ status: { key: 'eds_msg_copy_link_select_unlink' } });
      return false;
    }
    this.store.exec({ type: 'deleteCopyLink', id: found.linkId }, 'eds_undo_unlink_copies');
    useUi.setState({ status: { key: 'eds_msg_copy_links_unlinked' } });
    return true;
  }

  /**
   * Ctrl+A: seleciona tudo o que a vista ativa mostra e permite selecionar (planta: o nível ativo; 3D: todos os níveis;
   * corte/elevação: os donos visíveis no corte), sem ocultos, meio-tom ou bloqueados e sem teto de quantidade.
   */
  selectAllInView(): number {
    const st = useUi.getState();
    const p = this.project;
    this.setTool('select');
    const vis = visibilityOf(p, st);
    const excluidos = new Set<Id>([...vis.hidden, ...vis.halftone, ...vis.bloqueados]);
    let ids: Id[];
    if (st.view === '3d') {
      ids = idsByFilter(p, {}, excluidos);
    } else if (st.view === 'section') {
      const result = st.sectionId ? this.sectionOf(st.sectionId) : null;
      if (result) {
        const vistos = new Set<Id>();
        for (const item of sectionItems(result, vis.hidden, p, vis.bloqueados)) {
          for (const dono of item.owners) if (!excluidos.has(dono.id) && p.elements[dono.id]) vistos.add(dono.id);
        }
        ids = [...vistos];
      } else {
        ids = idsByFilter(p, { levels: [st.levelId] }, excluidos);
      }
    } else {
      for (const id of this.ocultosDaPlanta()) excluidos.add(id);
      ids = idsByFilter(p, { levels: [st.levelId] }, excluidos);
    }
    useUi.setState({ selection: ids, selectedLevel: null, status: ids.length ? { key: 'edc_same_type_selected', args: { n: ids.length } } : { key: 'edc_same_type_none' } });
    return ids.length;
  }

  /** Seleção pelo filtro de família/nível/tipo (a mesma regra do Ctrl+A e do "Mesmo tipo"), respeitando a vista ativa. */
  selectByFilter(filtro: SelectionFilter): number {
    const st = useUi.getState();
    const p = this.project;
    this.setTool('select');
    const vis = visibilityOf(p, st);
    const excluidos = new Set<Id>([...vis.hidden, ...vis.halftone, ...vis.bloqueados]);
    return transfer.selectByFilter(p, filtro, excluidos);
  }

  /** Seleciona todas as paredes e aberturas do nível ativo com o tipo dado. */
  selectAllOfType(typeId: Id): number {
    const st = useUi.getState();
    return transfer.ofType(this.project, st.levelId, typeId, visibilityOf(this.project, st).bloqueados);
  }
  /** "Mesmo tipo" (botão na aba Modificar). */
  selectAllOfSelectedType(): boolean {
    this.setTool('select');
    const st = useUi.getState();
    return transfer.sameType(this.project, st.levelId, visibilityOf(this.project, st).bloqueados) > 0;
  }
  /** "Visíveis na vista": o mesmo tipo da seleção, só do que a vista ativa mostra (planta ou corte/elevação). */
  selectAllVisibleOfSelectedType(): boolean {
    this.setTool('select');
    const st = useUi.getState();
    const vis = visibilityOf(this.project, st);
    const result = st.view === 'section' && st.sectionId ? this.sectionOf(st.sectionId) : null;
    return transfer.sameTypeVisible(this.project, st.levelId, vis.hidden, result, vis.bloqueados) > 0;
  }
  /** "Mesmo nome" dos ambientes selecionados (botão na aba Modificar). */
  selectAllOfSelectedName(): boolean {
    this.setTool('select');
    const st = useUi.getState();
    return transfer.sameName(this.project, st.levelId, visibilityOf(this.project, st).bloqueados) > 0;
  }

  /** Ctrl+Z / Ctrl+Y no croqui da escada: desfaz ou refaz a última linha pegada. Sem pegada, vale o histórico do modelo. */
  private stairPickHistory(redo: boolean): boolean {
    const t = this.tool;
    if (!isStairTool(t)) return false;
    const done = redo ? t.redoPick() : t.undoPick();
    if (done) this.bump();
    return done;
  }

  // Com o modo de perímetro aberto, desfazer e refazer valem para o rascunho do esboço, nunca para o projeto.
  undo(): void {
    if (this.perimetro.historico(false)) return;
    if (useCollab.getState().mode !== 'off') { collabManager.undo(); return; }
    desfazerOuRefazer(this.store, 'undo');
  }
  redo(): void {
    if (this.perimetro.historico(true)) return;
    if (useCollab.getState().mode !== 'off') { collabManager.redo(); return; }
    desfazerOuRefazer(this.store, 'redo');
  }

  /**
   * Cotas automáticas da planta (camadas por lado: aberturas → paredes → contorno → total). As cotas entram como
   * qualquer cota manual, com `refs` nas pontas e nas faces de parede (associativas e projetadas no eixo do lado).
   * Gerar de novo SUBSTITUI as cotas automáticas (`auto-…`) anteriores dos lados regenerados na mesma planta, no mesmo
   * passo de desfazer; cotas manuais e de outros lados ficam como estão.
   */
  cotasAutomaticasDaPlanta(opts: AutoCotaOptions = {}): void {
    const st = useUi.getState();
    const levelId = st.levelId;
    const plan = st.view === 'plan' && st.planKind === 'area' && st.areaPlanId ? areaPlanOf(this.store.project, st.areaPlanId) : undefined;
    // Os afastamentos vão em mm de papel e dependem da escala da vista em que as cotas nascem.
    const cotas = cotasAutomaticas(this.store.project, levelId, { escala: this.viewScale(), ...opts });
    // Na planta de área e na de disciplina, as cotas são anotações da vista (`annotations` da planta): entram com `planId`, não no nível.
    // Todas as cotas geradas entram num só passo de desfazer (Ctrl+Z desfaz o lote inteiro).
    const dona = plan ? plan.id : this.planViewIdNow();
    const donaPlan = dona ? areaPlanOf(this.store.project, dona) ?? planViewById(this.store.project, dona) : undefined;
    const existentes = donaPlan ? planAnnotationsOf(donaPlan).dimensions : levelDimensions(this.store.project, levelId);
    const antigas = cotasAutomaticasSubstituidas(existentes, levelId, cotas, opts);
    this.store.transaction('eds_undo_auto_dimensions', () => {
      for (const id of antigas) this.store.exec({ type: 'removeDimension', levelId, ...(dona ? { planId: dona } : {}), id });
      for (const dimension of cotas) this.store.exec({ type: 'addDimension', levelId, ...(dona ? { planId: dona } : {}), dimension });
    });
    useUi.setState({
      status: cotas.length > 0
        ? {
            key: plan
              ? (cotas.length === 1 ? 'eds_msg_auto_dimensions_created_area_one' : 'eds_msg_auto_dimensions_created_area_many')
              : (cotas.length === 1 ? 'eds_msg_auto_dimensions_created_one' : 'eds_msg_auto_dimensions_created_many'),
            args: { n: cotas.length },
          }
        : { key: 'eds_msg_auto_dimensions_none' },
    });
  }

  /**
   * Cotas verticais automáticas da vista de corte/elevação ativa (ou da `sectionId` informada): alturas entre níveis
   * e peitoris/vergas dos vãos visíveis, em camadas por lado. Gerar de novo substitui as automáticas anteriores da
   * vista no mesmo passo de desfazer.
   */
  cotasSecaoAutomaticas(opts: AutoCotaSecaoOptions & { sectionId?: Id } = {}): void {
    const st = useUi.getState();
    const sectionId = opts.sectionId ?? (st.view === 'section' ? st.sectionId : null);
    if (!sectionId) return;
    const view = this.store.project.views.find((v) => v.id === sectionId);
    if (!view) return;
    const { sectionId: _sid, ...resto } = opts;
    const cotas = cotasVerticaisSecao(this.store.project, view, { escala: this.viewScale(), ...resto });
    const existentes = sectionAnnotationsOf(view).dimensions;
    const antigas = cotasSecaoAutomaticasSubstituidas(existentes, view.id);
    this.store.transaction('eds_undo_auto_dimensions', () => {
      for (const id of antigas) this.store.exec({ type: 'removeDimension', levelId: st.levelId, sectionId: view.id, id });
      for (const dimension of cotas) this.store.exec({ type: 'addDimension', levelId: st.levelId, sectionId: view.id, dimension });
    });
    useUi.setState({
      status: cotas.length > 0
        ? {
            key: cotas.length === 1 ? 'eds_msg_auto_dimensions_section_one' : 'eds_msg_auto_dimensions_section_many',
            args: { n: cotas.length },
          }
        : { key: 'eds_msg_auto_dimensions_none' },
    });
  }

  /**
   * Planta a abrir quando o chamador troca só de nível (decisão 0060 §3.1). Sem `planViewId` explícito e vindo de uma
   * planta de disciplina, mantém a disciplina: abre a primeira planta do nível de destino com a mesma disciplina da
   * atual, se houver; senão a padrão. Navegar por uma planta explícita passa `planViewId` (inclusive null) e nunca
   * reaplica a regra. No mesmo nível, sem a planta informada, a vista volta à padrão (invariante de sempre).
   */
  private plantaAoTrocarDeNivel(id: Id, kind: PlanKind, planViewId: Id | null | undefined): Id | null {
    if (planViewId !== undefined) return planViewId;
    const st = useUi.getState();
    if (kind !== 'floor' || st.view !== 'plan' || st.planKind !== 'floor' || st.levelId === id || !st.planViewId) return null;
    const atual = planViewsOf(this.project).find((v) => v.id === st.planViewId && v.levelId === st.levelId);
    if (!atual) return null;
    return planViewsOf(this.project).find((v) => v.levelId === id && v.discipline === atual.discipline)?.id ?? null;
  }

  /**
   * Abre a planta do nível. `planViewId` (planta de disciplina, só com `kind` 'floor') vai no fim para não mudar os chamadores
   * antigos; planta inexistente ou de outro nível vira a planta padrão. Trocar de nível sem informar a planta mantém a
   * disciplina quando o nível de destino tem planta dela; senão a padrão.
   */
  selectLevel(id: Id, kind: PlanKind = 'floor', areaPlanId: Id | null = null, planViewId?: Id | null): void {
    if (this.perimetro.bloqueiaNavegacao()) return;
    const pv = normalizaPlanViewId(this.project, id, kind, this.plantaAoTrocarDeNivel(id, kind, planViewId));
    useUi.setState((s) => ({ levelId: id, planKind: kind, areaPlanId: kind === 'area' ? areaPlanId : null, planViewId: pv, selection: [], hover: null, view: 'plan', sectionId: null, previewTick: s.previewTick + 1, options: resetWallPlacementOptions(s.options) }));
    this.setTool('select');
  }

  setView(v: 'plan' | '3d', viewId: Id | null = null): void {
    if (this.perimetro.bloqueiaNavegacao()) return;
    // Mudar de vista encerra o arraste de rótulo: o gesto pertence à planta em que começou.
    this.limparArrasteRotulo();
    this.limparVisibilidadeBuffer();
    useUi.setState((s) => ({ view: v, ...(v === '3d' ? { view3dViewId: viewId, ...(viewId ? { seen3d: true } : {}) } : {}), hover: null, typed: '', previewTick: s.previewTick + 1 }));
  }

  // ---------- arquivo ----------
  newProject(id: TemplateId, dados?: DadosNovoProjeto): void {
    // Projeto novo já nasce com a tabela única de penas (janela de penas); os abertos de arquivo seguem como estavam.
    const lang = useI18n.getState().lang;
    const p = id === 'blank' && dados ? criarProjetoComDados(dados, lang) : buildTemplate(id, lang);
    this.load(comTabelaDePenas(p), 'projeto.hestia.json');
  }

  /** Abre a casa-exemplo como cópia independente (carrega só ao pedir; nunca grava sobre o original). */
  async abrirCasaExemplo(): Promise<void> {
    this.load(await abrirCopiaCasaExemplo(), 'casa-exemplo.hestia.json');
    this.exemploIntacto = this.project;
  }

  /** Apaga o cache persistente de geometria (níveis resolvidos). Falha silenciosa. */
  limparCacheDeGeometria(): Promise<void> {
    return limparCacheDeGeometria(this.portasAbertura);
  }

  /** `restaurado`: níveis já lidos do cache antes da carga; nascem prontos, então o nível ativo não é recalculado. */
  load(p: Project, name: string, restaurado?: RestauradoDoCache): void {
    // Outro projeto na tela: a janela de conferência do IFC importado anterior não pertence a ele.
    limparConferenciaIfc();
    if (this.autosaveTimer) {
      clearTimeout(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    if (this.precalculoTimer) {
      clearTimeout(this.precalculoTimer);
      this.precalculoTimer = null;
    }
    // Vista de detalhamento salva cujo desenho mudou de tamanho: a caixa acompanha o desenho ao abrir/atualizar.
    if ((p.sheets ?? []).some((s) => s.viewports.some((vp) => vp.view.kind === 'armaduraDetail'))) {
      p = atualizarVistasDetalhadasSalvas(p, useI18n.getState().lang).project;
    }
    // Projeto novo (ou aberto): o arraste de rótulo e a visibilidade temporária do projeto anterior não sobrevivem.
    this.limparArrasteRotulo();
    this.limparVisibilidadeBuffer();
    resetAllTemporary();
    this.geracaoDoProjeto++;
    // Projeto avulso ou recém-carregado: o vínculo com uma pasta da biblioteca só volta quando ele é aberto/salvo lá.
    this.pastaDaBiblioteca = null;
    this.localExterno = null;
    bibliotecaDoAmbiente()?.marcarProjetoAberto(null);
    this.perimetro.encerrar(); this.store.load(p);
    // Adia o autosave para depois do primeiro quadro (evita serializar projetos grandes na abertura).
    this.autosaveAvisado = false;
    this.scheduleAutosave(1500);
    this.fileName = name;
    this.levels.clear();
    limparCachesDeConteudo();
    esvaziarCacheDeJuncao();
    limparCacheSecaoElementos();
    limparCacheCorposPlaca();
    limparCacheMalhasMundo();
    limparSecoesIncrementais();
    limparCachePlanView();
    limparVisibilidadeMemo();
    limparPreparoArraste();
    clearDecodedImages();
    liberarTexturasDeMoveis();
    sheetCacheStats.clear();
    sectionFrame.reset();
    limparCacheVista3d(liberarCenaVetorial);
    this.fluxo.resolucao.clienteResolucao.limparCachesWorker();
    const iniciais = this.fluxo.abrir(p, this.store.version);
    if (restaurado) for (const [id, valor] of restaurado.semeados) this.fluxo.resolucao.semear(id, valor);
    // Aquece o nível ativo. Se o wasm ainda não chegou, o `KernelPendente` é esperado: a vista mostra "calculando…"
    // e resolve quando o kernel avisa; criar projeto logo ao abrir o app não pode estourar erro de runtime.
    try {
      iniciais.forEach((id) => this.resolved(id));
    } catch (e) {
      if (!(e instanceof KernelPendente)) throw e;
    }
    if (restaurado) agendarGravacao(this.portasAbertura, p, restaurado);
    else void abrirComCache(this.portasAbertura, p);
    this.viewports.clear();
    this.sectionCache.clear(); this.sectionCacheBytes = 0; this.sectionPending.clear(); this.sectionToFrame.clear(); this.sectionClient?.cancelarTodos();
    encerrarSheetPartsWorker();
    encerrarVista3dWorker();
    limparCacheVista3dWorker();
    encerrarClientesAvisos();
    limparCacheComponentes();
    limparCacheCorteCorpos();
    limparCacheCsgCorpos();
    // Abas de vista são da sessão: projeto novo começa só com o nível ativo, sem herdar abas do anterior.
    // Carregar um projeto entra no editor (vale para a tela inicial, o gancho de depuração e os roteiros).
    useUi.setState({ tela: 'editor', selection: [], levelId: p.levels[0]?.id ?? 'lv_0', view: 'plan', planKind: 'floor', areaPlanId: null, planViewId: null, view3dViewId: null, sectionId: null, openViews: defaultOpenViews(p.levels.map((l) => l.id)), options: { ...useUi.getState().options, wallTypeId: p.defaults.wallTypeId, doorTypeId: p.defaults.doorTypeId, windowTypeId: p.defaults.windowTypeId, floorTypeId: keptFloorType(p, useUi.getState().options.floorTypeId), slabTypeId: keptSlabType(p, useUi.getState().options.slabTypeId) } });
    this.setTool('select');
    const geracao = this.geracaoDoProjeto;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (this.geracaoDoProjeto === geracao) this.aquecerCorteSeInclinada(true);
        }, 0);
      });
    } else {
      this.aquecerCorteSeInclinada(true);
    }
    this.avisarIdentidade();
  }

  openFromText(text: string, name: string): { ok: true } | { ok: false; error: string } {
    try {
      this.load(migrateProject(JSON.parse(text)), name);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : t(useI18n.getState().lang, 'eds_msg_file_invalid') };
    }
  }

  /**
   * Salva o projeto **na pasta de projetos**, atualizando o `projeto.hestia.json` dele — nunca baixando arquivo.
   *
   * Sem pasta escolhida (primeira vez, ou permissão pendente), abre o diálogo que explica o motivo e deixa o usuário
   * escolher a pasta ou baixar só este projeto. Download direto só existe onde o ambiente não tem acesso a pastas
   * (navegadores sem File System Access API, artefato do claude.ai) — aí o comportamento antigo continua.
   */
  async save(): Promise<void> {
    const biblioteca = bibliotecaDoAmbiente();
    if (!biblioteca) {
      await this.baixarProjeto();
      return;
    }
    if (this.localExterno) {
      // Projeto ligado a outro local ("Salvar como…"): grava só lá, sem exigir a pasta raiz.
      await this.salvarNaBiblioteca(biblioteca, this.pastaDaBiblioteca, this.localExterno);
      return;
    }
    if (!biblioteca.pronta) {
      useUi.setState({ dialog: 'salvarSemPasta', dialogArg: null });
      return;
    }
    await this.salvarNaBiblioteca(biblioteca, this.pastaDaBiblioteca);
  }

  /** Baixa o projeto como `.hestia.json` (o caminho de quem não tem pasta, ou a escolha do diálogo de salvar). */
  async baixarProjeto(): Promise<void> {
    await this.baixarArquivo();
  }

  /** Caminho de quem não tem pasta (navegador sem acesso a arquivos): baixa o `.hestia.json`. */
  private async baixarArquivo(): Promise<void> {
    const text = serializeProject(this.project, 1);
    const name = safeFilename(`${this.project.name.trim() || 'projeto'}.hestia.json`);
    safeSet(AUTOSAVE_KEY, text);
    const entrega = await entregarArquivo({ nome: name, conteudo: text });
    if (entrega === 'salvo') {
      this.store.markSaved();
      safeSet(AUTOSAVE_SALVO_KEY, text);
      useUi.setState({ status: { key: 'eds_msg_saved_as', args: { name } } });
      avisarTamanhoDoProjeto(text.length);
      return;
    }
    if (entrega === 'cancelado') {
      useUi.setState({ status: { key: 'eds_msg_save_cancelled' } });
      return;
    }
    const downloaded = entrega === 'baixado';
    this.store.markSaved();
    safeSet(AUTOSAVE_SALVO_KEY, text);
    try {
      await navigator.clipboard.writeText(text);
      useUi.setState({ status: downloaded ? { key: 'eds_msg_file_generated_copied', args: { name } } : { key: 'eds_msg_json_copied' } });
    } catch {
      useUi.setState({ status: downloaded ? { key: 'eds_msg_file_generated', args: { name } } : { key: 'eds_msg_download_failed' } });
    }
    avisarTamanhoDoProjeto(text.length);
  }

  /**
   * "Salvar como…": o usuário escolhe OUTRO local (diálogo de pasta do sistema; no navegador, o seletor da File System
   * Access API). O projeto é gravado numa subpasta com o nome dele e, a partir daí, as gravações seguintes (Ctrl+S) vão
   * só para esse local; o anterior fica como cópia. Sem acesso a pastas no ambiente, baixa o arquivo, como sempre.
   * Devolve `false` quando nada foi gravado em pasta (cancelou, falhou ou caiu no download).
   */
  async salvarComo(): Promise<boolean> {
    const biblioteca = bibliotecaDoAmbiente();
    if (!biblioteca) {
      await this.baixarArquivo();
      return false;
    }
    let destino: PastaId | null;
    try {
      destino = await biblioteca.porta.escolherDestino();
    } catch {
      useUi.setState({ status: { key: 'bib_save_error' } });
      return false;
    }
    if (destino === null) {
      useUi.setState({ status: { key: 'eds_msg_save_cancelled' } });
      return false;
    }
    return this.salvarNaBiblioteca(biblioteca, null, destino);
  }

  /** Abre um projeto da pasta da biblioteca e passa a salvá-lo nela. */
  async abrirDaBiblioteca(pasta: string): Promise<{ ok: true } | { ok: false; error: string }> {
    const biblioteca = bibliotecaDoAmbiente();
    if (!biblioteca?.pronta) return { ok: false, error: t(useI18n.getState().lang, 'bib_save_no_folder') };
    try {
      const { texto } = await biblioteca.abrirProjeto(pasta);
      this.load(migrateProject(JSON.parse(texto)), pasta);
      // O documento lido É o último salvo: o autosave fica igual (sem oferecer "recuperar" à toa) e o F5 volta nele.
      safeSet(AUTOSAVE_KEY, texto);
      safeSet(AUTOSAVE_SALVO_KEY, texto);
      this.pastaDaBiblioteca = pasta;
      bibliotecaDoAmbiente()?.marcarProjetoAberto(pasta);
      this.avisarIdentidade();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : t(useI18n.getState().lang, 'bib_open_error') };
    }
  }

  /** Rótulo da última vista ativa, gravado no índice ao salvar (vazio quando não há vista conhecida). */
  private ultimaVistaAtual(): string {
    const st = useUi.getState();
    if (st.view === '3d') return t(useI18n.getState().lang, 'bib_view_3d');
    if (st.view === 'section' && st.sectionId) return this.project.views.find((v) => v.id === st.sectionId)?.name ?? '';
    return this.project.levels.find((l) => l.id === st.levelId)?.name ?? '';
  }

  /**
   * Grava na pasta do projeto (ou numa nova, quando `pasta` é `null`) com a miniatura da vista 3D dentro do documento.
   * `destino` é o local fora da raiz (ver `localExterno`); `null` grava na raiz da biblioteca.
   * A miniatura é refeita a cada salvamento; se a GPU não deixar desenhar, o projeto é salvo sem ela.
   * A pasta acompanha o nome do projeto (a biblioteca grava e só então renomeia); se o renomear falhar, o projeto está
   * salvo na pasta antiga e o status avisa.
   */
  private async salvarNaBiblioteca(biblioteca: Biblioteca, pasta: string | null, destino: PastaId | null = null): Promise<boolean> {
    const lang = useI18n.getState().lang;
    const miniatura = capturarMiniatura3d();
    const documento: Project = miniatura ? { ...this.project, thumbnail: miniatura } : this.project;
    const conteudo = serializeProject(documento, 1);
    safeSet(AUTOSAVE_KEY, conteudo);
    try {
      const doc = { pasta, nome: this.project.name.trim() || t(lang, 'bib_untitled'), conteudo, miniatura, ultimaVista: this.ultimaVistaAtual() };
      const { projeto, renomearFalhou } = destino ? await biblioteca.salvarEm(destino, doc) : await biblioteca.salvar(doc);
      this.pastaDaBiblioteca = projeto.pasta;
      biblioteca.marcarProjetoAberto(projeto.pasta);
      this.avisarIdentidade();
      // Escolher a própria raiz no "Salvar como" é gravar na biblioteca.
      this.localExterno = destino && destino !== biblioteca.estado.raiz ? destino : null;
      // A tela inicial e o menu Arquivo mostram a mesma lista: publica a entrada nova.
      publicarBiblioteca(biblioteca.estado);
      safeSet(AUTOSAVE_SALVO_KEY, conteudo);
      this.store.markSaved();
      const status = renomearFalhou
        ? { key: 'bib_rename_failed' as const, args: { name: projeto.pasta } }
        : destino && this.localExterno && pasta === null
          ? { key: 'bib_saved_elsewhere' as const, args: { name: projeto.pasta } }
          : { key: pasta === null ? ('bib_saved_new' as const) : ('bib_saved' as const), args: { name: projeto.pasta } };
      useUi.setState({ status });
      avisarTamanhoDoProjeto(conteudo.length);
      return true;
    } catch {
      useUi.setState({ status: { key: 'bib_save_error' } });
      return false;
    }
  }

  private scheduleAutosave(atrasoMs = 800): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => {
      this.autosaveTimer = null;
      this.gravarAutosaveDoProjeto(this.project);
    }, atrasoMs);
  }

  /** Projeto grande não é serializado para o autosave (a cota do localStorage o recusaria): um aviso único e sem recuperação por F5. */
  private gravarAutosaveDoProjeto(p: Project): void {
    if (p === this.exemploIntacto) return;
    this.exemploIntacto = null;
    const g = this.geracaoDoProjeto;
    const r = gravarAutosave(p, () => this.geracaoDoProjeto === g);
    if (r === 'pulado' && !this.autosaveAvisado) {
      this.autosaveAvisado = true;
      useUi.setState({ status: { key: 'autosave_grande' } });
    }
  }

  /**
   * Há trabalho NÃO salvo guardado no autosave? (a tela inicial só oferece "recuperar" neste caso)
   *
   * Compara o autosave com a cópia do último documento salvo: depois de um Ctrl+S eles são iguais e não há o que
   * recuperar. Projeto vazio (só níveis padrão) também não conta.
   */
  temProjetoNaoSalvo(): boolean {
    const raw = safeGet(AUTOSAVE_KEY);
    if (!raw || raw === safeGet(AUTOSAVE_SALVO_KEY)) return false;
    try {
      const p = JSON.parse(raw) as { nextOrder?: unknown };
      return typeof p.nextOrder === 'number' && p.nextOrder > 1;
    } catch {
      return false;
    }
  }

  restoreAutosave(): boolean {
    const raw = safeGet(AUTOSAVE_KEY);
    if (!raw) return false;
    try {
      this.load(migrateProject(JSON.parse(raw)), 'projeto.hestia.json');
      return true;
    } catch {
      return false;
    }
  }


}

export const editor = new Editor();

/**
 * Cotas de corte/elevação ligadas ao elemento: as pontas são relidas do índice de captura da vista (seção + guarda-corpo do kernel) a cada
 * leitura das anotações, então a cota acompanha a escada e o guarda-corpo quando eles mudam. Memorizado por (anotações, índice): o índice só
 * muda quando o corte ou o guarda-corpo mudam.
 */
const cotasLigadas = new WeakMap<SectionAnnotations, { index: object; out: SectionAnnotations }>();
setSectionDimensionResolver((view, annotations) => {
  const result = view.id ? editor.sectionLast(view.id) : null;
  if (!result) return null;
  const index = sectionSnapIndexDoProjeto(result, editor.project);
  const hit = cotasLigadas.get(annotations);
  if (hit && hit.index === index) return hit.out;
  const out = resolveSectionAnnotations(annotations, index);
  cotasLigadas.set(annotations, { index, out });
  return out;
});

/** Reage a qualquer mudança do projeto (documento + histórico). */
export function useProjectVersion(): number {
  return useSyncExternalStore(
    (cb) => editor.store.subscribe(cb),
    () => editor.store.version,
    // Renderização no servidor (testes de marcação): o mesmo número, sem erro de "getServerSnapshot ausente".
    () => editor.store.version,
  );
}
export const useProject = (): Project => {
  useProjectVersion();
  return editor.project;
};
