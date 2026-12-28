/* eslint-disable max-lines -- a árvore do navegador reúne os três modos e os nós de vista da mesma apresentação; dividir espalharia a barra, os menus e a busca. */
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { DEFAULT_DISCIPLINE, areaPlansOf, planViewById, planViewsOfLevel, projectSheets, view3DPointOf, view3DPointsUsage, view3dViewOf, type AreaPlan, type Element, type Id, type Level, type Project, type SectionView, type View3DPoint, type View3DView } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { inserirDiagramaNaPrancha } from '../../editor/diagramaUnifilarAcoes.ts';
import { fmtNum, t, useI18n, useT, type Dict, type Lang } from '../../editor/i18n.ts';
import { legendaDePlacasDoNivel, niveisComPlacas, rotuloLegendaDoNivel } from '../../editor/legendaPlacas.ts';
import { duplicateSheetCommand, addSheetAction } from '../../editor/sheetActions.ts';
import { preventivoSheetSetAction } from '../../editor/sheetInsert.ts';
import { moveSheetCommand } from '../../editor/sheetNumbering.ts';
import { cameraOrbitaDaSalva } from '../../editor/vista3dSalva.ts';
import { dragView } from './arraste.ts';
import { EsquemasEDetalhesTree, NoFonte, useFontesDaPrancha } from './ParaPrancha.tsx';
import { createAreaPlansForLevels, openAreaPlan } from '../../editor/areaPlanActions.ts';
import { iconeDaDisciplina } from '../../editor/iconeDaDisciplina.ts';
import { rotuloDaDisciplina } from '../../editor/planViewActions.ts';
import { useUi, type DialogKind } from '../../editor/state.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { identityOfFields, viewKey } from '../../editor/viewIdentity.ts';
import { atualizarPonto3DAction, excluirPonto3DAction, irParaPonto3DAction, renomearPonto3DAction, salvarPonto3DAction } from '../../editor/view3dPointActions.ts';
import { abrirVista3dAction, duplicarVista3dAction, excluirVista3dAction, novaVista3dAction, renomearVista3dAction } from '../../editor/vista3dSalvaAcoes.ts';
import { duplicateViewAction } from '../../editor/sectionViewActions.ts';
import { pedirConfirmacao } from '../../editor/confirmacaoPrompt.ts';
import { Alternar, CampoTexto, Segmentado } from '../kit/index.ts';
import { NivelDePlantas, PlantaDeDisciplinaNode, PlantaPadraoNode, menuDoNivel } from './PlantasDeDisciplina.tsx';
import { DetalhamentosTree } from './Detalhamentos.tsx';
import { chaveDaPreferencia, disciplinaDoNivel, gravarModoDeNavegacao, itemVisivel, lerModoDeNavegacao, marcaDaDisciplina, modoInicial, ordenarDisciplinas, rotuloComContagem, vistasDoProjeto, type ItemVista, type ModoNavegador } from './navModos.ts';
import { Node, type MenuItem } from './Tree.tsx';

/** Diagrama unifilar de um quadro: duplo clique abre a prévia; arrastar leva a vista para a prancha. */
function UnifilarNode({ nome, quadroId, ativaId }: { nome: string; quadroId: Id | null; ativaId: string | null }): ReactElement {
  const { t } = useT();
  const id = `unif:${quadroId ?? 'sem-quadro'}`;
  const rotulo = quadroId === null ? t('m52_sem_quadro') : nome;
  const abrir = (): void => useUi.setState({ dialog: 'diagramaUnifilar', dialogArg: quadroId ?? 'sem-quadro' });
  const inserir = (): void => {
    try {
      const r = inserirDiagramaNaPrancha(editor.store, quadroId);
      say(t('m67_unifilar_inserido', { prancha: r.numero }));
    } catch (e) {
      say(e instanceof Error ? e.message : t('m67_unifilar_erro'));
    }
  };
  return (
    <Node
      id={id}
      label={rotulo}
      icon="schedule"
      bold={ativaId === id}
      mark={marcaDaDisciplina(editor.project, 'eletrico')}
      title={t('m67_unifilar')}
      onOpen={abrir}
      menu={[
        { label: t('btn_open'), run: abrir },
        { label: t('m67_unifilar_inserir'), run: inserir, sep: true },
      ]}
      drag={dragView({ kind: 'unifilar', ...(quadroId === null ? {} : { quadroId }) }, `${t('m67_unifilar')} — ${rotulo}`)}
    />
  );
}

/** Lista dos diagramas unifilares de um conjunto de itens do navegador. */
function DiagramasUnifilares({ itens, ativaId }: { itens: readonly ItemVista[]; ativaId: string | null }): ReactElement {
  return (
    <>
      {itens.flatMap((i) => (i.alvo.kind === 'unifilar' ? [<UnifilarNode key={i.id} nome={i.nome} quadroId={i.alvo.quadroId} ativaId={ativaId} />] : []))}
    </>
  );
}

/** Seções "Vistas (todas)", "Tabelas/Quantidades (todas)" e "Pranchas (todas)" do navegador, no padrão Revit. */

const say = (status: string): void => useUi.setState({ status });
const langAtual = (): Lang => useI18n.getState().lang;

/** Cortes e elevações dos itens (o alvo guarda a chave da vista; a lista preserva a ordem do projeto). */
function secoesDosItens(p: Project, lista: readonly ItemVista[]): SectionView[] {
  const out: SectionView[] = [];
  for (const item of lista) {
    const alvo = item.alvo;
    if (alvo.kind !== 'secao') continue;
    const id = alvo.viewId;
    const view = p.views.find((v) => v.id === id);
    if (view) out.push(view);
  }
  return out;
}

/** Planta de área de um item (ou nada, quando o item é de outro tipo de vista). */
function areaDoItem(p: Project, item: ItemVista): AreaPlan | undefined {
  const alvo = item.alvo;
  if (alvo.kind !== 'area') return undefined;
  const id = alvo.planId;
  return areaPlansOf(p).find((x) => x.id === id);
}

