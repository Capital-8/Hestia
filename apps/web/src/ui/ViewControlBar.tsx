import type { ReactElement } from 'react';
import { disciplineLabel, disciplinasDoProjeto, isBuiltinDiscipline, PLAN_VISUAL_STYLES, planGraphicsOf, planOf, sectionGraphicsOf, type Discipline, type View3DSettings, type ViewGraphics } from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { editPlanGraphics, editSectionGraphics, editView3dAtual, showLevelsOn, type GraphicsEdit } from '../editor/graphicsActions.ts';
import { planTonesDialogTarget, planViewIdDe } from '../editor/viewIdentity.ts';
import { view3dSettingsOf } from '../editor/vista3dSalva.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { resetTemporaryHidden, temporaryHideActive, temporaryHideSelection, toggleRevealHidden, visibilityOf } from '../editor/viewVisibility.ts';
import { DETAIL_LABEL, PLAN_SCALES, VISUAL_STYLE_LABEL } from './graphicsLabels.ts';
import type { OpcaoSeletor } from './SeletorEstavel.tsx';
import { ListaSuspensa } from './kit/ListaSuspensa.tsx';
import { Icon } from './Icon.tsx';
import { FitRow, type FitItem } from './ribbon/FitRow.tsx';

/**
 * Barra de Controle de Vista (como no Revit): faixa fixa na base da vista, com escala, nível de detalhe, estilo visual,
 * sombras e os controles ainda não disponíveis (caminho do sol, região de corte, ocultar/isolar, revelar ocultos).
 * Cada controle grava na vista ativa (planta, corte ou 3D) com um passo de desfazer. Quando a área de desenho estreita,
 * o que não cabe recolhe pelo fim para o botão "»" (ver `FitRow`); escala e nível de detalhe são os últimos a sair.
 */

const SOON = ['shc_sun_path', 'shc_crop_view', 'shc_show_crop_region', 'shc_temp_view_props'] as const;
const SOON_ICON = ['sun', 'crop', 'crop', 'soon'] as const;

/** Nível de detalhe e estilo visual: os conjuntos de opções vêm dos mapas de `graphicsLabels` (PT-only); o texto vem do dicionário. */
const DETAIL_KEY: Record<keyof typeof DETAIL_LABEL, keyof Dict> = {
  byScale: 'shc_detail_by_scale',
  coarse: 'shc_detail_coarse',
  medium: 'shc_detail_medium',
  fine: 'shc_detail_fine',
};
const STYLE_KEY: Record<keyof typeof VISUAL_STYLE_LABEL, keyof Dict> = {
  wireframe: 'shc_style_wireframe',
  hiddenLine: 'shc_style_hidden',
  shaded: 'style_shaded',
  consistentColors: 'shc_style_consistent',
  realistic: 'shc_style_realistic',
};

