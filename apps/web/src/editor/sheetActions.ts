import { SHEET_BINDING_MARGINS, esquemaDeMontagemDoQuadro, newSheetId, newViewportId, areaPlanOf, planViewFor, projectSheets, sectionLineOf, sheetInnerBox, sheetIssue, sheetOf, stampBoxOf, viewportAnchor, viewportIssue, type Command, type Id, type Project, type ProjectStore, type Sheet, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { areaTableLevelsSizeMm, armaduraDetailContentMm, caixaDaSecaoHorizontalPilar, computeSectionCached, buildSheetDrawList, detalhePreventivoContentMm, familyDetailContentMm, levelBox, mepSheetSizeMm, obraFrameBox, planoEmergenciaContentMm, scheduleTableSizeMm, sectionBox, sheetListSizeMm, tamanhoDoEsquemaDoQuadro, viewportModelPoint, viewportModelPointOfView, STAMP_W, stampHeightOf, type SheetDrawList } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { pdfSheetOf } from './sheetImages.ts';
import { fmtDate, t, useI18n, type Lang } from './i18n.ts';
import { definirEscalaDetalhamentoNaPrancha } from './detalhamentoEscalasAcoes.ts';
import { comMarcadoresInteiros } from './sheetMarcadores.ts';
import { viewTitleReserveMm } from './sheetTitle.ts';

/**
 * Ações sobre pranchas (decisão 0022): cada uma é um comando com desfazer. O que é função pura (número, posição, cópia)
 * fica aqui para o teste; a tela só chama.
 */

/** Passo da grade para procurar lugar livre (mm). */
const SPOT_STEP = 10;
/** Tamanho padrão de uma vista nova (mm de papel); encolhe se não couber na área de desenho. */
const DEFAULT_SIZE: Record<SheetViewSource['kind'], { w: number; h: number }> = { plan: { w: 180, h: 130 }, areaPlan: { w: 180, h: 130 }, areaTable: { w: 120, h: 120 }, scheduleTable: { w: 200, h: 120 }, armaduraDetail: { w: 180, h: 130 }, sheetList: { w: 180, h: 100 }, mepLegend: { w: 130, h: 60 }, loadSchedule: { w: 230, h: 120 }, mepTable: { w: 210, h: 140 }, preventivoTable: { w: 200, h: 60 }, preventivoNotes: { w: 200, h: 80 }, tabelaDimensionamentoHidraulico: { w: 180, h: 130 }, unifilar: { w: 160, h: 110 }, esquemaQuadro: { w: 200, h: 250 }, section: { w: 180, h: 100 }, familyDetail: { w: 180, h: 130 }, detalhePreventivo: { w: 180, h: 130 }, planoEmergencia: { w: 250, h: 170 }, '3d': { w: 180, h: 130 }, freeText: { w: 80, h: 30 }, freeImage: { w: 50, h: 50 } };
export const SCALE_OPTIONS = [5, 10, 20, 25, 50, 75, 100, 200, 500] as const;

/**
 * Número seguinte da prancha com o prefixo dado: A-101, A-102, … (ou E-101 nas folhas estruturais) a partir do que
 * já existe com o mesmo prefixo. Outro prefixo no projeto não desloca a sequência.
 */
export function nextSheetNumber(p: Pick<Project, 'sheets'>, prefix = 'A', start = 101): string {
  const usados = new Set(projectSheets(p).map((s) => s.number));
  let n = start;
  for (const numero of usados) {
    if (!numero.startsWith(`${prefix}-`)) continue;
    const seq = Number(numero.slice(prefix.length + 1));
    if (Number.isFinite(seq) && seq >= start) n = Math.max(n, Math.floor(seq) + 1);
  }
  while (usados.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** Prancha nova, A3 deitada, com o carimbo preenchido com o nome do projeto e a data de hoje. */
export function newSheet(p: Pick<Project, 'sheets' | 'name' | 'sheetViewLabel'>, today = new Date(), prefix = 'A'): Sheet {
  const lang = useI18n.getState().lang;
  return {
    id: newSheetId(),
    number: nextSheetNumber(p, prefix),
    name: t(lang, 'cvs_new_sheet'),
    size: 'A3',
    orientation: 'landscape',
    margin: 10,
    margins: { ...SHEET_BINDING_MARGINS },
    titleBlock: { project: p.name, client: '', author: '', date: fmtDate(lang, today), revision: '0' },
    viewports: [],
    ...(p.sheetViewLabel ? { viewLabel: { ...p.sheetViewLabel } } : {}),
  };
}

/** Limita a posição de `at` para a caixa da vista ficar inteira dentro da área de desenho. */
export function clampedAt(s: Pick<Sheet, 'size' | 'orientation' | 'margin'>, size: { w: number; h: number }, at: { x: number; y: number }): { x: number; y: number } {
  const box = sheetInnerBox(s);
  return {
    x: Math.min(Math.max(at.x, box.x0), box.x1 - size.w),
    y: Math.min(Math.max(at.y, box.y0), box.y1 - size.h),
  };
}

/** Tamanho padrão de uma vista do tipo dado, reduzido para caber na área de desenho. */
export function defaultViewSize(s: Pick<Sheet, 'size' | 'orientation' | 'margin'>, source: SheetViewSource): { w: number; h: number } {
  const box = sheetInnerBox(s);
  const want = DEFAULT_SIZE[source.kind];
  return { w: Math.min(want.w, box.x1 - box.x0), h: Math.min(want.h, box.y1 - box.y0) };
}

type Rect = { x: number; y: number; w: number; h: number };
const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Caixa do carimbo na folha (o carimbo cresce com as revisões da prancha). */
const stampRect = (s: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'revisions'> & Partial<Pick<Sheet, 'paperMm'>>): Rect => {
  const box = sheetInnerBox(s);
  return { x: box.x1 - STAMP_W, y: box.y0, w: STAMP_W, h: stampHeightOf(s) };
};

/**
 * Lugar para uma vista nova: a primeira posição da grade (passo de 10 mm, de baixo para cima) em que a caixa cabe na
 * área de desenho sem tocar as vistas existentes nem o carimbo (canto inferior direito, por cima da folha). Sem lugar
 * livre, o canto inferior esquerdo.
 */
export function freeSpot(s: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'viewports' | 'revisions'> & Partial<Pick<Sheet, 'paperMm'>>, size: { w: number; h: number }, stamp: Rect = stampRect(s)): { x: number; y: number } {
  const box = sheetInnerBox(s);
  const taken = (r: Rect): boolean => overlaps(r, stamp) || s.viewports.some((v) => overlaps(r, { x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h }));
  for (let y = box.y0; y + size.h <= box.y1 + 1e-6; y += SPOT_STEP) {
    for (let x = box.x0; x + size.w <= box.x1 + 1e-6; x += SPOT_STEP) {
      if (!taken({ x, y, w: size.w, h: size.h })) return { x, y };
    }
  }
  return { x: box.x0, y: box.y0 };
}

/** Comando que duplica a prancha com ids novos (vistas inclusas) e número seguinte. Prancha inexistente: null. */
export function duplicateSheetCommand(p: Pick<Project, 'sheets'>, id: Id): Command | null {
  const lang = useI18n.getState().lang;
  const src = sheetOf(p, id);
  if (!src) return null;
  const copy: Sheet = {
    ...src,
    id: newSheetId(),
    number: nextSheetNumber(p),
    name: `${src.name}${t(lang, 'cvs_copy_suffix')}`,
    titleBlock: { ...src.titleBlock },
    ...(src.viewLabel ? { viewLabel: { ...src.viewLabel } } : {}),
    viewports: src.viewports.map((v) => ({
      ...v,
      id: newViewportId(),
      at: { ...v.at },
      size: { ...v.size },
      ...(v.anchor ? { anchor: { ...v.anchor } } : {}),
      ...(v.anchorModel ? { anchorModel: { ...v.anchorModel } } : {}),
      ...(v.label ? { label: { ...v.label } } : {}),
    })),
  };
  return { type: 'batch', commands: [{ type: 'addSheet', sheet: copy }] };
}

export const addSheetAction = (store: ProjectStore): Id => {
  const s = newSheet(store.project);
  store.exec({ type: 'addSheet', sheet: s }, t(useI18n.getState().lang, 'cvs_undo_create_sheet'));
  return s.id;
};

/** Tamanho de uma planta de área na prancha: o conteúdo do nível na escala, com 30 mm de folga. */
export function areaPlanSheetSize(p: Project, planId: Id, scale: number): { w: number; h: number } {
  const plan = areaPlanOf(p, planId);
  const box = plan ? levelBox(p, plan.levelId) : null;
  if (!box) return { w: 180, h: 130 };
  return { w: (box.maxX - box.minX) * (scale / 1000) + 30, h: (box.maxY - box.minY) * (scale / 1000) + 30 };
}

/**
 * Adiciona uma vista (planta, planta de área, corte ou 3D) na escala dada, no primeiro lugar livre. Para planta de
 * área, o tamanho sai do conteúdo do nível e a escala desce se não couber na folha. Erro no idioma ativo se recusar.
 */
export function addViewAction(store: ProjectStore, sheetId: Id, view: SheetViewSource, scale: number, centre = false): Id {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  if (!s) throw new Error(t(lang, 'cvs_sheet_missing_err'));
  const inner = sheetInnerBox(s);
  let vpScale = scale;
  const tamanhoDaVista = (): { w: number; h: number } => {
    if (view.kind === 'areaPlan') return areaPlanSheetSize(store.project, view.planId, vpScale);
    if (view.kind === 'plan' || view.kind === 'section') {
      const cheio = fitSizeMm(store.project, view, vpScale, 15);
      // Sem lugar para os marcadores de corte, vale a moldura só da obra (melhor que recusar a vista).
      if (cheio && (cheio.w > inner.x1 - inner.x0 || cheio.h > inner.y1 - inner.y0)) return fitSizeMm(store.project, view, vpScale, 15, false) ?? cheio;
      return cheio ?? defaultViewSize(s, view);
    }
    if (view.kind === 'armaduraDetail') return armaduraDetailContentMm(store.project, view, vpScale);
    if (view.kind === 'familyDetail') return familyDetailContentMm(store.project, view, vpScale) ?? defaultViewSize(s, view);
    if (view.kind === 'detalhePreventivo') return detalhePreventivoContentMm(store.project, view, vpScale);
    if (view.kind === 'planoEmergencia') return planoEmergenciaContentMm(store.project, view, vpScale) ?? defaultViewSize(s, view);
    if (view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable' || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes') {
      const t = mepSheetSizeMm(store.project, view);
      if (t) return t;
    }
    if (view.kind === 'scheduleTable') return scheduleTableSizeMm(store.project, view, 'pt');
    if (view.kind === 'sheetList') return sheetListSizeMm(store.project, 'pt');
    if (view.kind === 'areaTable' && view.scope === 'levels') return areaTableLevelsSizeMm(store.project, view);
    if (view.kind === 'tabelaDimensionamentoHidraulico') return { w: 180, h: 130 };
    if (view.kind === 'esquemaQuadro') {
      const c = store.project.elements[view.quadroId];
      if (c?.kind === 'component') return tamanhoDoEsquemaDoQuadro(esquemaDeMontagemDoQuadro(store.project, c), vpScale);
    }
    if (view.kind === 'unifilar') {
      const k = 50 / vpScale;
      return { w: 160 * k, h: 110 * k };
    }
    if (view.kind === 'areaTable') return { w: 120, h: 120 };
    return defaultViewSize(s, view);
  };
  let size = tamanhoDaVista();
  if (view.kind === 'areaPlan' && (size.w > inner.x1 - inner.x0 || size.h > inner.y1 - inner.y0)) {
    const k = Math.min((inner.x1 - inner.x0) / size.w, (inner.y1 - inner.y0) / size.h);
    vpScale = Math.max(10, Math.round(scale * k));
    size = tamanhoDaVista();
  }
  const stamp = stampBoxOf(store.project, s);
  const innerSize = { w: inner.x1 - inner.x0, h: inner.y1 - inner.y0 };
  const medida = (v: number): string => String(Math.round(v * 10) / 10);
  const naoCabe = (): Error => new Error(t(lang, view.kind === 'mepLegend' ? 'cvs_legend_does_not_fit' : 'cvs_view_does_not_fit', {
    n: 1,
    w: medida(size.w),
    h: medida(size.h),
    aw: medida(innerSize.w),
    ah: medida(innerSize.h),
  }));
  if (!(size.w <= innerSize.w + 1e-6 && size.h <= innerSize.h + 1e-6)) throw naoCabe();
  let at: { x: number; y: number };
  if (centre && s.viewports.length === 0) {
    at = { x: inner.x0 + Math.max(0, (inner.x1 - inner.x0 - size.w) / 2), y: inner.y0 + Math.max(0, (inner.y1 - inner.y0 - size.h) / 2) };
  } else {
    // Primeiro lugar livre com 10 mm de afastamento das vistas existentes e sem tocar o carimbo; sem lugar, recusa.
    const spacing = 10;
    const reserve = viewTitleReserveMm(s);
    const obstacles = s.viewports.map((v) => ({
      ...v,
      at: { x: v.at.x - spacing, y: v.at.y - spacing },
      size: { w: v.size.w + spacing * 2, h: v.size.h + spacing * 2 },
    }));
    const spot = freeSpot({ ...s, viewports: obstacles }, { w: size.w, h: size.h + reserve }, stamp);
    const atSpot = { x: spot.x, y: spot.y + reserve };
    const rect = { x: atSpot.x, y: spot.y, w: size.w, h: size.h + reserve };
    const fits = atSpot.x >= inner.x0 - 1e-6
      && spot.y >= inner.y0 - 1e-6
      && atSpot.x + size.w <= inner.x1 + 1e-6
      && spot.y + size.h + reserve <= inner.y1 + 1e-6
      && !overlaps(rect, stamp)
      && !obstacles.some((o) => overlaps({ x: atSpot.x, y: atSpot.y, w: size.w, h: size.h }, { x: o.at.x, y: o.at.y, w: o.size.w, h: o.size.h }));
    if (!fits) throw naoCabe();
    at = atSpot;
  }
  const vp: SheetViewport = { id: newViewportId(), view, at, size, scale: vpScale, anchorModel: viewportModelPointOfView(store.project, view, vpScale) };
  store.exec({ type: 'addViewport', sheetId, viewport: vp }, t(lang, 'cvs_undo_add_view'));
  return vp.id;
}

/** Move uma vista; a posição é limitada à área de desenho antes de gravar. Devolve a recusa, ou null se gravou. */
export function moveViewportAction(store: ProjectStore, sheetId: Id, vpId: Id, at: { x: number; y: number }): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  const vp = s?.viewports.find((v) => v.id === vpId);
  if (!s || !vp) return t(lang, 'cvs_view_missing');
  if (vp.locked === true) return t(lang, 'cvs_locked_move');
  const next = clampedAt(s, vp.size, at);
  const patch: Partial<Omit<SheetViewport, 'id'>> = { at: next };
  // A âncora acompanha a vista: o desenho continua no mesmo ponto relativo à caixa.
  if (vp.anchor) patch.anchor = { x: vp.anchor.x + (next.x - vp.at.x), y: vp.anchor.y + (next.y - vp.at.y) };
  if (!vp.anchorModel) patch.anchorModel = viewportModelPoint(store.project, vp);
  try {
    store.exec({ type: 'updateViewport', sheetId, id: vpId, patch }, t(lang, 'cvs_undo_move_one'));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_move_view');
  }
}

/** Caixa do conteúdo de uma vista em metros (largura × altura), ou null quando não há modelo a enquadrar. */
export function viewContentBoxM(p: Project, view: SheetViewSource): { w: number; h: number } | null {
  // A vista de prancha enquadra a OBRA (paredes, pisos, componentes...), não o terreno/regiões/lotes: o sítio pode ser
  // muito maior que o edifício e não deve inflar a caixa a ponto de não caber mais nada na folha.
  if (view.kind === 'plan') {
    // A moldura de planta inclui as cotas (e não o lote/terreno): a vista de prancha não pode cortar a cota da borda.
    const frame = view.levelId ? obraFrameBox(p, view.levelId) : null;
    const b = frame ? { minX: frame.minX + 0.5, minY: frame.minY + 0.5, maxX: frame.maxX - 0.5, maxY: frame.maxY - 0.5 } : null;
    return b ? { w: Math.max(0.1, b.maxX - b.minX), h: Math.max(0.1, b.maxY - b.minY) } : null;
  }
  if (view.kind === 'areaPlan') {
    const plan = areaPlanOf(p, view.planId);
    const frame = plan ? obraFrameBox(p, plan.levelId) : null;
    const b = frame ? { minX: frame.minX + 0.5, minY: frame.minY + 0.5, maxX: frame.maxX - 0.5, maxY: frame.maxY - 0.5 } : null;
    return b ? { w: Math.max(0.1, b.maxX - b.minX), h: Math.max(0.1, b.maxY - b.minY) } : null;
  }
  if (view.kind === 'section') {
    const section = p.views.find((v) => v.id === view.sectionId);
    if (!section) return null;
    if (section.kind === 'columnSection' && section.columnId) {
      const box = caixaDaSecaoHorizontalPilar(p, section.columnId, { ...(section.cutOffsetM !== undefined ? { cutOffsetM: section.cutOffsetM } : {}) });
      return { w: box.maxX - box.minX, h: box.maxY - box.minY };
    }
    const result = computeSectionCached(p, sectionLineOf(p, section));
    // Corte sem nada que apareça (projeto só com sítio, vista vazia): cai no tamanho padrão do tipo, não na caixa de
    // um resultado vazio com a altura provisória do motor (3 m).
    if (result.cut.length === 0 && result.beyond.length === 0 && result.openings.length === 0) return null;
    const box = sectionBox(result);
    return { w: box.maxX - box.minX, h: box.maxY - box.minY };
  }
  return null;
}

/** Tamanho de moldura (mm de papel) que enquadra o conteúdo na escala dada, com folga `padMm` de cada lado. */
export function fitSizeMm(p: Project, view: SheetViewSource, scale: number, padMm = 8, comMarcadores = true): { w: number; h: number } | null {
  if (view.kind === 'armaduraDetail') {
    const size = armaduraDetailContentMm(p, view, scale);
    return { w: Math.max(20, size.w + padMm * 2), h: Math.max(20, size.h + padMm * 2) };
  }
  const c = viewContentBoxM(p, view);
  if (!c) return null;
  // 1:50 → 1 m do mundo vale 20 mm de papel.
  const k = 1000 / scale;
  const base = { w: Math.max(20, c.w * k + padMm * 2), h: Math.max(20, c.h * k + padMm * 2) };
  return view.kind === 'plan' && comMarcadores ? comMarcadoresInteiros(p, view, scale, base) : base;
}

/** Caixa centrada no centro atual com o tamanho novo, encaixada na área de desenho. */
function centredBox(s: Sheet, vp: SheetViewport, size: { w: number; h: number }): { at: { x: number; y: number }; size: { w: number; h: number }; anchor: { x: number; y: number } } {
  const box = sheetInnerBox(s);
  const w = Math.min(size.w, box.x1 - box.x0);
  const h = Math.min(size.h, box.y1 - box.y0);
  const at = clampedAt(s, { w, h }, { x: vp.at.x + (vp.size.w - w) / 2, y: vp.at.y + (vp.size.h - h) / 2 });
  return { at, size: { w, h }, anchor: { x: at.x + w / 2, y: at.y + h / 2 } };
}

/**
 * Redimensiona a vista (Revit: arrastar a *Crop Region*): a caixa é encaixada na área de desenho e o desenho continua
 * na mesma escala. Na primeira vez, grava a âncora no centro atual do conteúdo para a caixa crescer/encolher sem
 * mover o desenho. Um passo de desfazer por gesto. Devolve a recusa, ou null.
 */
export function resizeViewportAction(store: ProjectStore, sheetId: Id, vpId: Id, rect: { x: number; y: number; w: number; h: number }): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  const vp = s?.viewports.find((v) => v.id === vpId);
  if (!s || !vp) return t(lang, 'cvs_view_missing');
  if (vp.locked === true) return t(lang, 'cvs_locked_resize');
  const box = sheetInnerBox(s);
  const w = Math.max(5, Math.min(rect.w, box.x1 - box.x0));
  const h = Math.max(5, Math.min(rect.h, box.y1 - box.y0));
  const at = clampedAt(s, { w, h }, { x: rect.x, y: rect.y });
  try {
    if (Math.abs(w - vp.size.w) < 1e-6 && Math.abs(h - vp.size.h) < 1e-6 && Math.abs(at.x - vp.at.x) < 1e-6 && Math.abs(at.y - vp.at.y) < 1e-6) return null;
    const patch: Partial<Omit<SheetViewport, 'id'>> = { at, size: { w, h } };
    // Sem âncora (arquivo antigo), fixa a posição atual do conteúdo: o primeiro redimensionamento já não pula.
    if (!vp.anchor) patch.anchor = viewportAnchor(vp);
    if (!vp.anchorModel) patch.anchorModel = viewportModelPoint(store.project, vp);
    store.exec({ type: 'updateViewport', sheetId, id: vpId, patch }, t(lang, 'cvs_undo_resize_view'));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_resize_view');
  }
}

/**
 * Muda a escala da vista. Com `fitFrame` (padrão), a moldura cresce/encolhe junto para enquadrar o conteúdo — o
 * comportamento esperado ao trocar 1:100 por 1:50 (ArchiCAD). Sem ele, a moldura fica e o desenho é recortado (Revit).
 */
export function setViewportScaleAction(store: ProjectStore, sheetId: Id, vpId: Id, scale: number, fitFrame = true, aplicarTodos = false): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  const vp = s?.viewports.find((v) => v.id === vpId);
  if (!s || !vp) return t(lang, 'cvs_view_missing');
  if (!(Number.isFinite(scale) && scale > 0)) return t(lang, 'cvs_scale_positive');
  if (vp.locked === true) return t(lang, 'cvs_locked_scale');
  // Desenho da composição do detalhamento: a escala mora na configuração da peça e o desenho é regerado nela.
  if (
    vp.view.kind === 'armaduraDetail'
    && vp.view.desenho !== undefined
    && vp.view.elementId !== undefined
    && store.project.elements[vp.view.elementId] !== undefined
  ) {
    return definirEscalaDetalhamentoNaPrancha(store, sheetId, vpId, scale, { aplicarTodos, fitFrame, rotulo: t(lang, 'cvs_undo_change_scale') });
  }
  const patch: Partial<Omit<SheetViewport, 'id'>> = { scale };
  if (!vp.anchorModel) patch.anchorModel = viewportModelPoint(store.project, vp);
  if (fitFrame) {
    const size = fitSizeMm(store.project, vp.view, scale);
    if (size) Object.assign(patch, centredBox(s, vp, size));
  }
  try {
    store.exec({ type: 'updateViewport', sheetId, id: vpId, patch }, t(lang, 'cvs_undo_change_scale'));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_change_scale');
  }
}

