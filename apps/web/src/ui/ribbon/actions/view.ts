import { resetDock } from '../../../editor/dockActions.ts';
import { editor } from '../../../editor/controller.ts';
import { editThinLines, thinLinesOn } from '../../../editor/graphicsActions.ts';
import { t as translate, useI18n } from '../../../editor/i18n.ts';
import { abrirGaleriaRender } from '../../../editor/renderView.ts';
import { renderHabilitado } from '../../../editor/recursos.ts';
import { planDialogTarget, planViewIdDe } from '../../../editor/viewIdentity.ts';
import { setSnap, useUi } from '../../../editor/state.ts';
import { activateView } from '../../../editor/viewTabActions.ts';
import { alternarMassaNaVista, massaVisivelNaVista } from '../../../editor/viewVisibility.ts';
import { massaUnicaSelecionada } from '../../dialogs/massPisosForm.ts';
import { t } from '../model.ts';
import type { ActionDef } from './ctx.ts';
import { flipSide, openDialog, planOrSection, renderDesligado, thinTarget } from './helpers.ts';

/** Painéis, visualização e vistas: o que muda o que se vê, sem tocar no projeto. */
export const viewActions = {
  properties: { label: t('Propriedades', 'Properties'), icon: 'props', hint: t('Mostra ou oculta a paleta de propriedades.', 'Show or hide the Properties palette.'), run: () => useUi.setState((s) => ({ propsOpen: !s.propsOpen })), pressed: (c) => c.propsOpen },
  browser: { label: t('Navegador de projeto', 'Project Browser'), icon: 'levels', hint: t('Mostra ou oculta o navegador de projeto.', 'Show or hide the Project Browser.'), run: () => useUi.setState((s) => ({ browserOpen: !s.browserOpen })), pressed: (c) => c.browserOpen },
  propsSide: {
    label: t('Propriedades à direita', 'Properties on the Right'), icon: 'props',
    hint: t('Alterna o lado das propriedades entre a esquerda (padrão) e a direita.', 'Switch the Properties palette between the left and right sides.'),
    run: () => flipSide('props'),
    pressed: (c) => c.sides.props === 'right',
  },
  browserSide: {
    label: t('Navegador à direita', 'Project Browser on the Right'), icon: 'levels',
    hint: t('Alterna o lado do navegador de projeto entre a esquerda (padrão) e a direita.', 'Switch the Project Browser between the left and right sides.'),
    run: () => flipSide('browser'),
    pressed: (c) => c.sides.browser === 'right',
  },
  resetDock: {
    label: t('Restaurar disposição dos painéis', 'Reset Panel Layout'), icon: 'levels',
    hint: t('Volta Propriedades e Navegador ao padrão: à esquerda, com as propriedades em cima.', 'Put Properties and Project Browser back in the default layout.'),
    run: () => resetDock(),
  },
  zoomFit: {
    label: t('Enquadrar tudo', 'Zoom to Fit'),
    icon: 'fit',
    run: () => {
      const s = useUi.getState();
      if (s.view === '3d') useUi.setState({ previewTick: s.previewTick + 1 });
      else editor.zoomExtents();
    },
  },
  thinLines: {
    label: t('Linhas finas', 'Thin Lines'),
    icon: 'tl',
    hint: t('Mostra todas as linhas da vista com 1 px de espessura na tela.', 'Show all lines at 1 px on screen.'),
    run: () => {
      const target = thinTarget();
      const r = editThinLines(editor.store, target, !thinLinesOn(editor.project, target));
      if (!r.ok) useUi.setState({ status: r.error ?? { key: 'shr_status_thin_lines_error' } });
    },
    pressed: (c) => planOrSection(c) && thinLinesOn(c.p, c.view === 'section' ? 'section' : { levelId: c.levelId, planId: planViewIdDe(c) }),
    disabled: (c) => (planOrSection(c) ? false : t('Só em planta ou corte.', 'Plan or section views only.')),
  },
  grid: { label: t('Grade', 'Grid'), icon: 'grid', hint: t('Grade de pontos na planta: mostra os pontos e o cursor os captura.', 'Dot grid in plan: shows the dots and the cursor snaps to them.'), run: () => setSnap({ grid: !useUi.getState().showGrid }), pressed: (c) => c.showGrid },
  underlay: { label: t('Subpavimento', 'Underlay'), icon: 'layers', hint: t('Mostra o pavimento abaixo, apagado.', 'Show the level below, faded.'), run: () => useUi.setState((s) => ({ showUnderlay: !s.showUnderlay })), pressed: (c) => c.showUnderlay },
  roofProjection: {
    label: t('Projeções', 'Projections'),
    icon: 'roof',
    hint: t('Lista as plantas de origem que esta planta desenha como linhas (projeções entre plantas).', 'Lists the source plans this plan draws as lines (projections between plans).'),
    run: () => {
      const s = useUi.getState();
      useUi.setState({ dialog: 'projections', dialogArg: planDialogTarget(s.levelId, planViewIdDe(s)) });
    },
    disabled: (c) => (c.view !== 'plan' || c.planKind === 'roof' || c.planKind === 'area'
      ? t('Só em planta de piso.', 'Floor plans only.')
      : false),
  },
  showMass: {
    label: t('Mostrar massa', 'Show Mass'),
    icon: 'massShow',
    run: alternarMassaNaVista,
    pressed: (c) => massaVisivelNaVista(c.p),
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Does not apply to sheets.') : false),
  },
  pisosDaMassa: {
    label: t('Pisos da massa', 'Floors from Mass'),
    icon: 'massFloors',
    run: openDialog('massPisos'),
    disabled: (c) => (massaUnicaSelecionada(c.p, c.selection) ? false : t('Selecione uma massa.', 'Select a mass.')),
  },
  paredesDaMassa: {
    label: t('Paredes da massa', 'Walls from Mass'),
    icon: 'massWalls',
    run: openDialog('massParedes'),
    disabled: (c) => (massaUnicaSelecionada(c.p, c.selection) ? false : t('Selecione uma massa.', 'Select a mass.')),
  },
  graphicsVisibility: {
    label: t('Visibilidade/Gráficos', 'Visibility/Graphics'),
    icon: 'layers',
    hint: t('Visibilidade por categoria e gráficos da vista ativa.', 'Category visibility and graphics of the active view.'),
    run: () => {
      const s = useUi.getState();
      useUi.setState({ dialog: 'graphicsVisibility', dialogArg: s.view === 'section' ? 'section' : s.view === '3d' ? '3d' : planDialogTarget(s.levelId, planViewIdDe(s)) });
    },
    disabled: (c) => (c.view === 'sheet' ? t('Não vale para pranchas.', 'Not available for sheets.') : false),
  },
  view3d: { label: t('Vista 3D', '3D View'), icon: 'cube', run: () => activateView({ kind: '3d' }) },
  // “Renderizar” abre (ou ativa) a única aba Render; o overlay legado não é mais caminho de produção (F1.13).
  renderLive: { label: t('Renderizar', 'Render'), icon: 'render', run: () => activateView({ kind: 'render' }), disabled: renderDesligado, emBreve: () => !renderHabilitado() },
  renderGallery: {
    label: t('Galeria de renderização', 'Render Gallery'),
    icon: 'sheet',
    run: () => {
      if (!renderHabilitado()) return;
      activateView({ kind: 'render' });
      abrirGaleriaRender();
    },
    disabled: renderDesligado,
    emBreve: () => !renderHabilitado(),
  },
  genElevations: {
    label: t('Elevação', 'Elevation'),
    icon: 'plan',
    hint: t('Cria Norte, Sul, Leste e Oeste em volta de tudo o que está no projeto: paredes, escadas, guarda-corpos, lajes, telhados... (substitui as de mesmo nome).', 'Creates North, South, East and West elevations around everything in the project: walls, stairs, railings, slabs, roofs...'),
    run: () => editor.generateElevations(),
  },
  paintFace3d: {
    label: t('Pintar face (3D)', 'Paint Face (3D)'),
    icon: 'paintBucket',
    hint: t('Ativa a pintura de faces diretamente na vista 3D (Shift+clique abre o Estúdio 2D).', 'Activates direct face painting in the 3D view (Shift+click opens the 2D Studio).'),
    run: () => {
      const cur = useUi.getState();
      const nextActive = !(cur.view === '3d' && cur.facePaint.active && cur.facePaint.mode === 'paint');
      if (nextActive && cur.view !== '3d') activateView({ kind: '3d' });
      editor.setTool('select');
      useUi.setState((s) => ({
        facePaint: { ...s.facePaint, active: nextActive, mode: 'paint', hoverHit: null },
      }));
    },
    pressed: (c) => c.view === '3d' && c.facePaintActive === true && c.facePaintMode === 'paint',
  },
  openFaceStudio: {
    label: t('Estúdio da face (2D)', 'Face Studio (2D)'),
    icon: 'faceStudio',
    hint: t('Ativa a escolha de face no 3D para abrir o Estúdio da Face (2D).', 'Activates face picking in 3D to open the Face Studio (2D).'),
    run: () => {
      const cur = useUi.getState();
      const nextActive = !(cur.view === '3d' && cur.facePaint.active && cur.facePaint.mode === 'studioPick');
      if (nextActive && cur.view !== '3d') activateView({ kind: '3d' });
      editor.setTool('select');
      useUi.setState((s) => ({
        facePaint: { ...s.facePaint, active: nextActive, mode: nextActive ? 'studioPick' : 'paint', hoverHit: null },
        status: nextActive ? translate(useI18n.getState().lang, 'pro_fp_studio_pick_hint') : { key: 'eds_ready' },
      }));
    },
    pressed: (c) => c.view === '3d' && c.facePaintActive === true && c.facePaintMode === 'studioPick',
  },
} satisfies Record<
  'properties' | 'browser' | 'propsSide' | 'browserSide' | 'resetDock' | 'zoomFit' | 'thinLines' | 'grid' | 'underlay'
  | 'roofProjection' | 'showMass' | 'pisosDaMassa' | 'paredesDaMassa' | 'graphicsVisibility' | 'view3d' | 'renderLive'
  | 'renderGallery' | 'genElevations' | 'paintFace3d' | 'openFaceStudio',
  ActionDef
>;
