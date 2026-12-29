import { create } from 'zustand';
import { abrirDetalhamentoDaSelecao, comAbrirDetalhamento, elementoDetalhavelDe, ID_ABRIR_DETALHAMENTO } from '../editor/detalhamentoAcoes.ts';
import { isElementoEstrutural, isFacePaintableElement, isWall, type Id } from '@hestia/model';
import { sistemasDoComponente } from '@hestia/engine';
import { selectedTypeId, aplicarPlanoPecaEmLinha, planejarPecaEmLinha, type SectionMarkMenuTarget, type ToolEnv, type ToolId } from '@hestia/tools';
import { editor } from '../editor/controller.ts';
import { perimeterActions } from '../editor/perimeter.ts';
import { insertSectionVertexAction, removeSectionVertexAction } from '../editor/sectionViewActions.ts';
import { buildContextMenu, type ContextMenuCtx, type MenuEntry, type MenuView } from '../editor/contextMenu.ts';
import { useI18n, toolLabel } from '../editor/i18n.ts';
import { repeatLast, selectPrevious, useRecent } from '../editor/recentCommands.ts';
import { clickSelect3d, useUi } from '../editor/state.ts';
import { activateView, openFaceStudioTab } from '../editor/viewTabActions.ts';
import { transfer } from '../editor/transfer.ts';
import { hideSelectedCategoryInView, hideSelectionInView, revealActive, selectedCategories, temporaryIsolateSelection, temporarySelectedCategory, toggleRevealHidden, unhideAllInView, unhideSelectedCategoryInView, unhideSelectionInView, visibilityOf } from '../editor/viewVisibility.ts';
import { annotationTypeOf, selectedAnnotations } from '../editor/viewAnnotations.ts';
import { startCreateSimilar } from '../editor/createSimilar.ts';
import { comEditarPerimetro, EDITAR_PERIMETRO_ID, idPerimetroEditavel } from './perimeter/perimeterEditavel.ts';
import { componentesDaSelecao } from './componentPropAcoes.ts';
import { comComponente, executarComandoDeComponente, FAMILIA_CAIXA_PASSAGEM, ID_CAIXA_PASSAGEM_AQUI, ID_EDITAR_SISTEMA, ID_TUBO_AQUI, PREFIXO_COMPONENTE } from './componenteMenu.ts';
import { entrarEdicaoSistema } from '../editor/edicaoSistema.ts';
import { criarTuboAPartirDaqui } from '../editor/tuboAqui.ts';
import type { Vec2 } from '@hestia/geom';
import { numerarMarcasEstruturais } from '../editor/marcasEstruturais.ts';

/** Menu aberto: posição na tela, o contexto em que foi montado e as entradas. */
export interface CanvasMenu {
  x: number;
  y: number;
  ctx: ContextMenuCtx;
  items: MenuEntry[];
  /** Ponto da planta (m) em que o menu foi aberto; ausente no 3D, no corte e pelo teclado. */
  mundo?: Vec2;
  /** Alça de vértice ou linha de corte/elevação sob o clique direito (menu e comandos de vértice). */
  section?: SectionMarkMenuTarget;
}

export const useCanvasMenu = create<{ menu: CanvasMenu | null }>()(() => ({ menu: null }));

/** Tela da planta, do corte ou do 3D a partir do que a tela mostra (outras vistas não têm este menu). */
export function viewDoMenu(view: string): MenuView {
  return view === '3d' ? '3d' : view === 'section' ? 'section' : 'plan';
}