export function ViewControlBar(): ReactElement | null {
  const p = useProject();
  const view = useUi((s) => s.view);
  const levelId = useUi((s) => s.levelId);
  const planKind = useUi((s) => s.planKind);
  const planViewId = useUi((s) => s.planViewId);
  const view3dViewId = useUi((s) => s.view3dViewId);
  const minhaDisciplina = useUi((s) => s.minhaDisciplina);
  const liberarEdicao = useUi((s) => s.liberarEdicao);
  const { t, lang } = useT();
  const selection = useUi((s) => s.selection);
  const viewTemp = useUi((s) => s.viewTemp);
  if (view === 'sheet' || view === 'face') return null;

  const is3d = view === '3d';
  const planId = planViewIdDe({ view, planKind, planViewId });
  const plan = planId && view === 'plan' ? planOf(p, levelId, planId) : undefined;
  const disciplinePlan = plan && !plan.isDefault ? plan : undefined;
  const vista3dSalva = is3d ? view3dSettingsOf(p, view3dViewId) : undefined;
  const g: ViewGraphics | View3DSettings = vista3dSalva ?? (view === 'section' ? sectionGraphicsOf(p) : planGraphicsOf(p, levelId, planId));
  const report = (r: GraphicsEdit): void => {
    if (!r.ok) useUi.setState({ status: r.error ?? { key: 'shc_view_error' } });
  };
  const editPlan = (patch: Partial<Pick<ViewGraphics, 'scale' | 'detail' | 'style'>>): void =>
    report(view === 'section' ? editSectionGraphics(editor.store, patch) : editPlanGraphics(editor.store, { levelId, planId }, patch));
  const edit3d = (patch: Partial<Pick<View3DSettings, 'style' | 'shadows' | 'edges' | 'openOpenings' | 'showLevels'>>): void =>
    report(editView3dAtual(editor.store, view3dViewId, patch));

  const scale = !is3d ? (g as ViewGraphics).scale : 0;
  const v3 = is3d ? (g as View3DSettings) : null;
  const sep = (): ReactElement => <span className="vcb-sep" />;
  const toggle = (label: string, icon: string, on: boolean, onClick: () => void, tip: string): ReactElement => (
    <button className={`vcb-btn${on ? ' on' : ''}`} aria-pressed={on} title={tip} onClick={onClick}>
      <Icon name={icon} size={14} />
      <span>{label}</span>
    </button>
  );
  const iconToggle = (icon: string, on: boolean, onClick: () => void, tip: string): ReactElement => (
    <button className={`vcb-btn${on ? ' on' : ''}`} aria-pressed={on} aria-label={tip} title={tip} onClick={onClick}>
      <Icon name={icon} size={14} />
    </button>
  );

  // Campo com ícone e lista. Na barra só aparece o ícone; no popup, o rótulo ao lado da lista.
  const field = (icon: string, tip: string, label: string, control: ReactElement, inPop: boolean): ReactElement => (
    <div className="vcb-field" title={tip}>
      <Icon name={icon} size={14} />
      {inPop && <span>{label}</span>}
      {control}
    </div>
  );
  const scaleLabel = t('scale');
  const detailLabel = t('shc_detail_level');
  const styleLabel = t('shc_visual_style');
  // Listas próprias (ListaSuspensa): o select nativo do WebKitGTK abre por cima do controle perto da borda inferior e o
  // soltar do clique que abriu escolhia uma opção sozinho. Aqui a lista abre acima do gatilho e só escolhe com outro clique.
  const escalaOpcoes: OpcaoSeletor[] = [
    ...(PLAN_SCALES.includes(scale) ? [] : [{ valor: '', rotulo: `1 : ${scale}` }]),
    ...PLAN_SCALES.map((n) => ({ valor: String(n), rotulo: `1 : ${n}` })),
  ];
  const scaleCtl = (
    <ListaSuspensa
      className="vcb-select"
      value={PLAN_SCALES.includes(scale) ? String(scale) : ''}
      ariaLabel={scaleLabel}
      opcoes={escalaOpcoes}
      onChange={(v) => { if (v) editPlan({ scale: Number(v) }); }}
    />
  );
  const detailCtl = (
    <ListaSuspensa
      className="vcb-select"
      value={(g as ViewGraphics).detail}
      ariaLabel={detailLabel}
      opcoes={(Object.keys(DETAIL_LABEL) as Array<keyof typeof DETAIL_LABEL>).map((k) => ({ valor: k, rotulo: t(DETAIL_KEY[k]) }))}
      onChange={(v) => editPlan({ detail: v as ViewGraphics['detail'] })}
    />
  );
  const styleCtl = (
    <ListaSuspensa
      className="vcb-select"
      value={g.style}
      ariaLabel={styleLabel}
      opcoes={(is3d ? (Object.keys(VISUAL_STYLE_LABEL) as Array<keyof typeof VISUAL_STYLE_LABEL>) : PLAN_VISUAL_STYLES).map((k) => ({ valor: k, rotulo: t(STYLE_KEY[k]) }))}
      onChange={(v) => (is3d ? edit3d({ style: v as View3DSettings['style'] }) : editPlan({ style: v as ViewGraphics['style'] }))}
    />
  );

  // Disciplina de trabalho pessoal (decisão 0060, adendo 3): mora na sessão, nunca no projeto. "Automática" usa a da vista.
  const minhas = disciplinasDoProjeto(p);
  const minhaLabel = t('shc_my_discipline');
  const minhaTip = t('shc_my_discipline_tip');
  const minhaCtl = (
    <ListaSuspensa
      className="vcb-select"
      value={minhaDisciplina ?? ''}
      ariaLabel={minhaLabel}
      opcoes={[
        { valor: '', rotulo: t('shc_my_discipline_auto') },
        ...minhas.map((d) => ({ valor: d.id, rotulo: isBuiltinDiscipline(d.id) ? disciplineLabel(lang, d.id) : d.name })),
      ]}
      onChange={(v) => {
        const escolhida = v ? (v as Discipline) : null;
        useUi.setState((s) => ({ minhaDisciplina: escolhida, previewTick: s.previewTick + 1 }));
      }}
    />
  );
  const minhaItem: FitItem = {
    key: 'minha-disciplina',
    priority: 3,
    node: field('user', minhaTip, minhaLabel, minhaCtl, false),
    menu: field('user', minhaTip, minhaLabel, minhaCtl, true),
  };
  // Configurador de disciplinas (plano de UX de 2026-11-23): abre no projeto inteiro, já na disciplina de trabalho.
  const disciplinasLabel = t('dsc_button');
  const disciplinasTip = t('dsc_title');
  const disciplinasBtn = (
    <button
      className="vcb-btn"
      title={disciplinasTip}
      aria-label={disciplinasTip}
      onClick={() => useUi.setState({ dialog: 'disciplineConfig', dialogArg: minhaDisciplina })}
    >
      <Icon name="layers" size={14} />
      <span>{disciplinasLabel}</span>
    </button>
  );
  const disciplinasItem: FitItem = { key: 'disciplinas', priority: 3, node: disciplinasBtn };

  // Itens da barra, na ordem visual. `node` vai para a barra; `menu` (padrão: o próprio `node`) vai para o popup. Os
  // separadores entram no `node` do item que vem depois, para sair junto com ele.
  const items: FitItem[] = [];
  const grouped = (key: string, priority: number, el: ReactElement, lead: boolean): FitItem => ({
    key,
    priority,
    node: lead ? <>{sep()}{el}</> : el,
    menu: el,
  });
  const scaleTip = t('shc_view_scale_tip');
  const detailTip = t('shc_detail_level');
  const styleTip = t('shc_visual_style');
  if (disciplinePlan) {
    const disco = disciplineLabel(lang, disciplinePlan.discipline);
    const discoTip = t('shc_discipline_tip');
    const discoField = (
      <span className="vcb-field" title={discoTip} aria-label={discoTip}>
        <Icon name="layers" size={14} />
        <span>{disco}</span>
      </span>
    );
    items.push({ key: 'disciplina', priority: 4, node: discoField });
    items.push(minhaItem);
    items.push(disciplinasItem);
    const tonesTip = t('shc_tones_tip');
    const tonesBtn = (
      <button
        className="vcb-btn"
        title={tonesTip}
        aria-label={tonesTip}
        onClick={() => useUi.setState({ dialog: 'graphicsVisibility', dialogArg: planTonesDialogTarget(levelId, planId) })}
      >
        <Icon name="eye" size={14} />
        <span>{t('shc_tones')}</span>
      </button>
    );
    items.push(grouped('tons', 2, tonesBtn, true));
  } else {
    items.push(minhaItem);
    items.push(disciplinasItem);
  }
  // “Editar outras disciplinas” (plano de UX de 2026-11-23): libera a edição dos elementos travados, só nesta sessão.
  const liberarLabel = t('shc_edit_other_disciplines');
  const liberarTip = t('shc_edit_other_disciplines_tip');
  const liberarBtn = toggle(liberarLabel, 'edit', liberarEdicao, () => useUi.setState((s) => ({ liberarEdicao: !s.liberarEdicao, previewTick: s.previewTick + 1 })), liberarTip);
  items.push({ key: 'liberar-edicao', priority: 3, node: liberarBtn });
  if (!is3d) {
    items.push({ key: 'escala', priority: 3, node: field('scale', scaleTip, scaleLabel, scaleCtl, false), menu: field('scale', scaleTip, scaleLabel, scaleCtl, true) });
    items.push({ key: 'detalhe', priority: 3, node: field('detail', detailTip, detailLabel, detailCtl, false), menu: field('detail', detailTip, detailLabel, detailCtl, true) });
  }
  items.push({ key: 'estilo', priority: 2, node: field('style', styleTip, styleLabel, styleCtl, false), menu: field('style', styleTip, styleLabel, styleCtl, true) });
  if (v3) {
    items.push(grouped('sombras', 1, toggle(t('shc_shadows'), 'sun', v3.shadows, () => edit3d({ shadows: !v3.shadows }), t('shc_shadows_tip')), true));
    items.push(grouped('arestas', 1, toggle(t('shc_edges'), 'cube', v3.edges, () => edit3d({ edges: !v3.edges }), t('shc_edges_tip')), false));
    items.push(grouped('vaos', 1, toggle(t('shc_open_openings'), 'door', v3.openOpenings === true, () => edit3d({ openOpenings: !(v3.openOpenings === true) }), t('shc_open_openings_tip')), false));
    // Níveis de referência (datum) no 3D: só ícone, como os demais alternadores da barra. Ausente no projeto = ligados.
    const levelsOn = showLevelsOn(v3);
    const levelsTip = t('shc_levels_tip');
    items.push(grouped('niveis', 1, iconToggle('levels', levelsOn, () => edit3d({ showLevels: !levelsOn }), levelsTip), false));
  }
  // Visibilidade temporária e Reveal valem em todas as vistas (planta, área, corte e 3D).
  void viewTemp;
  const vis = visibilityOf(p, useUi.getState());
  const tempOn = temporaryHideActive();
  const tempTip = t('shc_temp_tip');
  const tempBtn = toggle(t(tempOn ? 'reset_hide' : 'shc_hide'), 'isolate', tempOn, () => {
    if (tempOn) resetTemporaryHidden();
    else if (selection.length > 0) temporaryHideSelection();
    else useUi.setState({ status: { key: 'shc_hide_select_hint' } });
  }, tempTip);
  items.push(grouped('temporario', 1, tempBtn, true));
  const revealTip = t(vis.reveal ? 'shc_reveal_exit' : 'shc_reveal');
  items.push(grouped('revelar', 1, iconToggle('eye', vis.reveal, toggleRevealHidden, revealTip), false));
  SOON.forEach((key, i) => {
    const icon = SOON_ICON[i] ?? 'soon';
    const label = t(key);
    const tip = `${label}\n— ${t('shc_nav_not_available')}`;
    const btn = (
      <button className="vcb-btn soon" disabled title={tip} aria-label={label}>
        <Icon name={icon} size={14} />
      </button>
    );
    const menu = (
      <button className="vcb-btn soon" disabled title={tip}>
        <Icon name={icon} size={14} />
        <span>{label}</span>
      </button>
    );
    items.push({ key: `soon-${i}`, priority: 0, node: i === 0 ? <>{sep()}{btn}</> : btn, menu });
  });

  return (
    <FitRow
      className="vcb"
      role="toolbar"
      ariaLabel={t('shc_viewbar_aria')}
      items={items}
      moreLabel={t('shc_viewbar_more')}
      moreContent="»"
      popClass="vcb-pop"
    />
  );
}