/**
 * Troca o ponto de vista 3D da vista selecionada: `pointId` escolhe um ponto salvo do catálogo; `null` volta ao
 * enquadramento padrão (decisão 0040). Só vale para vista 3D. Devolve a recusa, ou null quando gravou.
 */
export function setViewportView3DPointAction(store: ProjectStore, sheetId: Id, vpId: Id, pointId: Id | null): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  const vp = s?.viewports.find((v) => v.id === vpId);
  if (!s || !vp) return t(lang, 'cvs_view_missing');
  if (vp.view.kind !== '3d') return t(lang, 'cvs_3d_point_only');
  const view: SheetViewSource = pointId ? { kind: '3d', pointId } : { kind: '3d' };
  try {
    store.exec({ type: 'updateViewport', sheetId, id: vpId, patch: { view } }, t(lang, 'cvs_undo_change_3d_point'));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_change_point');
  }
}

/** Ajusta a moldura ao conteúdo na escala atual, mantendo o centro (Revit: *Size Crop* > Fit). */
export function fitViewportAction(store: ProjectStore, sheetId: Id, vpId: Id, padMm = 8): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  const vp = s?.viewports.find((v) => v.id === vpId);
  if (!s || !vp) return t(lang, 'cvs_view_missing');
  const size = fitSizeMm(store.project, vp.view, vp.scale, padMm);
  if (!size) return t(lang, 'cvs_view_no_model');
  if (vp.locked === true) return t(lang, 'cvs_locked_frame');
  const next = centredBox(s, vp, size);
  try {
    store.exec({ type: 'updateViewport', sheetId, id: vpId, patch: { at: next.at, size: next.size, anchor: next.anchor, anchorModel: vp.anchorModel ?? viewportModelPoint(store.project, vp) } }, t(lang, 'cvs_undo_fit_frame'));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_fit_frame');
  }
}