/** Estado da tela no momento do clique: seleção, ferramenta, recentes e painéis. Função pura de leitura do estado global. */
function contextoAtual(view: MenuView): ContextMenuCtx {
  const ui = useUi.getState();
  const rec = useRecent.getState();
  const lang = useI18n.getState().lang;
  const p = editor.project;
  const notas = selectedAnnotations(p, ui, ui.selection);
  const notaPorId = new Map(notas.map((a) => [a.id, a.kind]));
  const kinds = ui.selection.map((id) => p.elements[id]?.kind ?? notaPorId.get(id) ?? '').filter((k) => k !== '');
  const mesmoTipoDeCoisa = kinds.length > 0 && kinds.every((k) => k === kinds[0]);
  // Seleção só de anotações: o tipo é o kind e, nas cotas, a família de cotas.
  const soNotas = notas.length > 0 && notas.length === ui.selection.length;
  const tipoDeNota = soNotas ? annotationTypeOf(p, ui, ui.selection) : null;
  const tipo = ui.selection.length && !soNotas ? selectedTypeId(p, ui.selection) : null;
  const cats = selectedCategories(p, ui.selection);
  const vis = visibilityOf(p, ui);
  return {
    view,
    tool: ui.tool,
    selectionKinds: kinds,
    hasSelection: ui.selection.length > 0,
    singleType: soNotas ? tipoDeNota !== null : mesmoTipoDeCoisa && !!tipo && !('error' in tipo),
    recent: rec.recent.map((id) => ({ id, label: toolLabel(id, lang) })),
    last: rec.repeatable
      ? { id: 'repeatable', label: rec.repeatable.label }
      : rec.last ? { id: rec.last, label: toolLabel(rec.last, lang) } : null,
    canSelectPrevious: rec.prevSelection.some((id) => p.elements[id] !== undefined),
    propsOpen: ui.propsOpen,
    browserOpen: ui.browserOpen,
    lang,
    reveal: revealActive(),
    singleCategory: cats.length === 1 ? cats[0]! : null,
    hasHidden: vis.hidden.size + vis.revealed.size > 0,
    hasClip: transfer.hasClip(),
    canCopy: ui.selection.length > 0 && transfer.copyableIds(p, ui.selection).length > 0,
    structuralSelection: ui.selection.some((id) => isElementoEstrutural(p.elements[id])),
  };
}

/**
 * Abre o menu em (x, y). `alvo`: elemento sob o cursor; null no vazio; undefined pelo teclado (usa a seleção atual).
 * Clique em elemento fora da seleção seleciona só ele (como em apps do Windows); sobre um selecionado, a seleção fica.
 * No vazio o menu é o de "sem seleção", e a seleção é mantida.
 */
export function abrirMenuDeContexto(
  x: number,
  y: number,
  alvo: Id | null | undefined,
  view: MenuView,
  mundo?: Vec2,
  section?: SectionMarkMenuTarget,
): void {
  if (alvo && editor.bloqueadoNaVista(alvo)) {
    editor.avisarBloqueado(alvo);
    return;
  }
  if (alvo && !useUi.getState().selection.includes(alvo)) clickSelect3d(alvo, false);
  const base = contextoAtual(view);
  const ctx = section ? { ...base, sectionVertex: section.kind === 'vertex', sectionLine: section.kind === 'line' } : base;
  const noVazio = alvo === null ? { ...ctx, hasSelection: false, selectionKinds: [], singleType: false, canCopy: false } : ctx;
  const editavel = noVazio.hasSelection && idPerimetroEditavel(editor.project, useUi.getState().selection) !== null;
  const detalhavel = noVazio.hasSelection && elementoDetalhavelDe(editor.project, useUi.getState().selection) !== null;
  const itens = comAbrirDetalhamento(comEditarPerimetro(buildContextMenu(noVazio), noVazio.lang, editavel), noVazio.lang, detalhavel);
  const componentes = componentesDaSelecao(editor.project, useUi.getState().selection);
  const comComp = comComponente(itens, noVazio, noVazio.lang, componentes, editor.project.componentFamilies, editor.project);
  useCanvasMenu.setState({ menu: { x, y, ctx: noVazio, items: comComp, ...(mundo ? { mundo } : {}), ...(section ? { section } : {}) } });
}

export function fecharMenuDeContexto(): void {
  if (useCanvasMenu.getState().menu) useCanvasMenu.setState({ menu: null });
}

/** Câmera 3D: só o que os comandos de zoom usam (mesma lógica da barra de navegação). */
export interface Camera3dMenu {
  fit: () => void;
  orbit: { zoom: (delta: number) => void };
}