/** Corte ou elevação: duplo clique abre; botão direito oferece abrir, renomear e excluir. */
function SectionNode({ view }: { view: SectionView }): ReactElement {
  const { t } = useT();
  const active = useUi((s) => s.view === 'section' && s.sectionId === view.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(view.name);
  // Enter, Esc e a perda de foco podem disparar em sequência; só o primeiro encerra a edição.
  const editingRef = useRef(false);
  const open = (): void => activateView({ kind: 'section', viewId: view.id });
  const start = (): void => {
    editingRef.current = true;
    setDraft(view.name);
    setEditing(true);
  };
  const finish = (save: boolean): void => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (save && draft.trim() !== view.name) editor.renameView(view.id, draft);
  };
  const label = editing ? (
    <input
      className="input view-rename"
      aria-label={t('cvn_br_rename_aria', { name: view.name })}
      autoFocus
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  ) : view.name;
  const duplicar = (dependent: boolean): void => {
    const r = duplicateViewAction(editor.store, view.id, { dependent });
    if ('error' in r) return say(r.error);
    say(t(dependent ? 'cvn_br_status_view_dependent' : 'cvn_br_status_view_duplicated', { name: r.name }));
  };
  const menu: MenuItem[] = [
    { label: t('btn_open'), run: open },
    { label: t('cvn_br_duplicate'), run: () => duplicar(false) },
    { label: t('cvn_br_duplicate_dependent'), run: () => duplicar(true) },
    { label: t('cvn_br_rename'), run: start },
    { label: t('cvn_br_delete'), run: () => editor.deleteView(view.id), danger: true, sep: true },
  ];
  const dragLabel = view.kind === 'elevation' ? t('cvn_br_drag_elevation', { name: view.name }) : t('cvn_br_drag_section', { name: view.name });
  return <Node id={`view:${view.id}`} label={label} icon={view.kind === 'columnSection' ? 'column' : view.kind === 'section' ? 'section' : 'elevation'} bold={active} mark={marcaDaDisciplina(editor.project, DEFAULT_DISCIPLINE)} title={t('cvn_br_view_title')} onOpen={open} menu={menu} drag={dragView({ kind: 'section', sectionId: view.id }, dragLabel)} />;
}

/** Mostra na barra de status o resultado (ou a recusa) de uma ação de ponto de vista 3D. */
function ponto3DAction(run: () => string | null, ok: string): void {
  const erro = run();
  say(erro ?? ok);
}

/**
 * Ponto de vista 3D salvo (catálogo de câmeras): duplo clique leva o 3D à câmera do ponto; arraste para a prancha;
 * botão direito atualiza com a câmera atual, renomeia (no lugar, como os cortes) ou exclui.
 * Exportado para o teste de marcação (não usa o projeto global: recebe o ponto por propriedade).
 */
export function View3DPointNode({ point, pranchas }: { point: View3DPoint; pranchas: number }): ReactElement {
  const { t, lang } = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(point.name);
  // Enter, Esc e a perda de foco podem disparar em sequência; só o primeiro encerra a edição.
  const editingRef = useRef(false);
  const irPara = (): void => ponto3DAction(() => irParaPonto3DAction(point.id), t('cvn_br_status_go3d', { name: point.name }));
  const start = (): void => {
    editingRef.current = true;
    setDraft(point.name);
    setEditing(true);
  };
  const finish = (save: boolean): void => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (save && draft.trim() !== point.name) ponto3DAction(() => renomearPonto3DAction(editor.store, point.id, draft), t('cvn_br_status_renamed', { name: draft.trim() }));
  };
  const label = editing ? (
    <input
      className="input view-rename"
      aria-label={t('cvn_br_rename_aria', { name: point.name })}
      autoFocus
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  ) : point.name;
  const menu: MenuItem[] = [
    { label: t('cvn_br_go_3d'), run: irPara, hint: t('cvn_br_go_3d_hint') },
    { label: t('cvn_br_update_camera'), run: () => ponto3DAction(() => atualizarPonto3DAction(editor.store, point.id), t('cvn_br_status_camera', { name: point.name })), hint: t('cvn_br_update_camera_hint') },
    { label: t('cvn_br_rename_viewpoint'), run: start },
    {
      label: t('cvn_br_delete'),
      run: () => ponto3DAction(() => excluirPonto3DAction(editor.store, point.id), t('cvn_br_status_deleted')),
      danger: true,
      sep: true,
      hint: pranchas
        ? pranchas === 1
          ? t('cvn_br_used_in_sheets_one', { n: fmtNum(pranchas, 0, lang) })
          : t('cvn_br_used_in_sheets_many', { n: fmtNum(pranchas, 0, lang) })
        : t('cvn_br_not_used'),
    },
  ];
  return (
    <Node
      id={`v3d:${point.id}`}
      label={label}
      icon="cube"
      mark={marcaDaDisciplina(editor.project, DEFAULT_DISCIPLINE)}
      title={t('cvn_br_point_title')}
      onOpen={irPara}
      menu={menu}
      drag={dragView({ kind: '3d', pointId: point.id }, t('cvn_br_drag_3d', { name: point.name }))}
    />
  );
}

/**
 * Vista 3D salva do projeto (`Project.view3dViews`): duplo clique abre na aba `3d:<id>`; o menu duplica, renomeia no
 * lugar ou exclui (com confirmação). Fechar a aba não apaga a vista; excluir não toca no modelo nem no 3D padrão.
 */
export function Vista3dNode({ view }: { view: View3DView }): ReactElement {
  const { t } = useT();
  const active = useUi((s) => s.view === '3d' && s.view3dViewId === view.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(view.name);
  // Enter, Esc e a perda de foco podem disparar em sequência; só o primeiro encerra a edição.
  const editingRef = useRef(false);
  const open = (): void => {
    const erro = abrirVista3dAction(view.id);
    if (erro) say(erro);
  };
  const start = (): void => {
    editingRef.current = true;
    setDraft(view.name);
    setEditing(true);
  };
  const finish = (save: boolean): void => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    const nome = draft.trim();
    if (save && nome !== view.name) say(renomearVista3dAction(editor.store, view.id, nome) ?? t('cvn_br_status_3d_renamed', { name: nome }));
  };
  const duplicar = (): void => {
    const r = duplicarVista3dAction(editor.store, view.id);
    if ('erro' in r) return say(r.erro);
    const nome = view3dViewOf(editor.project, r.id)?.name ?? '';
    say(abrirVista3dAction(r.id) ?? t('cvn_br_status_3d_duplicated', { name: nome }));
  };
  const excluir = (): void => {
    void pedirConfirmacao(t('cvn_br_confirm_delete_3d', { name: view.name })).then((ok) => {
      if (!ok) return;
      say(excluirVista3dAction(editor.store, view.id) ?? t('cvn_br_status_3d_deleted'));
    });
  };
  const label = editing ? (
    <input
      className="input view-rename"
      aria-label={t('cvn_br_rename_aria', { name: view.name })}
      autoFocus
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  ) : view.name;
  const menu: MenuItem[] = [
    { label: t('btn_open'), run: open },
    { label: t('cvn_br_duplicate'), run: duplicar },
    { label: t('cvn_br_rename'), run: start },
    { label: t('cvn_br_delete'), run: excluir, danger: true, sep: true },
  ];
  return <Node id={`v3dv:${view.id}`} label={label} icon="cube" bold={active} mark={marcaDaDisciplina(editor.project, view.discipline ?? DEFAULT_DISCIPLINE)} title={t('cvn_br_3d_saved_title')} onOpen={open} menu={menu} drag={dragView({ kind: '3d', camera: cameraOrbitaDaSalva(view.camera), viewId: view.id }, view.name)} />;
}