/**
 * Move o conteúdo dentro da moldura (pan da vista): desloca a âncora em mm de papel, sem tocar na caixa e sem o limite
 * artificial do `offset` antigo (o desenho pode sair de vista e voltar).
 */
export function moveViewportContentAction(store: ProjectStore, sheetId: Id, vpId: Id, offset: { x: number; y: number }): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  const vp = s?.viewports.find((v) => v.id === vpId);
  if (!s || !vp) return t(lang, 'cvs_view_missing');
  if (vp.locked === true) return t(lang, 'cvs_locked_content');
  if (!(Number.isFinite(offset.x) && Number.isFinite(offset.y))) return t(lang, 'cvs_offset_finite');
  const base = viewportAnchor(vp);
  try {
    store.exec({ type: 'updateViewport', sheetId, id: vpId, patch: { anchor: { x: base.x + offset.x, y: base.y + offset.y }, offset: undefined, ...(vp.anchorModel ? {} : { anchorModel: viewportModelPoint(store.project, vp) }) } }, t(lang, 'cvs_undo_move_content'));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_move_content');
  }
}

/** Trava/destrava a vista (Revit: *Pin*): travada, ela não se move, não se redimensiona e não troca de escala. */
export function toggleViewportLockAction(store: ProjectStore, sheetId: Id, vpId: Id): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  const vp = s?.viewports.find((v) => v.id === vpId);
  if (!s || !vp) return t(lang, 'cvs_view_missing');
  try {
    store.exec(
      { type: 'updateViewport', sheetId, id: vpId, patch: { locked: vp.locked !== true } },
      t(lang, vp.locked === true ? 'cvs_undo_unlock_view' : 'cvs_undo_lock_view'),
    );
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_lock_view');
  }
}