/** "Editar perímetro" do elemento selecionado (o menu só oferece com um elemento editável). */
function editarPerimetroSelecionado(): void {
  const id = idPerimetroEditavel(editor.project, useUi.getState().selection);
  if (id) perimeterActions.edit(id);
}

/** Ambiente das ações de componente do menu: lê a seleção e grava comandos pelo histórico (como a faixa de conjunto). */
function envDeComponente(): ToolEnv {
  return {
    project: () => editor.project,
    levelId: () => useUi.getState().levelId,
    selection: () => useUi.getState().selection,
    setSelection: (ids) => useUi.setState({ selection: ids }),
    exec: (c) => editor.store.exec(c),
    transaction: (label, fn, session) => editor.store.transaction(label, fn, session),
    metersPerPixel: () => 1,
    gridStep: () => useUi.getState().gridStep,
    say: (m) => useUi.setState({ status: m }),
    done: () => editor.setTool('select'),
    options: () => useUi.getState().options,
  };
}

/** Executa o comando de uma entrada. Entradas desabilitadas ("ainda não disponível") não chegam aqui. */
export function executaComandoDoMenu(id: string, view: MenuView, camera: Camera3dMenu, centro: { x: number; y: number }, mundo?: Vec2): void {
  if (id === 'sectionRemoveVertex' || id === 'sectionInsertVertex') {
    const section = useCanvasMenu.getState().menu?.section;
    if (!section) return;
    const err = id === 'sectionRemoveVertex' && section.kind === 'vertex'
      ? removeSectionVertexAction(editor.store, section.id, section.index)
      : id === 'sectionInsertVertex' && section.kind === 'line'
        ? insertSectionVertexAction(editor.store, section.id, section.segment, section.at)
        : null;
    if (err) useUi.setState({ status: err });
    return;
  }
  if (id === ID_EDITAR_SISTEMA || id.startsWith(`${ID_EDITAR_SISTEMA}:`)) {
    const sel = useUi.getState().selection;
    const alvo = sel.length === 1 ? editor.project.elements[sel[0]!] : undefined;
    if (alvo?.kind !== 'component') return;
    const sistemas = sistemasDoComponente(editor.project, alvo);
    const sistemaId = id === ID_EDITAR_SISTEMA ? sistemas[0]?.id : id.slice(ID_EDITAR_SISTEMA.length + 1);
    if (sistemaId) entrarEdicaoSistema(editor.project, sistemaId);
    return;
  }
  if (id === ID_TUBO_AQUI) { criarTuboAPartirDaqui(editor, useUi.getState().selection, mundo); return; }
  if (id === ID_CAIXA_PASSAGEM_AQUI) {
    const sel = useUi.getState().selection;
    if (sel.length !== 1) return;
    const antes = new Set(Object.keys(editor.project.elements));
    const plano = planejarPecaEmLinha(editor.project, sel[0]!, FAMILIA_CAIXA_PASSAGEM, mundo ? { at: mundo } : {});
    if (plano.bloqueado !== undefined) {
      useUi.setState({ status: plano.bloqueado + (plano.sugestao ? ` ${plano.sugestao}` : '') });
      return;
    }
    const r = aplicarPlanoPecaEmLinha(envDeComponente(), plano, 'Inserir caixa de passagem');
    if (!r.ok) {
      useUi.setState({ status: r.motivo ?? '' });
      return;
    }
    const caixa = Object.values(editor.project.elements).find(
      (e) => e.kind === 'component' && !antes.has(e.id) && e.familyId === FAMILIA_CAIXA_PASSAGEM,
    );
    if (caixa) useUi.setState({ selection: [caixa.id] });
    useUi.setState({ status: plano.nota ?? '' });
    return;
  }
  if (id.startsWith('recent:')) { editor.setTool(id.slice('recent:'.length) as ToolId); return; }
  if (id.startsWith(PREFIXO_COMPONENTE)) { executarComandoDeComponente(id, envDeComponente()); return; }
  switch (id) {
    case 'repeat': repeatLast(); return;
    case 'cancel':
      // Mesmo efeito do Esc da planta (cancela a operação e volta a Selecionar).
      editor.key(new KeyboardEvent('keydown', { key: 'Escape' }));
      return;
    case 'selectPrevious': selectPrevious(); return;
    case 'zoomOut2x':
      // Mesmo passo da barra de navegação (NavBar): afastar um passo.
      if (view === '3d') camera.orbit.zoom(240);
      else editor.zoomWheel(centro, 240);
      return;
    case 'zoomFit':
      if (view === '3d') { camera.fit(); useUi.setState((x) => ({ previewTick: x.previewTick + 1 })); }
      else editor.zoomExtents();
      return;
    case 'browser': useUi.setState((s) => ({ browserOpen: !s.browserOpen })); return;
    case 'properties': useUi.setState((s) => ({ propsOpen: !s.propsOpen })); return;
    case 'delete': editor.deleteSelection(); return;
    case 'numerarMarcasEstruturais': numerarMarcasEstruturais(); return;
    case 'renumerarMarcasEstruturais': useUi.setState({ dialog: 'renumerarMarcas', dialogArg: null }); return;
    case 'attachTopBase': editor.setTool('attachroof'); return;
    case 'detachTopBase': editor.setTool('detachroof'); return;
    case 'detachAll': editor.setTool('detachall'); return;
    case 'copySelection': editor.copySelection(); return;
    case 'pasteAligned': editor.pasteAligned(); return;
    case 'pasteAlignedLevels': editor.openPasteLevelsDialog(); return;
    // Selecionar todas as instâncias: o mesmo tipo da seleção no nível (critério único da planta, também na 3D).
    case 'selectAllView': editor.selectAllOfSelectedType(); return;
    // Só os visíveis na vista (planta ou corte/elevação): o mesmo tipo, sem o que está oculto ou fora do desenho.
    case 'selectAllVisible': editor.selectAllVisibleOfSelectedType(); return;
    case 'createSimilar': startCreateSimilar(editor.project, (id) => editor.setTool(id)); return;
    case 'hideElements': hideSelectionInView(); return;
    case 'hideCategory': hideSelectedCategoryInView(); return;
    case 'unhideElements': unhideSelectionInView(); return;
    case 'unhideCategory': unhideSelectedCategoryInView(); return;
    case 'unhideAll': unhideAllInView(); return;
    case 'isolateElements': temporaryIsolateSelection(); return;
    case 'isolateCategory': temporarySelectedCategory(true); return;
    case 'revealHidden': toggleRevealHidden(); return;
    case EDITAR_PERIMETRO_ID: editarPerimetroSelecionado(); return;
    case ID_ABRIR_DETALHAMENTO: abrirDetalhamentoDaSelecao(editor.project, useUi.getState().selection); return;
    case 'faceStudio': {
      const sel = useUi.getState().selection;
      if (sel.length !== 1) return;
      const el = editor.project.elements[sel[0]!];
      if (!isFacePaintableElement(el)) return;
      openFaceStudioTab(el.id, isWall(el) ? 'sideExt' : 'top', 'all');
      return;
    }
    case 'facePaint3d': {
      if (useUi.getState().view !== '3d') activateView({ kind: '3d' });
      editor.setTool('select');
      useUi.setState((s) => ({ facePaint: { ...s.facePaint, active: true, mode: 'paint', hoverHit: null } }));
      return;
    }
    case 'clearFacePaints': {
      const sel = useUi.getState().selection;
      if (sel.length !== 1) return;
      const el = editor.project.elements[sel[0]!];
      if (!isFacePaintableElement(el) || !el.facePaints?.length) return;
      const entries = el.facePaints;
      editor.store.transaction('edc_ctx_clear_face_paints', () => {
        for (const entry of entries) {
          editor.store.exec({ type: 'removeFacePaint', elementId: el.id, face: entry.face, layer: entry.layer });
        }
      });
      return;
    }
    default:
  }
}