/** Nova vista 3D salva com a câmera atual; abre a cópia. */
function novaVista3d(): void {
  const lang = langAtual();
  const r = novaVista3dAction(editor.store);
  if ('erro' in r) return say(r.erro);
  const nome = view3dViewOf(editor.project, r.id)?.name ?? t(lang, 'cvn_br_default_3d_name');
  say(abrirVista3dAction(r.id) ?? t(lang, 'cvn_br_status_3d_created', { name: nome }));
}

/** Salva a câmera da vista 3D viva como ponto novo; o nome padrão (Vista 3D, Vista 3D 2…) renomeia-se no menu do ponto. */
function salvarVista3D(): void {
  const lang = langAtual();
  const r = salvarPonto3DAction(editor.store);
  if ('erro' in r) return say(r.erro);
  say(t(lang, 'cvn_br_status_saved', { name: view3DPointOf(editor.project, r.id)?.name ?? t(lang, 'cvn_br_default_3d_name') }));
}

/** Cria a planta de área de todos os níveis; abre a primeira criada. */
function criarPlantasDeArea(): void {
  const p = editor.project;
  const lang = langAtual();
  const ids = createAreaPlansForLevels(editor.store, p.levels.map((l) => l.id), { scale: 50 });
  if (ids[0]) openAreaPlan(editor.store, ids[0]);
  say(ids.length
    ? ids.length === 1
      ? t(lang, 'cvn_br_status_area_created_one', { n: fmtNum(ids.length, 0, lang) })
      : t(lang, 'cvn_br_status_area_created_many', { n: fmtNum(ids.length, 0, lang) })
    : t(lang, 'cvn_br_status_area_all'));
}

/** Ações de criação que vivem no topo de um ramo de vistas (preservadas nos três modos). */
function acoesDoNavegador(trad: (key: keyof Dict, vars?: Record<string, string | number>) => string): MenuItem[] {
  return [
    { label: trad('cvn_br_levels'), run: () => useUi.setState({ dialog: 'levels' }) },
    { label: trad('cvn_br_create_all_levels'), run: criarPlantasDeArea, sep: true },
    { label: trad('cvn_br_generate_elevations'), run: () => editor.generateElevations(), hint: trad('cvn_br_generate_elevations_hint') },
    { label: trad('cvn_br_3d_new_view'), run: novaVista3d, sep: true, hint: trad('cvn_br_3d_new_view_hint') },
    { label: trad('cvn_br_save_view'), run: salvarVista3D, hint: trad('cvn_br_save_view_hint') },
    { label: trad('dsc_title'), run: () => useUi.setState({ dialog: 'disciplineConfig' }), sep: true },
  ];
}

/** Nó do 3D padrão, com a disciplina de trabalho do projeto para a marca de cor. */
function No3DPadrao({ ativaId }: { ativaId: string | null }): ReactElement {
  const { t } = useT();
  const p = editor.project;
  return (
    <Node
      id="v:3d"
      label={t('cvn_br_3d_default')}
      icon="cube"
      bold={ativaId === '3d'}
      mark={marcaDaDisciplina(p, p.view3d?.discipline ?? DEFAULT_DISCIPLINE)}
      onOpen={() => activateView({ kind: '3d' })}
      menu={[
        { label: t('btn_open'), run: () => activateView({ kind: '3d' }) },
        { label: t('cvn_br_3d_new_view'), run: novaVista3d, sep: true, hint: t('cvn_br_3d_new_view_hint') },
      ]}
      drag={dragView({ kind: '3d' }, t('cvn_br_3d_default'))}
    />
  );
}

/** Planta de cobertura de um nível. */
function NoCobertura({ level, ativaId }: { level: Level; ativaId: string | null }): ReactElement {
  const { t } = useT();
  const id = viewKey({ kind: 'plan', levelId: level.id, planKind: 'roof' });
  const open = (): void => activateView({ kind: 'plan', levelId: level.id, planKind: 'roof' });
  return (
    <Node
      id={id}
      label={level.name}
      icon="roof"
      bold={ativaId === id}
      mark={marcaDaDisciplina(editor.project, disciplinaDoNivel(level))}
      title={t('cvn_br_roof_plan_title', { level: level.name })}
      onOpen={open}
      menu={[
        { label: t('btn_open'), run: open },
        { label: t('cvn_br_levels'), run: () => useUi.setState({ dialog: 'levels' }), sep: true },
      ]}
    />
  );
}

/** Planta de área do projeto. */
function NoArea({ plan, ativaId }: { plan: AreaPlan; ativaId: string | null }): ReactElement {
  const { t } = useT();
  const id = viewKey({ kind: 'plan', levelId: plan.levelId, planKind: 'area', areaPlanId: plan.id });
  const open = (): void => activateView({ kind: 'plan', levelId: plan.levelId, planKind: 'area', areaPlanId: plan.id });
  const level = editor.project.levels.find((l) => l.id === plan.levelId);
  return (
    <Node
      id={id}
      label={plan.name}
      icon="plan"
      bold={ativaId === id}
      mark={marcaDaDisciplina(editor.project, level ? disciplinaDoNivel(level) : DEFAULT_DISCIPLINE)}
      title={t('cvn_br_area_plan_title')}
      onOpen={open}
      drag={dragView({ kind: 'areaPlan', planId: plan.id }, t('cvn_br_drag_area', { name: plan.name }))}
      menu={[
        { label: t('btn_open'), run: open },
        { label: t('cvn_br_delete'), run: () => editor.store.exec({ type: 'removeAreaPlan', id: plan.id }, t('cvn_br_undo_delete_area')), danger: true, sep: true },
      ]}
    />
  );
}