/** Mensagem de recusa para as propriedades da folha (tamanho, margem), ou null se a prancha está válida. */
export function sheetProblem(s: Sheet): string | null {
  return sheetIssue(s) ?? s.viewports.map((v) => viewportIssue(s, v)).find((x) => x !== null) ?? null;
}

/** Desenho de todas as pranchas, na ordem da lista (o que o PDF imprime). */
export function sheetDrawLists(p: Project, lang: Lang = useI18n.getState().lang): SheetDrawList[] {
  return projectSheets(p)
    .map((s) => buildSheetDrawList(p, s.id, lang))
    .filter((d): d is SheetDrawList => d !== null);
}

/** PDF com uma página por prancha. Sem pranchas: null (nada a exportar). */
export function sheetsPdfOf(p: Project, lang: Lang = useI18n.getState().lang): Uint8Array | null {
  const lists = sheetDrawLists(p, lang);
  if (lists.length === 0) return null;
  return exportSheetsPdf(lists.map(pdfSheetOf), p.name);
}

/**
 * Sem pranchas, o PDF exporta a planta do nível atual numa prancha nova (escala 1:100), para não virar beco sem saída.
 * São dois comandos com desfazer (criar prancha, colocar a vista). Devolve o id da prancha criada.
 */
export function pranchaDaPlantaAtual(store: ProjectStore, levelId: Id, planId?: Id): Id {
  // `planId` (decisão 0060 §6): a planta de disciplina ativa; desconhecido ou de outro nível cai na padrão.
  const pid = planViewFor(store.project, levelId, planId)?.id;
  const view: SheetViewSource = pid === undefined ? { kind: 'plan', levelId } : { kind: 'plan', levelId, planId: pid };
  // Um único passo de desfazer: prancha e vista somem juntas (com Ctrl+Z não sobra prancha vazia).
  let id = '';
  store.transaction(t(useI18n.getState().lang, 'cvs_undo_create_sheet_plan'), () => {
    id = addSheetAction(store);
    addViewAction(store, id, view, 100, true);
  });
  return id;
}


