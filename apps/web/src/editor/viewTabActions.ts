import { isFacePaintableElement, rotuloDaDisciplina, sheetOf, view3dViewOf, type FaceLayerTarget, type FaceSlot, type Id, type Project, projetoComRampas } from '@hestia/model';
import { rotuloVirtual } from './detalhamentoVirtual.ts';
import { openAreaPlan } from './areaPlanActions.ts';
import { editor } from './controller.ts';
import { ehElementoDetalhavel, marcaDoElementoDetalhavel, tipoDetalhavelDoElemento } from './detalhamentoEstrutural.ts';
import { t, useI18n } from './i18n.ts';
import { activeViewOf, addView, closeView, levelToRelease, planKindOf, removeView, type OpenView } from './openViews.ts';
import { fecharAbaRender, useRenderView } from './renderView.ts';
import { avisoRenderEmBreve, renderHabilitado } from './recursos.ts';
import { useUi } from './state.ts';

/** Rótulo e ícone de uma aba; null quando a vista não existe mais no projeto (nível, corte ou prancha excluídos). */
export function tabOf(p: Project, v: OpenView): { icon: 'plan' | 'roof' | 'cube' | 'section' | 'elevation' | 'detail' | 'render'; label: string } | null {
  const lang = useI18n.getState().lang;
  switch (v.kind) {
    case 'plan': {
      const l = p.levels.find((x) => x.id === v.levelId);
      if (!l) return null;
      // Planta de disciplina: a aba leva o nome da planta com a disciplina; sem ela no projeto (excluída, ou de outro
      // nível) a aba some. O nome padrão já cita o nível, então a disciplina é o contexto que falta na barra de abas.
      if (planKindOf(v) === 'floor' && v.planViewId) {
        const pv = (p.planViews ?? []).find((x) => x.id === v.planViewId && x.levelId === v.levelId);
        // Disciplinas do projeto (ex.: Preventivo de incêndio) usam o nome declarado; antes o rótulo embutido devolvia
        // `undefined` e a aba aparecia como "Térreo - Preventivo de incêndio · undefined" (auditoria P2-8).
        return pv ? { icon: 'plan', label: `${pv.name} · ${rotuloDaDisciplina(p, lang, pv.discipline)}` } : null;
      }
      if (planKindOf(v) === 'area') {
        const ap = v.areaPlanId ? (p.areaPlans ?? []).find((x) => x.id === v.areaPlanId) : undefined;
        return ap ? { icon: 'plan', label: ap.name } : null;
      }
      // A aba de cobertura leva o nome do tipo, para não confundir com a planta de piso do mesmo nível.
      return planKindOf(v) === 'roof' ? { icon: 'roof', label: t(lang, 'eds_tab_roof_plan', { name: l.name }) } : { icon: 'plan', label: l.name };
    }
    case '3d':
      // Vista 3D salva: a aba leva o nome dela; sem ela no projeto (excluída), a aba some. Fechar não apaga nada.
      if (v.viewId) {
        const salva = view3dViewOf(p, v.viewId);
        return salva ? { icon: 'cube', label: salva.name } : null;
      }
      return { icon: 'cube', label: t(lang, 'eds_tab_3d_model') };
    case 'section': {
      const sv = p.views.find((x) => x.id === v.viewId);
      return sv ? { icon: sv.kind === 'section' ? 'section' : 'elevation', label: sv.name } : null;
    }
    case 'sheet': {
      const sh = sheetOf(p, v.sheetId);
      return sh ? { icon: 'plan', label: `${sh.number} ${sh.name}` } : null;
    }
    case 'detalhe': {
      const virtual = rotuloVirtual(p, v.elementId, lang);
      if (virtual) return { icon: 'detail', label: virtual };
      const visto = projetoComRampas(p);
      const el = visto.elements[v.elementId];
      if (!el || !ehElementoDetalhavel(el) || !tipoDetalhavelDoElemento(visto, el)) return null;
      return { icon: 'detail', label: t(lang, 'det031_aba', { marca: marcaDoElementoDetalhavel(el, visto) }) };
    }
    case 'face': {
      const el = p.elements[v.elementId];
      if (!isFacePaintableElement(el)) return null;
      return { icon: 'elevation', label: `Face · ${v.face}` };
    }
    case 'render':
      return { icon: 'render', label: t(lang, 'rv_tab_render') };
  }
}

/**
 * Libera o nível de uma planta fechada (a frente de edição cria `editor.releaseLevel`). Enquanto o método não
 * existir, não faz nada. Depois do merge, pode virar a chamada direta `editor.releaseLevel(id)`.
 */
function releaseLevel(levelId: Id): void {
  const ed = editor as unknown as { releaseLevel?: (id: Id) => void };
  if (typeof ed.releaseLevel === 'function') ed.releaseLevel(levelId);
}

/**
 * Navega até a vista e diz se a navegação foi aceita. Com o modo de perímetro aberto, o controlador recusa trocar de
 * vista ou de nível: nesse caso o estado não muda para a vista pedida (mas reabrir a vista já ativa continua valendo).
 */