/** Conteúdo do grupo de vistas 3D (padrão, salvas e pontos de vista), já filtrado. */
function Conteudo3D({ itens, ativaId }: { itens: readonly ItemVista[]; ativaId: string | null }): ReactElement {
  const p = editor.project;
  const padrao = itens.some((i) => i.tipo === '3d');
  const salvas = itens.flatMap((i) => (i.alvo.kind === 'vista3d' ? [view3dViewOf(p, i.alvo.viewId)] : [])).filter((v): v is View3DView => !!v);
  const pontos = itens.flatMap((i) => (i.alvo.kind === 'ponto3d' ? [view3DPointOf(p, i.alvo.pointId)] : [])).filter((v): v is View3DPoint => !!v);
  return (
    <>
      {padrao ? <No3DPadrao ativaId={ativaId} /> : null}
      {salvas.map((v) => <Vista3dNode key={v.id} view={v} />)}
      {pontos.map((pt) => <View3DPointNode key={pt.id} point={pt} pranchas={view3DPointsUsage(p, pt.id).length} />)}
    </>
  );
}

/** Nó de grupo com contagem no rótulo ("Cortes (3)") e aberto só quando pedido. */
function GrupoVistas({ id, rotulo, n, icon, abrir, menu, empty, children }: { id: string; rotulo: string; n: number; icon?: string; abrir: boolean; menu?: MenuItem[]; empty?: string; children?: ReactNode }): ReactElement {
  return <Node id={id} label={rotuloComContagem(rotulo, n)} icon={icon} group open={abrir} menu={menu} empty={empty}>{children}</Node>;
}

/** Plantas de piso de um nível, respeitando busca/filtro (a padrão só aparece quando passa neles). */
function PlanosDoNivel({ level, itens, idSufixo, abrir, ativaId }: { level: Level; itens: readonly ItemVista[]; idSufixo?: string; abrir: boolean; ativaId: string | null }): ReactElement | null {
  const doNivel = itens.filter((i) => i.nivelId === level.id && (i.tipo === 'plano' || i.tipo === 'planta'));
  if (!doNivel.length) return null;
  const plans = doNivel.flatMap((i) => {
    if (i.alvo.kind !== 'planta') return [];
    const plan = planViewById(editor.project, i.alvo.planId);
    return plan ? [plan] : [];
  });
  return <NivelDePlantas level={level} plans={plans} incluirPadrao={doNivel.some((i) => i.tipo === 'plano')} idSufixo={idSufixo} abrir={abrir || doNivel.some((i) => i.id === ativaId)} contagem={doNivel.length} />;
}

export interface PropsModoVistas {
  busca: string;
  soForaDePrancha: boolean;
  ativaId: string | null;
}

/** Por tipo de vista: o navegador de sempre (plantas, 3D, coberturas, áreas, elevações, cortes). */
export function VistasPorTipo({ busca, soForaDePrancha, ativaId }: PropsModoVistas): ReactElement {
  const { t } = useT();
  const p = useProject();
  const itens = useMemo(() => vistasDoProjeto(p).filter((i) => itemVisivel(i, busca, soForaDePrancha)), [p, busca, soForaDePrancha]);
  const planos = itens.filter((i) => i.tipo === 'plano' || i.tipo === 'planta');
  const coberturas = itens.filter((i) => i.tipo === 'cobertura');
  const areas = itens.filter((i) => i.tipo === 'area');
  const elevacoes = itens.filter((i) => i.tipo === 'elevacao');
  const cortes = itens.filter((i) => i.tipo === 'corte');
  const unifilares = itens.filter((i) => i.tipo === 'unifilar');
  const vistas3d = itens.filter((i) => i.tipo === '3d' || i.tipo === 'vista3d' || i.tipo === 'ponto3d');
  const mostrarVazio = !busca && !soForaDePrancha;
  const mostrar = (n: number): boolean => n > 0 || mostrarVazio;
  const abrir = (lista: readonly ItemVista[]): boolean => !!busca || lista.some((i) => i.id === ativaId);
  const menuNiveis: MenuItem[] = [{ label: t('cvn_br_levels'), run: () => useUi.setState({ dialog: 'levels' }) }];
  if (itens.length === 0) return <p className="btree-empty" role="status">{t('nav_no_results')}</p>;
  return (
    <>
      {mostrar(planos.length) ? (
        <GrupoVistas id="g:plans" rotulo={t('cvn_br_floor_plans_node')} n={planos.length} icon="levels" abrir={abrir(planos)} menu={menuNiveis}>
          {p.levels.map((l) => <PlanosDoNivel key={l.id} level={l} itens={planos} abrir={!!busca} ativaId={ativaId} />)}
        </GrupoVistas>
      ) : null}
      {mostrar(vistas3d.length) ? (
        <GrupoVistas id="g:3d" rotulo={t('cvn_br_3d_saved_group')} n={vistas3d.length} icon="cube" abrir={abrir(vistas3d)} menu={[
          { label: t('cvn_br_3d_new_view'), run: novaVista3d, hint: t('cvn_br_3d_new_view_hint') },
          { label: t('cvn_br_save_view'), run: salvarVista3D, sep: true, hint: t('cvn_br_save_view_hint') },
        ]}>
          <Conteudo3D itens={vistas3d} ativaId={ativaId} />
        </GrupoVistas>
      ) : null}
      {mostrar(coberturas.length) ? (
        <GrupoVistas id="g:roofs" rotulo={t('cvn_br_roof_plans_node')} n={coberturas.length} icon="roof" abrir={abrir(coberturas)} menu={menuNiveis}>
          {p.levels.map((l) => (coberturas.some((i) => i.nivelId === l.id) ? <NoCobertura key={l.id} level={l} ativaId={ativaId} /> : null))}
        </GrupoVistas>
      ) : null}
      {mostrar(areas.length) ? (
        <GrupoVistas id="g:area" rotulo={t('cvn_br_area_plans_node')} n={areas.length} icon="plan" abrir={abrir(areas)} menu={[{ label: t('cvn_br_create_all_levels'), run: criarPlantasDeArea }]} empty={t('cvn_br_area_empty')}>
          {areas.flatMap((i) => {
            const ap = areaDoItem(p, i);
            return ap ? [<NoArea key={ap.id} plan={ap} ativaId={ativaId} />] : [];
          })}
        </GrupoVistas>
      ) : null}
      {unifilares.length ? (
        <GrupoVistas id="g:unifilar" rotulo={t('m67_unifilar_node')} n={unifilares.length} icon="schedule" abrir={abrir(unifilares)}>
          <DiagramasUnifilares itens={unifilares} ativaId={ativaId} />
        </GrupoVistas>
      ) : null}
      {mostrar(elevacoes.length) ? (
        <GrupoVistas id="g:elev" rotulo={t('cvn_br_elevations_node')} n={elevacoes.length} abrir={abrir(elevacoes)} menu={[{ label: t('cvn_br_generate_elevations'), run: () => editor.generateElevations(), hint: t('cvn_br_generate_elevations_hint') }]} empty={t('cvn_br_elevations_empty')}>
          {secoesDosItens(p, elevacoes).map((v) => <SectionNode key={v.id} view={v} />)}
        </GrupoVistas>
      ) : null}
      {mostrar(cortes.length) ? (
        <GrupoVistas id="g:sections" rotulo={t('cvn_br_sections_node')} n={cortes.length} abrir={abrir(cortes)} empty={t('cvn_br_sections_empty')}>
          {secoesDosItens(p, cortes).map((v) => <SectionNode key={v.id} view={v} />)}
        </GrupoVistas>
      ) : null}
    </>
  );
}