/** Tira a caixa de cima do selo pelo menor deslocamento (para o lado ou para cima/baixo); sem lugar, fica onde está. */
function foraDoSelo(v: Rect, selo: Rect, inner: { x0: number; y0: number; x1: number; y1: number }): { x: number; y: number } {
  if (!overlaps(v, selo)) return { x: v.x, y: v.y };
  const saidas = [
    { x: selo.x - v.w, y: v.y },
    { x: selo.x + selo.w, y: v.y },
    { x: v.x, y: selo.y + selo.h },
    { x: v.x, y: selo.y - v.h },
  ].filter((c) => c.x >= inner.x0 - 1e-6 && c.y >= inner.y0 - 1e-6 && c.x + v.w <= inner.x1 + 1e-6 && c.y + v.h <= inner.y1 + 1e-6);
  const dist = (c: { x: number; y: number }): number => Math.abs(c.x - v.x) + Math.abs(c.y - v.y);
  return saidas.sort((a, b) => dist(a) - dist(b))[0] ?? { x: v.x, y: v.y };
}

/**
 * Muda folha (tamanho, orientação ou margem) reencaixando as vistas na nova área de desenho, em vez de recusar quando
 * alguma ficaria fora. É um único passo de desfazer: primeiro as vistas encolhem/movem, depois a folha muda (o comando
 * `updateSheet` valida a folha nova com as vistas já dentro). Devolve a recusa, ou null quando gravou.
 */