function navega(v: OpenView): boolean {
  switch (v.kind) {
    case 'plan': {
      const kind = planKindOf(v);
      // Abrir pela aba/árvore também semeia as anotações de plantas antigas; sem isso o render mostra as do nível,
      // mas as ferramentas com `planId` não encontram nada para selecionar.
      if (kind === 'area' && v.areaPlanId) openAreaPlan(editor.store, v.areaPlanId);
      else editor.selectLevel(v.levelId, kind, null, kind === 'floor' ? (v.planViewId ?? null) : null);
      const s = useUi.getState();
      return s.view === 'plan' && s.levelId === v.levelId && s.planKind === kind && (kind !== 'area' || s.areaPlanId === v.areaPlanId) && (kind !== 'floor' || s.planViewId === (v.planViewId ?? null));
    }
    case '3d':
      editor.setView('3d', v.viewId ?? null);
      return useUi.getState().view === '3d' && (useUi.getState().view3dViewId ?? null) === (v.viewId ?? null);
    case 'section':
      editor.openSection(v.viewId);
      return useUi.getState().view === 'section' && useUi.getState().sectionId === v.viewId;
    case 'sheet':
      if (editor.perimetro.bloqueiaNavegacao()) return false;
      useUi.setState({ view: 'sheet', sheetId: v.sheetId });
      return true;
    case 'detalhe':
      if (editor.perimetro.bloqueiaNavegacao()) return false;
      useUi.setState({ view: 'detalhe', detalheElementId: v.elementId, selection: [], hover: null });
      return true;
    case 'face':
      if (editor.perimetro.bloqueiaNavegacao()) return false;
      useUi.setState({ view: 'face', faceView: { elementId: v.elementId, face: v.face, layer: v.layer } });
      return true;
    case 'render':
      // A view Render é palco inteiro; o modo de perímetro aberto continua recusando trocar de vista.
      if (editor.perimetro.bloqueiaNavegacao()) return false;
      useUi.setState({ view: 'render' });
      return true;
  }
}

/** Abre ou ativa a aba do Estúdio da Face (2D) para o elemento, face e camada escolhidos. */
export function openFaceStudioTab(elementId: Id, face: FaceSlot = 'sideExt', layer: FaceLayerTarget = 'all'): void {
  activateView({ kind: 'face', elementId, face, layer });
}

/**
 * Abre ou ativa uma vista (aba). Plantas passam por `selectLevel`, que já aponta a planta.
 * Garante a aba na lista mesmo quando a vista já é a ativa (caso de reabrir depois de fechar a última aba,
 * em que a vista ativa não muda e a sincronização de `state.ts` não percebe a mudança). A aba só entra se a
 * navegação for aceita: com o modo de perímetro aberto, trocar de vista não pode abrir uma aba nova.
 */
export function activateView(v: OpenView): void {
  // Render desligado na versão (`recursos.ts`): nenhum caminho abre a aba; só avisa na barra de status.
  if (v.kind === 'render' && !renderHabilitado()) {
    useUi.setState({ status: avisoRenderEmBreve(useI18n.getState().lang) });
    return;
  }
  if (!navega(v)) return;
  const s = useUi.getState();
  if (!tabOf(editor.project, v)) return;
  const next = addView(s.openViews, v);
  if (next !== s.openViews) useUi.setState({ openViews: next });
}

/**
 * Fecha uma aba. Qualquer aba fecha, inclusive a última: a área de desenho mostra o estado vazio.
 * Fechar a ativa ativa a vizinha; sem vizinha (lista vazia), limpa a seleção. Fechar uma planta libera o nível.
 */
export function closeTab(target: OpenView): void {
  const s = useUi.getState();
  // `×`/faixa: se houver still vivo, pergunta antes de descartar (`UI §3.4`/E6). Trocar de vista
  // não passa por aqui — a sessão continua viva e a prévia só pausa.
  if (target.kind === 'render' && !fecharAbaRender()) return;
  const ativa = activeViewOf(s);
  const renderAtiva = ativa?.kind === 'render' && target.kind === 'render';
  const r = closeView(s.openViews, target, ativa);
  useUi.setState({ openViews: r.list });
  // Reabrir a aba devolve o mesmo estado da casca (painel, navegação e pausa); só a galeria fecha.
  if (target.kind === 'render') useRenderView.setState({ gallery: false });
  const level = levelToRelease(target);
  if (level) releaseLevel(level);
  if (r.activate) activateView(r.activate);
  else if (r.list.length === 0) {
    useUi.setState({ selection: [], hover: null });
    // Fechar a última aba Render devolve o editor à planta do nível atual (não deixa a vista ativa sem aba).
    if (renderAtiva) activateView({ kind: 'plan', levelId: s.levelId });
  }
}

/** Mantém em openViews só as vistas que o projeto ainda tem. Lista vazia é um estado válido (estado vazio na área de desenho). */
export function dropMissingViews(p: Project): void {
  const cur = useUi.getState();
  const missing = cur.openViews.filter((v) => tabOf(p, v) === null);
  const vista3dSumiu = cur.view === '3d' && !!cur.view3dViewId && !view3dViewOf(p, cur.view3dViewId);
  if (!missing.length && !vista3dSumiu) return;
  let list = cur.openViews;
  for (const v of missing) list = removeView(list, v);
  useUi.setState({ openViews: list, ...(vista3dSumiu ? { view3dViewId: null, selection: [], hover: null } : {}) });
}