/** Um ramo do modo "Por disciplina": plantas, coberturas, áreas, cortes, elevações e 3D daquela disciplina. */
function DisciplinaNode({ disciplina, itens, ativaId, busca }: { disciplina: string; itens: readonly ItemVista[]; ativaId: string | null; busca: string }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const planos = itens.filter((i) => i.tipo === 'plano' || i.tipo === 'planta');
  const coberturas = itens.filter((i) => i.tipo === 'cobertura');
  const areas = itens.filter((i) => i.tipo === 'area');
  const elevacoes = itens.filter((i) => i.tipo === 'elevacao');
  const cortes = itens.filter((i) => i.tipo === 'corte');
  const unifilares = itens.filter((i) => i.tipo === 'unifilar');
  const vistas3d = itens.filter((i) => i.tipo === '3d' || i.tipo === 'vista3d' || i.tipo === 'ponto3d');
  const abrir = !!busca || itens.some((i) => i.id === ativaId);
  return (
    <Node id={`g:navdisc:${disciplina}`} label={rotuloComContagem(rotuloDaDisciplina(p, lang, disciplina), itens.length)} icon={iconeDaDisciplina(disciplina)} group open={abrir} menu={acoesDoNavegador(t)}>
      {planos.length ? (
        <GrupoVistas id={`g:navdisc-plan:${disciplina}`} rotulo={t('cvn_br_floor_plans_node')} n={planos.length} icon="levels" abrir={!!busca || planos.some((i) => i.id === ativaId)}>
          {p.levels.map((l) => <PlanosDoNivel key={l.id} level={l} itens={planos} idSufixo={`:d:${disciplina}`} abrir={!!busca} ativaId={ativaId} />)}
        </GrupoVistas>
      ) : null}
      {coberturas.length ? (
        <GrupoVistas id={`g:navdisc-roof:${disciplina}`} rotulo={t('cvn_br_roof_plans_node')} n={coberturas.length} icon="roof" abrir={!!busca || coberturas.some((i) => i.id === ativaId)}>
          {p.levels.map((l) => (coberturas.some((i) => i.nivelId === l.id) ? <NoCobertura key={l.id} level={l} ativaId={ativaId} /> : null))}
        </GrupoVistas>
      ) : null}
      {areas.length ? (
        <GrupoVistas id={`g:navdisc-area:${disciplina}`} rotulo={t('cvn_br_area_plans_node')} n={areas.length} icon="plan" abrir={!!busca || areas.some((i) => i.id === ativaId)} menu={[{ label: t('cvn_br_create_all_levels'), run: criarPlantasDeArea }]}>
          {areas.flatMap((i) => {
            const ap = areaDoItem(p, i);
            return ap ? [<NoArea key={ap.id} plan={ap} ativaId={ativaId} />] : [];
          })}
        </GrupoVistas>
      ) : null}
      {unifilares.length ? (
        <GrupoVistas id={`g:navdisc-unif:${disciplina}`} rotulo={t('m67_unifilar_node')} n={unifilares.length} icon="schedule" abrir={!!busca || unifilares.some((i) => i.id === ativaId)}>
          <DiagramasUnifilares itens={unifilares} ativaId={ativaId} />
        </GrupoVistas>
      ) : null}
      {cortes.length ? (
        <GrupoVistas id={`g:navdisc-sections:${disciplina}`} rotulo={t('cvn_br_sections_node')} n={cortes.length} abrir={!!busca || cortes.some((i) => i.id === ativaId)}>
          {secoesDosItens(p, cortes).map((v) => <SectionNode key={v.id} view={v} />)}
        </GrupoVistas>
      ) : null}
      {elevacoes.length ? (
        <GrupoVistas id={`g:navdisc-elev:${disciplina}`} rotulo={t('cvn_br_elevations_node')} n={elevacoes.length} abrir={!!busca || elevacoes.some((i) => i.id === ativaId)} menu={[{ label: t('cvn_br_generate_elevations'), run: () => editor.generateElevations(), hint: t('cvn_br_generate_elevations_hint') }]}>
          {secoesDosItens(p, elevacoes).map((v) => <SectionNode key={v.id} view={v} />)}
        </GrupoVistas>
      ) : null}
      {vistas3d.length ? (
        <GrupoVistas id={`g:navdisc-3d:${disciplina}`} rotulo={t('cvn_br_3d_saved_group')} n={vistas3d.length} icon="cube" abrir={!!busca || vistas3d.some((i) => i.id === ativaId)} menu={[
          { label: t('cvn_br_3d_new_view'), run: novaVista3d, hint: t('cvn_br_3d_new_view_hint') },
          { label: t('cvn_br_save_view'), run: salvarVista3D, sep: true, hint: t('cvn_br_save_view_hint') },
        ]}>
          <Conteudo3D itens={vistas3d} ativaId={ativaId} />
        </GrupoVistas>
      ) : null}
    </Node>
  );
}

/** Por disciplina: cada disciplina do projeto com as vistas dela, na ordem do projeto. */
export function VistasPorDisciplina({ busca, soForaDePrancha, ativaId }: PropsModoVistas): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const itens = useMemo(() => vistasDoProjeto(p).filter((i) => itemVisivel(i, busca, soForaDePrancha)), [p, busca, soForaDePrancha]);
  const disciplinas = ordenarDisciplinas(p, itens, lang);
  if (itens.length === 0) return <p className="btree-empty" role="status">{t('nav_no_results')}</p>;
  return (
    <>
      {disciplinas.map((d) => {
        const daDisciplina = itens.filter((i) => i.disciplina === d);
        return <DisciplinaNode key={d} disciplina={d} itens={daDisciplina} ativaId={ativaId} busca={busca} />;
      })}
    </>
  );
}