export function changeSheetAction(store: ProjectStore, sheetId: Id, patch: Partial<Pick<Sheet, 'size' | 'orientation' | 'margin' | 'margins' | 'paperMm' | 'stamp'>>): string | null {
  const lang = useI18n.getState().lang;
  const s = sheetOf(store.project, sheetId);
  if (!s) return t(lang, 'cvs_sheet_missing_err');
  const next: Sheet = { ...s, ...patch };
  const inner = sheetInnerBox(next);
  const selo = stampBoxOf(store.project, next);
  const cmds: Command[] = [];
  for (const v of s.viewports) {
    const w = Math.max(5, Math.min(v.size.w, inner.x1 - inner.x0));
    const h = Math.max(5, Math.min(v.size.h, inner.y1 - inner.y0));
    let x = Math.min(Math.max(v.at.x, inner.x0), inner.x1 - w);
    let y = Math.min(Math.max(v.at.y, inner.y0), inner.y1 - h);
    ({ x, y } = foraDoSelo({ x, y, w, h }, selo, inner));
    const moved = Math.abs(x - v.at.x) > 1e-6 || Math.abs(y - v.at.y) > 1e-6;
    const resized = Math.abs(w - v.size.w) > 1e-6 || Math.abs(h - v.size.h) > 1e-6;
    if (!moved && !resized) continue;
    const patch: Partial<Omit<SheetViewport, 'id'>> = { at: { x, y }, size: { w, h } };
    // A âncora acompanha o deslocamento (o desenho continua relativo à caixa) e a caixa nova.
    if (v.anchor) patch.anchor = { x: v.anchor.x + (x - v.at.x), y: v.anchor.y + (y - v.at.y) };
    if (!v.anchorModel) patch.anchorModel = viewportModelPoint(store.project, v);
    cmds.push({ type: 'updateViewport', sheetId, id: v.id, patch });
  }
  try {
    store.exec({ type: 'batch', commands: [...cmds, { type: 'updateSheet', id: sheetId, patch }] }, t(lang, 'cvs_undo_change_sheet'));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : t(lang, 'cvs_failed_change_sheet');
  }
}