/** Por pavimento: cada nível com as plantas (padrão, de disciplina, cobertura e área) dele. */
export function VistasPorPavimento({ busca, soForaDePrancha, ativaId }: PropsModoVistas): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const itens = useMemo(() => vistasDoProjeto(p).filter((i) => itemVisivel(i, busca, soForaDePrancha)), [p, busca, soForaDePrancha]);
  const semNivel = itens.filter((i) => i.nivelId === undefined);
  const algumNivel = p.levels.some((l) => itens.some((i) => i.nivelId === l.id));
  const abrirSemNivel = !!busca || semNivel.some((i) => i.id === ativaId);
  const cortes = semNivel.filter((i) => i.tipo === 'corte');
  const elevacoes = semNivel.filter((i) => i.tipo === 'elevacao');
  const unifilares = semNivel.filter((i) => i.tipo === 'unifilar');
  const vistas3d = semNivel.filter((i) => i.tipo === '3d' || i.tipo === 'vista3d' || i.tipo === 'ponto3d');
  if (!algumNivel && semNivel.length === 0) return <p className="btree-empty" role="status">{t('nav_no_results')}</p>;
  return (
    <>
      {p.levels.map((l) => {
        const doNivel = itens.filter((i) => i.nivelId === l.id);
        if (!doNivel.length) return null;
        const padrao = doNivel.some((i) => i.tipo === 'plano');
        const planos = doNivel.flatMap((i) => {
          if (i.alvo.kind !== 'planta') return [];
          const plan = planViewById(p, i.alvo.planId);
          return plan ? [plan] : [];
        });
        const cobertura = doNivel.some((i) => i.tipo === 'cobertura');
        const areas = doNivel.flatMap((i) => {
          const ap = areaDoItem(p, i);
          return ap ? [ap] : [];
        });
        return (
          <Node key={l.id} id={`g:navpav:${l.id}`} label={rotuloComContagem(l.name, doNivel.length)} icon="plan" group open={!!busca || doNivel.some((i) => i.id === ativaId)} menu={menuDoNivel(l.id, lang)}>
            {padrao ? <PlantaPadraoNode level={l} plans={planViewsOfLevel(p, l.id)} /> : null}
            {planos.map((plan) => <PlantaDeDisciplinaNode key={plan.id} plan={plan} />)}
            {cobertura ? <NoCobertura level={l} ativaId={ativaId} /> : null}
            {areas.map((ap) => <NoArea key={ap.id} plan={ap} ativaId={ativaId} />)}
          </Node>
        );
      })}
      {semNivel.length || (!busca && !soForaDePrancha) ? (
        <Node id="g:navsem-pav" label={rotuloComContagem(t('nav_no_level'), semNivel.length)} icon="levels" group open={abrirSemNivel} menu={acoesDoNavegador(t)}>
          {cortes.length ? (
            <GrupoVistas id="g:navsem-sections" rotulo={t('cvn_br_sections_node')} n={cortes.length} abrir={abrirSemNivel}>
              {secoesDosItens(p, cortes).map((v) => <SectionNode key={v.id} view={v} />)}
            </GrupoVistas>
          ) : null}
          {unifilares.length ? (
            <GrupoVistas id="g:navsem-unif" rotulo={t('m67_unifilar_node')} n={unifilares.length} icon="schedule" abrir={abrirSemNivel}>
              <DiagramasUnifilares itens={unifilares} ativaId={ativaId} />
            </GrupoVistas>
          ) : null}
          {elevacoes.length ? (
            <GrupoVistas id="g:navsem-elev" rotulo={t('cvn_br_elevations_node')} n={elevacoes.length} abrir={abrirSemNivel} menu={[{ label: t('cvn_br_generate_elevations'), run: () => editor.generateElevations(), hint: t('cvn_br_generate_elevations_hint') }]}>
              {secoesDosItens(p, elevacoes).map((v) => <SectionNode key={v.id} view={v} />)}
            </GrupoVistas>
          ) : null}
          {vistas3d.length ? (
            <GrupoVistas id="g:navsem-3d" rotulo={t('cvn_br_3d_saved_group')} n={vistas3d.length} icon="cube" abrir={abrirSemNivel} menu={[
              { label: t('cvn_br_3d_new_view'), run: novaVista3d, hint: t('cvn_br_3d_new_view_hint') },
              { label: t('cvn_br_save_view'), run: salvarVista3D, sep: true, hint: t('cvn_br_save_view_hint') },
            ]}>
              <Conteudo3D itens={vistas3d} ativaId={ativaId} />
            </GrupoVistas>
          ) : null}
        </Node>
      ) : null}
    </>
  );
}

/** Barra do topo: modo de organização, busca por nome e o filtro "Só vistas fora de prancha". */
function BarraDoNavegador({ modo, onModo, busca, onBusca, soForaDePrancha, onSoFora }: { modo: ModoNavegador; onModo: (m: ModoNavegador) => void; busca: string; onBusca: (v: string) => void; soForaDePrancha: boolean; onSoFora: (v: boolean) => void }): ReactElement {
  const { t } = useT();
  return (
    <div className="bnav-barra" role="group" aria-label={t('nav_views_aria')}>
      <div className="bnav-opcoes">
        <Segmentado
          value={modo}
          onChange={onModo}
          ariaLabel={t('nav_modes_aria')}
          opcoes={[
            { valor: 'tipo', rotulo: t('nav_mode_type_short'), titulo: t('nav_mode_type') },
            { valor: 'disciplina', rotulo: t('nav_mode_discipline_short'), titulo: t('nav_mode_discipline') },
            { valor: 'pavimento', rotulo: t('nav_mode_level_short'), titulo: t('nav_mode_level') },
          ]}
        />
      </div>
      <CampoTexto id="nav-busca-vistas" value={busca} onCommit={onBusca} onChange={onBusca} placeholder={t('nav_search_placeholder')} ariaLabel={t('nav_search_aria')} />
      <div className="bnav-filtro">
        <Alternar checked={soForaDePrancha} onChange={onSoFora}>{t('nav_only_unsheeted')}</Alternar>
      </div>
    </div>
  );
}

/** Legendas elétricas e de incêndio dos pavimentos sem placas: só se arrastam para a folha. */
function OutrasLegendas({ comPlacas }: { comPlacas: readonly Id[] }): ReactElement {
  const { grupos } = useFontesDaPrancha();
  const fontes = grupos.find((g) => g.tipo === 'legend')?.fontes ?? [];
  return <>{fontes.filter((f) => f.view.kind !== 'mepLegend' || !comPlacas.includes(f.view.levelId ?? '')).map((f) => <NoFonte key={f.key} fonte={f} />)}</>;
}

/** Legendas do projeto: uma de sinalização por pavimento com placas; o duplo clique coloca na prancha (mesmo número da chamada). */
function NoLegendas(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const niveis = useMemo(() => niveisComPlacas(p), [p]);
  return (
    <Node id="g:legends" label={rotuloComContagem(t('cvn_br_legends_node'), niveis.length)} group empty={t('m99_legenda_nenhuma')}>
      {niveis.map((n) => (
        <Node key={n.levelId} id={`legend:${n.levelId}`} label={rotuloLegendaDoNivel(lang, n.nome)} icon="schedule" title={t('m99_legenda_no', { nivel: n.nome })} onOpen={() => legendaDePlacasDoNivel(editor.store, n.levelId)} drag={dragView({ kind: 'mepLegend', levelId: n.levelId }, rotuloLegendaDoNivel(lang, n.nome))} />
      ))}
      <OutrasLegendas comPlacas={niveis.map((n) => n.levelId)} />
    </Node>
  );
}

export function ViewsTree(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const view = useUi((s) => s.view);
  const sectionId = useUi((s) => s.sectionId);
  const view3dViewId = useUi((s) => s.view3dViewId);
  const detalheElementId = useUi((s) => s.detalheElementId);
  const levelId = useUi((s) => s.levelId);
  const planKind = useUi((s) => s.planKind);
  const areaPlanId = useUi((s) => s.areaPlanId);
  const planViewId = useUi((s) => s.planViewId);
  const chave = chaveDaPreferencia(p.name, editor.fileName);
  const [modoSalvo, setModoSalvo] = useState<ModoNavegador | null>(() => lerModoDeNavegacao(chave));
  useEffect(() => setModoSalvo(lerModoDeNavegacao(chave)), [chave]);
  const [busca, setBusca] = useState('');
  const [soForaDePrancha, setSoForaDePrancha] = useState(false);
  const modo = modoSalvo ?? modoInicial(p);
  const ativaId = useMemo(() => {
    const id = identityOfFields({ view, levelId, sectionId, planKind, areaPlanId, planViewId, view3dViewId, detalheElementId });
    return id ? viewKey(id) : null;
  }, [view, levelId, sectionId, planKind, areaPlanId, planViewId, view3dViewId, detalheElementId]);
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const no = raiz.current?.querySelector<HTMLElement>(`[data-node="${ativaId}"]`);
    no?.scrollIntoView?.({ block: 'nearest' });
  }, [ativaId, modo]);
  const trocarModo = (m: ModoNavegador): void => {
    gravarModoDeNavegacao(chave, m);
    setModoSalvo(m);
  };
  return (
    <div ref={raiz} className="bnav-raiz" role="none">
      <BarraDoNavegador modo={modo} onModo={trocarModo} busca={busca} onBusca={setBusca} soForaDePrancha={soForaDePrancha} onSoFora={setSoForaDePrancha} />
      <Node id="g:views" label={t('views_all')} icon="levels" group open>
        {modo === 'tipo' ? <VistasPorTipo busca={busca} soForaDePrancha={soForaDePrancha} ativaId={ativaId} /> : modo === 'disciplina' ? <VistasPorDisciplina busca={busca} soForaDePrancha={soForaDePrancha} ativaId={ativaId} /> : <VistasPorPavimento busca={busca} soForaDePrancha={soForaDePrancha} ativaId={ativaId} />}
        <Node id="g:ceilings" label={rotuloComContagem(t('cvn_br_ceiling_plans_node'), 0)} icon="plan" group empty={t('cvn_br_ceiling_empty')} />
        <Node id="g:draft" label={rotuloComContagem(t('cvn_br_drafting_node'), 0)} group empty={t('cvn_br_not_available')} />
        <NoLegendas />
        <DetalhamentosTree />
        <EsquemasEDetalhesTree />
      </Node>
    </div>
  );
}

/** Janela de tabela do navegador -> quadro correspondente na prancha (chave de `gruposDeVistas`). */
const FONTE_DA_TABELA: Readonly<Record<string, string>> = {
  roomSchedule: 'sched:rooms',
  stairSchedule: 'sched:stairs',
  rampSchedule: 'sched:ramps',
  guardaCorpoSchedule: 'sched:railings',
  ceilingSchedule: 'sched:ceilings',
  slabSchedule: 'sched:slabs',
  schedule: 'sched:walls',
  floorSchedule: 'sched:floors',
  openingSchedule: 'sched:openings',
  roofSchedule: 'sched:roofs',
  quantitativosEletricos: 'table:eletrico',
  quantitativosHidraulicos: 'table:hidraulico',
};

/** Tabelas do projeto: o duplo clique abre o diálogo (as colunas e a exportação CSV ficam nele). */
function LinhasDeTabelas(): ReactElement {
  const { fontes } = useFontesDaPrancha();
  const { t, lang } = useT();
  const p = useProject();
  // Uma passada por versão dos elementos (a tabela pedia a contagem com 15 varreduras a cada edição do projeto).
  const porKind = useMemo(() => {
    const m = new Map<Element['kind'], number>();
    for (const e of Object.values(p.elements)) m.set(e.kind, (m.get(e.kind) ?? 0) + 1);
    return m;
  }, [p.elements]);
  const count = (...kinds: Array<Element['kind']>): number => kinds.reduce((s, k) => s + (porKind.get(k) ?? 0), 0);
  const rows: Array<{ label: string; dialog: DialogKind; n: number }> = [
    { label: t('cvn_br_sched_rooms'), dialog: 'roomSchedule', n: count('room') },
    { label: t('cvn_br_sched_stairs'), dialog: 'stairSchedule', n: count('stair') },
    { label: t('cvn_br_sched_ramps'), dialog: 'rampSchedule', n: count('ramp') },
    { label: lang === 'en' ? 'Railings' : 'Guarda-corpos', dialog: 'guardaCorpoSchedule', n: count('railing') },
    { label: t('cvn_br_sched_ceilings'), dialog: 'ceilingSchedule', n: count('ceiling') },
    { label: t('cvn_br_sched_slabs'), dialog: 'slabSchedule', n: count('slab') },
    { label: t('cvn_br_sched_walls'), dialog: 'schedule', n: count('wall') },
    { label: t('cvn_br_sched_floors'), dialog: 'floorSchedule', n: count('floor') },
    { label: t('cvn_br_sched_openings'), dialog: 'openingSchedule', n: count('door', 'window') },
    { label: t('cvn_br_sched_roofs'), dialog: 'roofSchedule', n: count('roof') },
    { label: t('veg_menu_schedule'), dialog: 'vegetacaoSchedule', n: count('planta', 'espalhamento') },
    { label: t('sched_title_column'), dialog: 'columnSchedule', n: count('column') },
    { label: t('sched_title_beam'), dialog: 'beamSchedule', n: count('beam') },
    { label: t('sched_title_footing'), dialog: 'footingSchedule', n: count('footing') },
    // Tabelas MEP (G4): abrem as mesmas janelas da faixa e também podem ir para a prancha em "Inserir vistas".
    { label: t('cvs_ins_load_name'), dialog: 'quadroDeCargas', n: Object.keys(p.circuitosEletricos ?? {}).length },
    { label: t('cvs_ins_table_electrical'), dialog: 'quantitativosEletricos', n: count('component') },
    { label: t('cvs_ins_table_hydraulic'), dialog: 'quantitativosHidraulicos', n: count('component') },
  ];
  const daLinha = new Set(Object.values(FONTE_DA_TABELA));
  // Quadros que vão em prancha e não têm janela própria (áreas, aço, cargas por quadro, preventivo...).
  const outros = [...fontes.values()].filter((f) => !daLinha.has(f.key) && /^(sched|table|load|preventivo):/.test(f.key));
  return (
    <>
      {rows.map((r) => {
        const open = (): void => useUi.setState({ dialog: r.dialog, dialogArg: null });
        const title = r.n === 1
          ? t('cvn_br_sched_count_one', { n: fmtNum(r.n, 0, lang) })
          : t('cvn_br_sched_count_many', { n: fmtNum(r.n, 0, lang) });
        const fonte = fontes.get(FONTE_DA_TABELA[r.dialog ?? ''] ?? '');
        return <Node key={r.dialog} id={`sch:${r.dialog}`} label={r.label} icon="schedule" title={fonte ? `${title} · ${t('cvn_br_drag_hint')}` : title} onOpen={open} menu={[{ label: t('btn_open'), run: open }]} {...(fonte ? { drag: dragView(fonte.view, r.label) } : {})} />;
      })}
      {outros.map((f) => <NoFonte key={f.key} fonte={f} />)}
    </>
  );
}

export function SchedulesTree(): ReactElement {
  const { t } = useT();
  return (
    <Node id="g:schedules" label={t('cvn_br_schedules_node')} icon="schedule" group>
      <LinhasDeTabelas />
    </Node>
  );
}

const openSheet = (id: string): void => activateView({ kind: 'sheet', sheetId: id });

/** Executa uma ação de prancha e mostra o resultado (ou o motivo da recusa) na barra de status. */
function sheetAction(run: () => void, ok: string): void {
  try {
    run();
    say(ok);
  } catch (e) {
    say(e instanceof Error ? e.message : t(useI18n.getState().lang, 'cvn_vp_operation_refused'));
  }
}

export function SheetsTree(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const view = useUi((s) => s.view);
  const sheetId = useUi((s) => s.sheetId);
  const sheets = projectSheets(p);
  /** Troca a prancha com a vizinha; no limite, avisa na barra de status. */
  const move = (id: string, delta: -1 | 1): void => {
    const cmd = moveSheetCommand(p, id, delta);
    if (!cmd) return say(delta < 0 ? t('cvn_br_sheet_first') : t('cvn_br_sheet_last'));
    sheetAction(() => editor.store.exec(cmd, delta < 0 ? t('cvn_br_undo_sheet_up') : t('cvn_br_undo_sheet_down')), delta < 0 ? t('cvn_br_sheet_moved_up') : t('cvn_br_sheet_moved_down'));
  };
  return (
    <Node
      id="g:sheets"
      label={t('cvn_br_sheets_node')}
      icon="sheet"
      group
      empty={t('cvn_br_sheets_empty')}
      menu={[
        { label: t('cvn_br_new_sheet'), run: () => sheetAction(() => openSheet(addSheetAction(editor.store)), t('cvn_br_sheet_created')) },
        {
          label: t('prevp_new_sheet_set'),
          run: () => {
            try {
              const ids = preventivoSheetSetAction(editor.store);
              const first = ids[0];
              if (first) openSheet(first);
              say(t('prevp_sheet_set_done', { n: ids.length }));
            } catch (e) {
              say(e instanceof Error ? e.message : t('cvn_vp_operation_refused'));
            }
          },
        },
        { label: t('selo_data_open'), run: () => useUi.setState({ dialog: 'titleData', dialogArg: null }) },
        { label: t('prn29_sheet_templates'), run: () => useUi.setState({ dialog: 'sheetTemplates', dialogArg: null }) },
        { label: t('prn29_stamp_editor'), run: () => useUi.setState({ dialog: 'stampEditor', dialogArg: null }) },
        { label: t('cvn_br_renumber_sheets'), disabled: sheets.length === 0, run: () => useUi.setState({ dialog: 'renumberSheets', dialogArg: null }) },
      ]}
    >
      {sheets.length
        ? sheets.map((sh, i) => (
            <Node
              key={sh.id}
              id={viewKey({ kind: 'sheet', sheetId: sh.id })}
              label={`${sh.number} - ${sh.name}`}
              icon="sheet"
              bold={view === 'sheet' && sheetId === sh.id}
              title={t('cvn_br_sheet_title', { size: sh.size, disc: sh.discipline ? ` · ${sh.discipline}` : '' })}
              onOpen={() => openSheet(sh.id)}
              menu={[
                { label: t('btn_open'), run: () => openSheet(sh.id) },
                { label: t('cvn_br_sheet_props'), run: () => useUi.setState({ dialog: 'sheet', dialogArg: sh.id }) },
                { label: t('cvn_br_move_up'), disabled: i === 0, run: () => move(sh.id, -1), sep: true },
                { label: t('cvn_br_move_down'), disabled: i === sheets.length - 1, run: () => move(sh.id, 1) },
                { label: t('cvn_br_issue_revision'), run: () => useUi.setState({ dialog: 'revision', dialogArg: sh.id }) },
                { label: t('prn29_swap_template'), run: () => useUi.setState({ dialog: 'sheetTemplates', dialogArg: sh.id }) },
                { label: t('prn29_layout_free'), run: () => useUi.setState({ dialog: 'sheetLayout', dialogArg: sh.id }) },
                { label: t('cvn_br_duplicate'), sep: true, run: () => sheetAction(() => { const c = duplicateSheetCommand(p, sh.id); if (c) editor.store.exec(c, t('cvn_br_undo_duplicate_sheet')); }, t('cvn_br_sheet_duplicated')) },
                { label: t('cvn_br_delete'), danger: true, run: () => sheetAction(() => editor.store.exec({ type: 'removeSheet', id: sh.id }, t('cvn_br_undo_delete_sheet')), t('cvn_br_sheet_deleted')) },
              ]}
            />
          ))
        : undefined}
    </Node>
  );
}
