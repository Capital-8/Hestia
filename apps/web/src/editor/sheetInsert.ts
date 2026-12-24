/* eslint-disable max-lines -- inserção em lote, legenda refluída em colunas e divisão em duas vistas no mesmo módulo. */
import {
  areaPlanOf,
  acharPlantaIncendio,
  DETALHES_PREVENTIVO,
  disciplineOfElement,
  isComponent,
  itensLegendaPreventivo,
  legendaDaVista,
  planGraphicsOf,
  newViewportId,
  projectSheets,
  sectionGraphicsOf,
  sectionLineOf,
  sheetInnerBox,
  sheetIssue,
  sheetOf,
  sheetTemplateOf,
  stampBoxOf,
  viewSourceIssue,
  viewportIssue,
  partesDoDetalheArmadura,
  escalaDaParteDetalheArmadura,
  kindDoSeletorDetalheArmadura,
  SHEET_TEMPLATE_PREVENTIVO_ID,
  type Id,
  type Lang,
  type Project,
  type ProjectStore,
  type Sheet,
  type SheetViewport,
  type SheetViewSource,
  esquemaDeMontagemDoQuadro,
} from '@hestia/model';
import { areaTableLevelsSizeMm, armaduraDetailContentMm, caixaDaSecaoHorizontalPilar, computeSectionCached, detalhePreventivoContentMm, escalaDoDetalhePreventivo, familyDetailContentMm, legendaPreventivoSizeMm, mepSheetSizeMm, obraFrameBox, planoEmergenciaContentMm, scheduleTableSizeMm, sectionBox, sheetListSizeMm, tamanhoDoEsquemaDoQuadro, viewportModelPoint, viewportModelPointOfView, STAMP_H, STAMP_W } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { addSheetAction, defaultViewSize, newSheet, SCALE_OPTIONS } from './sheetActions.ts';
import { tamanhoComMarcadores } from './sheetMarcadores.ts';
import { viewTitleReserveMm } from './sheetTitle.ts';

export const titleReserveMm = viewTitleReserveMm;

/**
 * Inserção em lote de vistas nas pranchas (decisão 0022): escolhe a escala que cabe, calcula o tamanho do conteúdo e
 * coloca tudo num único passo de desfazer. O que é puro fica aqui para o teste; a tela só chama.
 */

/** Folga entre a caixa da vista e a área de desenho / as outras vistas (mm de papel). */
const SPACING_MM = 10;
/** Folga em volta do conteúdo da vista (mm de papel), nas plantas e no 3D. */
const CONTENT_PADDING_MM = 30;
/** Folga em volta do corte/elevação (m de modelo), convertida pela escala como o resto do desenho. */
const SECTION_PADDING_M = 0.3;
/** Tamanhos fixos das vistas que não vêm do modelo (mm de papel). */
const AREA_TABLE_SIZE = { w: 120, h: 120 } as const;
/** Tamanho fixo da tabela do dimensionamento hidráulico (mm de papel), para caber numa A4 retrato com a margem padrão. */
const TABELA_HIDRAULICA_SIZE = { w: 180, h: 130 } as const;
/** Tamanho do diagrama unifilar na escala natural (1:50); a caixa cresce na mesma proporção ao diminuir o denominador. */
const UNIFILAR_SIZE_AT_50 = { w: 160, h: 110 } as const;
const UNIFILAR_NATURAL_SCALE = 50;
const MODEL_3D_SIZE = { w: 180, h: 130 } as const;
/** Prancha usada para o tamanho padrão de uma vista quando o nível não tem geometria (A3 deitada). */
const FALLBACK_SHEET = { size: 'A3', orientation: 'landscape', margin: 10 } as const;

interface Size {
  w: number;
  h: number;
}

/** Tamanho padrão de uma vista sem conteúdo (o mesmo de `defaultViewSize` numa A3). */
const fallbackSize = (view: SheetViewSource): Size => defaultViewSize(FALLBACK_SHEET, view);

/**
 * Tamanho do conteúdo da vista em mm de papel, já com a folga: planta e planta de área usam `extensaoDaObra` (sem o
 * terreno/regiões/lotes); corte e elevação usam `sectionBox(computeSection(...))`; o quadro de áreas e o 3D têm tamanho
 * fixo. Nível sem obra ou vista órfã caem no tamanho padrão do tipo.
 */
export function contentSizeMm(p: Project, view: SheetViewSource, scale: number): Size {
  // 1:100 → 10 mm de papel por metro de modelo (a escala é o denominador).
  const mmPerM = 1000 / scale;
  if (view.kind === 'plan' || view.kind === 'areaPlan') {
    const levelId = view.kind === 'plan' ? view.levelId : areaPlanOf(p, view.planId)?.levelId;
    // A caixa da vista de prancha mede a obra e as cotas, sem o terreno/regiões/lotes (o sítio pode ser muito maior que o edifício).
    const frame = levelId ? obraFrameBox(p, levelId) : null;
    const box = frame ? { minX: frame.minX + 0.5, minY: frame.minY + 0.5, maxX: frame.maxX - 0.5, maxY: frame.maxY - 0.5 } : null;
    if (!box) return fallbackSize(view);
    return {
      w: Math.max(0, box.maxX - box.minX) * mmPerM + CONTENT_PADDING_MM,
      h: Math.max(0, box.maxY - box.minY) * mmPerM + CONTENT_PADDING_MM,
    };
  }
  if (view.kind === 'section') {
    const section = p.views.find((v) => v.id === view.sectionId);
    if (!section) return fallbackSize(view);
    if (section.kind === 'columnSection' && section.columnId) {
      const box = caixaDaSecaoHorizontalPilar(p, section.columnId, { ...(section.cutOffsetM !== undefined ? { cutOffsetM: section.cutOffsetM } : {}) });
      return {
        w: (box.maxX - box.minX + SECTION_PADDING_M) * mmPerM,
        h: (box.maxY - box.minY + SECTION_PADDING_M) * mmPerM,
      };
    }
    const result = computeSectionCached(p, sectionLineOf(p, section));
    if (result.cut.length === 0 && result.beyond.length === 0 && result.openings.length === 0) return fallbackSize(view);
    const box = sectionBox(result);
    return {
      w: (box.maxX - box.minX + SECTION_PADDING_M) * mmPerM,
      h: (box.maxY - box.minY + SECTION_PADDING_M) * mmPerM,
    };
  }
  if (view.kind === 'armaduraDetail') return armaduraDetailContentMm(p, view, scale);
  if (view.kind === 'familyDetail') return familyDetailContentMm(p, view, scale) ?? fallbackSize(view);
  if (view.kind === 'detalhePreventivo') return detalhePreventivoContentMm(p, view, scale);
  if (view.kind === 'planoEmergencia') return planoEmergenciaContentMm(p, view, scale) ?? fallbackSize(view);
  if (view.kind === 'mepLegend' && view.part === 'fire') return legendaPreventivoSizeMm(p, view);
  if (view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable' || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes') {
    const tamanho = mepSheetSizeMm(p, view);
    if (tamanho) return tamanho;
  }
  if (view.kind === 'scheduleTable') return scheduleTableSizeMm(p, view, 'pt');
  if (view.kind === 'sheetList') return sheetListSizeMm(p, 'pt');
  if (view.kind === 'areaTable' && view.scope === 'levels') return areaTableLevelsSizeMm(p, view);
  if (view.kind === 'tabelaDimensionamentoHidraulico') return { ...TABELA_HIDRAULICA_SIZE };
  if (view.kind === 'esquemaQuadro') {
    const c = p.elements[view.quadroId];
    if (c?.kind === 'component') return tamanhoDoEsquemaDoQuadro(esquemaDeMontagemDoQuadro(p, c), scale);
  }
  if (view.kind === 'unifilar') {
    const k = UNIFILAR_NATURAL_SCALE / scale;
    return { w: UNIFILAR_SIZE_AT_50.w * k, h: UNIFILAR_SIZE_AT_50.h * k };
  }
  return view.kind === 'areaTable' ? { ...AREA_TABLE_SIZE } : { ...MODEL_3D_SIZE };
}

/** Lugar central da área de desenho para uma vista sozinha (mm de papel), encaixado na folha com o título dentro dela. */
export function centredSpotFor(sheet: Pick<Sheet, 'size' | 'orientation' | 'margin'> & Pick<Sheet, 'viewLabel'>, size: Size): { x: number; y: number } {
  const inner = sheetInnerBox(sheet);
  const yCentro = inner.y0 + Math.max(0, (inner.y1 - inner.y0 - size.h) / 2);
  return {
    x: inner.x0 + Math.max(0, (inner.x1 - inner.x0 - size.w) / 2),
    y: Math.max(yCentro, inner.y0 + titleReserveMm(sheet)),
  };
}

/**
 * Maior escala que cabe na caixa (mm de papel): o menor denominador, testado de 1:20 a 1:500. Se nenhuma couber,
 * devolve a maior escala disponível (1:500) — quem chama decide recusar. Nunca devolve valor fora de `available`.
 */
export function autoScaleForView(p: Project, view: SheetViewSource, box: Size, available: readonly number[] = SCALE_OPTIONS): number {
  const scales = [...available].sort((a, b) => a - b);
  for (const scale of scales) {
    const c = contentSizeMm(p, view, scale);
    if (c.w <= box.w + 1e-6 && c.h <= box.h + 1e-6) return scale;
  }
  return scales[scales.length - 1] ?? 500;
}

/** Legenda e tabelas de papel não têm escala de desenho: empacotam no primeiro lugar livre (ver `addViewsAction`). */
const empacotaNoCanto = (view: SheetViewSource): boolean =>
  view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable' || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes' || view.kind === 'tabelaDimensionamentoHidraulico' || view.kind === 'scheduleTable' || view.kind === 'sheetList';

/** Vista a inserir: com `scale`, usa a escala dada; sem ela, a automática. */
export interface InsertRequest {
  view: SheetViewSource;
  scale?: number;
}

type Rect = { x: number; y: number; w: number; h: number };

/**
 * Primeiro lugar livre para uma caixa nova na prancha, com 10 mm de afastamento das vistas existentes (e das já
 * planejadas) e sem tocar o carimbo; null se não houver. É o que a inserção em lote e a prévia da janela usam.
 */
export function freeSpotFor(sheet: Sheet, planned: readonly SheetViewport[], size: Size, stampBox?: Rect): { x: number; y: number } | null {
  const inner = sheetInnerBox(sheet);
  const stamp: Rect = stampBox ?? { x: inner.x1 - STAMP_W, y: inner.y0, w: STAMP_W, h: STAMP_H };
  const reserve = titleReserveMm(sheet);
  // O título fica abaixo da caixa; os 10 mm de afastamento entre vistas já o acomodam (o título tem no máximo 7 mm).
  const obstacles = [...sheet.viewports, ...planned].map((v) => ({
    x0: v.at.x - SPACING_MM,
    y0: v.at.y - SPACING_MM,
    x1: v.at.x + v.size.w + SPACING_MM,
    y1: v.at.y + v.size.h + SPACING_MM,
  }));
  const selo = { x0: stamp.x, y0: stamp.y, x1: stamp.x + stamp.w, y1: stamp.y + stamp.h };
  const cruza = (a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }): boolean =>
    a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;
  // Posições candidatas: o canto da área útil e as bordas livres de cada obstáculo (não uma grade fixa de 10 mm, que
  // perdia vãos apertados de medidas decimais entre dois detalhes).
  const xCand = [...new Set([inner.x0, ...[...obstacles, selo].map((o) => o.x1)])].sort((a, b) => a - b);
  const yCand = [...new Set([inner.y0 + reserve, ...[...obstacles, selo].map((o) => o.y1)]), stamp.y + stamp.h + reserve].sort((a, b) => a - b);
  for (const atY of yCand) {
    if (atY < inner.y0 + reserve - 1e-6 || atY + size.h > inner.y1 + 1e-6) continue;
    for (const x0 of xCand) {
      if (x0 < inner.x0 - 1e-6 || x0 + size.w > inner.x1 + 1e-6) continue;
      const caixa = { x0, y0: atY, x1: x0 + size.w, y1: atY + size.h };
      const comTitulo = { x0, y0: atY - reserve, x1: x0 + size.w, y1: atY + size.h };
      if (cruza(comTitulo, selo)) continue;
      if (obstacles.some((o) => cruza(caixa, o))) continue;
      return { x: x0, y: atY };
    }
  }
  return null;
}

/** Número em mm para as mensagens de recusa: inteiro ou uma casa decimal, sem sufixo inútil. */
const mmTexto = (v: number): string => String(Math.round(v * 10) / 10);

/** Mensagem de recusa de uma vista: legenda e demais vistas informam o tamanho necessário e a área útil. */
function erroVistaNaoCabe(lang: Lang, view: SheetViewSource, n: number, size: Size, innerSize: Size): Error {
  const args = { n, w: mmTexto(size.w), h: mmTexto(size.h), aw: mmTexto(innerSize.w), ah: mmTexto(innerSize.h) };
  return new Error(t(lang, view.kind === 'mepLegend' ? 'cvs_legend_does_not_fit' : 'cvs_view_does_not_fit', args));
}

/** A legenda completa tem parte elétrica e parte de incêndio/sinalização? Só então vale dividi-la em duas vistas. */
function podeDividirLegenda(p: Project, view: SheetViewSource, lang: Lang): view is Extract<SheetViewSource, { kind: 'mepLegend' }> {
  if (view.kind !== 'mepLegend' || view.part !== undefined) return false;
  const temEletrica = legendaDaVista(p, view.levelId, view.planId).length > 0;
  const temIncendio = itensLegendaPreventivo(p, { ...(view.levelId === undefined ? {} : { levelId: view.levelId }), lang }).length > 0;
  return temEletrica && temIncendio;
}

interface InsertPlano {
  planned: SheetViewport[];
  movida?: { id: Id; at: { x: number; y: number }; from: { x: number; y: number } };
}

/** Tenta encaixar uma vista no estado de plano (cópia), inclusive encostando a única vista existente no canto. */
function planejarVista(
  p: Project,
  sheet: Sheet,
  state: InsertPlano,
  view: SheetViewSource,
  scale: number,
  size: Size,
  innerSize: Size,
  stamp: Rect,
  reqsCount: number,
): boolean {
  if (!(size.w <= innerSize.w + 1e-6 && size.h + titleReserveMm(sheet) <= innerSize.h + 1e-6)) return false;
  // Uma vista de desenho sozinha numa prancha vazia entra centrada na área útil, não encostada no canto.
  // Legenda e tabelas de papel empacotam do canto: assim duas tabelas grandes cabem na mesma folha.
  const centra = reqsCount === 1 && sheet.viewports.length === 0 && !empacotaNoCanto(view);
  let spot = centra ? centredSpotFor(sheet, size) : freeSpotFor(sheet, state.planned, size, stamp);
  if (!spot && state.planned.length === 0 && sheet.viewports.length === 1 && !state.movida) {
    const only = sheet.viewports[0]!;
    if (only.locked !== true) {
      const canto = freeSpotFor({ ...sheet, viewports: [] }, [], only.size, stamp);
      const mudou = canto !== null && (Math.abs(canto.x - only.at.x) > 1e-6 || Math.abs(canto.y - only.at.y) > 1e-6);
      if (canto && mudou) {
        const comCanto = { ...sheet, viewports: [{ ...only, at: canto }] };
        const aindaCabe = freeSpotFor(comCanto, state.planned, size, stamp);
        if (aindaCabe) {
          state.movida = { id: only.id, at: canto, from: only.at };
          spot = aindaCabe;
        }
      }
    }
  }
  if (!spot) return false;
  state.planned.push({
    id: newViewportId(),
    view,
    at: spot,
    size,
    scale,
    anchorModel: viewportModelPointOfView(p, view, scale),
  });
  return true;
}

/**
 * Planeja a inserção em lote sem gravar: cada vista no primeiro lugar livre; legenda que não couber é refluída em
 * colunas (no tamanho de `contentSizeMm`) e, se ainda não couber, dividida em elétrica / incêndio+sinalização, lado a
 * lado ou uma abaixo da outra. Só recusa quando nem dividida cabe; nesse caso a mensagem diz os tamanhos.
 */
export function planViewsInsertion(p: Project, sheet: Sheet, reqs: readonly InsertRequest[], lang: Lang): InsertPlano {
  const inner = sheetInnerBox(sheet);
  const innerSize = { w: inner.x1 - inner.x0, h: inner.y1 - inner.y0 };
  const state: InsertPlano = { planned: [] };
  const stamp = stampBoxOf(p, sheet);
  for (const [i, req] of reqs.entries()) {
    const sourceIssue = viewSourceIssue(p, req.view);
    if (sourceIssue) throw new Error(sourceIssue);
    const scale = req.scale ?? autoScaleForView(p, req.view, innerSize);
    if (!(Number.isFinite(scale) && scale > 0)) throw new Error(t(lang, 'cvs_scale_positive'));
    const size = tamanhoComMarcadores(p, req.view, scale, contentSizeMm(p, req.view, scale), innerSize);
    const tentativa: InsertPlano = { planned: [...state.planned], ...(state.movida ? { movida: state.movida } : {}) };
    if (planejarVista(p, sheet, tentativa, req.view, scale, size, innerSize, stamp, reqs.length)) {
      state.planned = tentativa.planned;
      state.movida = tentativa.movida;
      continue;
    }
    if (podeDividirLegenda(p, req.view, lang)) {
      const partes: SheetViewSource[] = [
        { ...req.view, part: 'electrical' },
        { ...req.view, part: 'fire' },
      ];
      const dividida: InsertPlano = { planned: [...state.planned], ...(state.movida ? { movida: state.movida } : {}) };
      let cabe = true;
      for (const parte of partes) {
        const tamanhoParte = contentSizeMm(p, parte, scale);
        if (!planejarVista(p, sheet, dividida, parte, scale, tamanhoParte, innerSize, stamp, reqs.length)) {
          cabe = false;
          break;
        }
      }
      if (cabe) {
        state.planned = dividida.planned;
        state.movida = dividida.movida;
        continue;
      }
    }
    throw erroVistaNaoCabe(lang, req.view, i + 1, size, innerSize);
  }
  return state;
}

/**
 * Insere várias vistas na prancha num único passo de desfazer, cada uma no primeiro lugar livre com 10 mm de
 * afastamento (da esquerda para a direita, de baixo para cima). Sem escala, escolhe a maior que cabe. Legenda que não
 * caiba é refluída em colunas e, se preciso, dividida em duas vistas. Se alguma não couber, lança erro no idioma ativo
 * antes de gravar qualquer coisa.
 */
/** Expande um detalhe de armadura sem `part` nas partes do tipo, com as escalas de convenção. */
export function expandirRequisicoesArmadura(p: Project, view: SheetViewSource, scale?: number): InsertRequest[] {
  if (view.kind !== 'armaduraDetail' || view.part !== undefined) return [{ view, ...(scale !== undefined ? { scale } : {}) }];
  const kind = kindDoSeletorDetalheArmadura(p, view);
  const partes = kind ? partesDoDetalheArmadura(kind) : [];
  return partes.map((pt) => ({ view: { ...view, part: pt.part }, scale: scale ?? pt.scale }));
}

export function addViewsAction(store: ProjectStore, sheetId: Id, reqs: InsertRequest[]): Id[] {
  const lang = useI18n.getState().lang;
  const sheet = sheetOf(store.project, sheetId);
  if (!sheet) throw new Error(t(lang, 'cvs_sheet_missing_err'));
  const expandidos = reqs.flatMap((r) => expandirRequisicoesArmadura(store.project, r.view, r.scale));
  const { planned, movida } = planViewsInsertion(store.project, sheet, expandidos, lang);

  store.transaction(t(lang, 'cvs_undo_add_views'), () => {
    if (movida) {
      const only = sheet.viewports.find((v) => v.id === movida.id)!;
      const dx = movida.at.x - movida.from.x;
      const dy = movida.at.y - movida.from.y;
      const patch: Partial<Omit<SheetViewport, 'id'>> = {
        at: movida.at,
        ...(only.anchor ? { anchor: { x: only.anchor.x + dx, y: only.anchor.y + dy } } : {}),
        ...(only.anchorModel ? {} : { anchorModel: viewportModelPoint(store.project, only) }),
      };
      store.exec({ type: 'updateViewport', sheetId, id: movida.id, patch }, t(lang, 'cvs_undo_move_one'));
    }
    for (const viewport of planned) {
      store.exec({ type: 'addViewport', sheetId, viewport }, t(lang, 'cvs_undo_add_view'));
    }
  });
  return planned.map((v) => v.id);
}

/**
 * Cria uma prancha por nível, na ordem física dos níveis, com a planta do nível na área de desenho: a caixa da vista
 * começa no canto inferior esquerdo da área de desenho com 10 mm de folga (o desenho fica centrado dentro dela). Nome
 * `Planta — <nível>`, número automático e carimbo preenchido por `newSheet`. Tudo num único passo de desfazer.
 */
export function sheetsPerLevelAction(store: ProjectStore, scale = 100): Id[] {
  const lang = useI18n.getState().lang;
  if (!(Number.isFinite(scale) && scale > 0)) throw new Error(t(lang, 'cvs_scale_positive'));
  const levels = [...store.project.levels];
  const ids: Id[] = [];
  store.transaction(t(lang, 'cvs_undo_create_level_sheets'), () => {
    for (const level of levels) {
      const sheet: Sheet = { ...newSheet(store.project), name: t(lang, 'cvs_plan_sheet_name', { level: level.name }) };
      const inner = sheetInnerBox(sheet);
      const view: SheetViewSource = { kind: 'plan', levelId: level.id };
      const box = { w: inner.x1 - inner.x0 - 2 * SPACING_MM, h: inner.y1 - inner.y0 - 2 * SPACING_MM };
      let escala = scale;
      let want = contentSizeMm(store.project, view, escala);
      if (want.w > box.w + 1e-6 || want.h > box.h + 1e-6) {
        escala = autoScaleForView(store.project, view, box);
        want = contentSizeMm(store.project, view, escala);
      }
      const size: Size = {
        w: Math.max(1, Math.min(want.w, box.w)),
        h: Math.max(1, Math.min(want.h, box.h)),
      };
      const at = { x: inner.x0 + SPACING_MM, y: inner.y0 + SPACING_MM };
      const viewport: SheetViewport = {
        id: newViewportId(),
        view,
        at,
        size,
        scale: escala,
        anchorModel: viewportModelPointOfView(store.project, view, escala),
      };
      const issue = viewportIssue(sheet, viewport);
      if (issue) throw new Error(issue);
      store.exec({ type: 'addSheet', sheet }, t(lang, 'cvs_undo_create_sheet'));
      store.exec({ type: 'addViewport', sheetId: sheet.id, viewport }, t(lang, 'cvs_undo_add_view'));
      ids.push(sheet.id);
    }
  });
  return ids;
}

/**
 * Cria o conjunto assistido de pranchas do preventivo, num único passo de desfazer: uma prancha por pavimento (planta de
 * incêndio do nível, quando existe, mais o quadro de áreas por pavimento daquele nível), uma prancha de legenda
 * (legenda do projeto inteiro mais o quadro de áreas de todos os pavimentos) e uma prancha de detalhes (detalhes das
 * famílias de incêndio usadas; sem eles, um texto editável de orientação). Todas usam o modelo de folha e o carimbo do
 * preventivo; os campos de responsáveis técnicos e registro nascem vazios. As pranchas entram já completas num comando em
 * lote: o desenho de cada vista continua no cache por vista, então criar ou mover uma não recalcula as demais.
 */
export function preventivoSheetSetAction(store: ProjectStore, opts: { scale?: number } = {}): Id[] {
  const lang = useI18n.getState().lang;
  const p = store.project;
  const scale = opts.scale ?? 100;
  if (!(Number.isFinite(scale) && scale > 0)) throw new Error(t(lang, 'cvs_scale_positive'));
  const tpl = sheetTemplateOf(p, SHEET_TEMPLATE_PREVENTIVO_ID);
  if (!tpl) throw new Error(t(lang, 'prn29_err_template_missing'));
  const today = new Date();
  const discipline = t(lang, 'prevp_discipline');
  const created: Sheet[] = [];
  const nextSheet = (name: string): Sheet => {
    // A numeração enxerga as pranchas já planejadas nesta chamada, sem repetir número.
    const base = newSheet({ ...p, sheets: [...projectSheets(p), ...created] }, today);
    return {
      ...base,
      name,
      size: tpl.size,
      orientation: tpl.orientation,
      margin: tpl.margin,
      margins: tpl.margins ? { ...tpl.margins } : undefined,
      ...(tpl.paperMm ? { paperMm: { ...tpl.paperMm } } : {}),
      stamp: { templateId: tpl.stampId, ...(tpl.anchor ? { anchor: tpl.anchor } : {}) },
      discipline,
      titleBlock: {
        ...base.titleBlock,
        project: p.name,
        preventiveTitle: p.name,
        analysisStatus: '',
        address: '',
        responsible: '',
        responsibleRegistration: '',
        responsible2: '',
        responsible2Registration: '',
      },
    };
  };
  const pushViewport = (sheet: Sheet, view: SheetViewSource, vpScale: number, size?: Size, at?: { x: number; y: number }): void => {
    const s = size ?? contentSizeMm(p, view, vpScale);
    const pos = at ?? freeSpotFor(sheet, [], s, stampBoxOf(p, sheet));
    if (!pos) {
      const box = sheetInnerBox(sheet);
      throw new Error(t(lang, 'cvs_view_does_not_fit', {
        n: sheet.viewports.length + 1,
        w: mmTexto(s.w),
        h: mmTexto(s.h),
        aw: mmTexto(box.x1 - box.x0),
        ah: mmTexto(box.y1 - box.y0),
      }));
    }
    const vp: SheetViewport = {
      id: newViewportId(),
      view,
      at: pos,
      size: s,
      scale: vpScale,
      anchorModel: viewportModelPointOfView(p, view, vpScale),
    };
    const issue = viewportIssue(sheet, vp) ?? viewSourceIssue(p, view);
    if (issue) throw new Error(issue);
    sheet.viewports = [...sheet.viewports, vp];
  };

  const temConteudoPreventivo = (levelId: Id): boolean =>
    Object.values(p.elements).some((e) => 'levelId' in e && e.levelId === levelId && (e.kind === 'room' || (isComponent(e) && (e.familyId.startsWith('fam_inc_') || disciplineOfElement(e, p) === 'preventivo'))))
    || Object.values(p.rotasFuga ?? {}).some((r) => r.nivelId === levelId);
  for (const level of p.levels) {
    // Coberturas e pavimentos sem nenhum item de preventivo não geram prancha vazia.
    if (!temConteudoPreventivo(level.id)) continue;
    const sheet = nextSheet(t(lang, 'prevp_floor_sheet_name', { level: level.name }));
    const pv = acharPlantaIncendio(p, level.id);
    const planView: SheetViewSource = pv ? { kind: 'plan', levelId: level.id, planId: pv.id } : { kind: 'plan', levelId: level.id };
    const inner = sheetInnerBox(sheet);
    const boxPlanta = { w: inner.x1 - inner.x0 - 2 * SPACING_MM, h: inner.y1 - inner.y0 - 2 * SPACING_MM };
    let escalaPlano = scale;
    let want = contentSizeMm(p, planView, escalaPlano);
    if (want.w > boxPlanta.w + 1e-6 || want.h > boxPlanta.h + 1e-6) {
      escalaPlano = autoScaleForView(p, planView, boxPlanta);
      want = contentSizeMm(p, planView, escalaPlano);
    }
    const planSize: Size = {
      w: Math.max(1, Math.min(want.w, boxPlanta.w)),
      h: Math.max(1, Math.min(want.h, boxPlanta.h)),
    };
    const planAt = { x: inner.x0 + SPACING_MM, y: inner.y0 + SPACING_MM };
    pushViewport(sheet, planView, escalaPlano, planSize, planAt);
    pushViewport(sheet, { kind: 'areaTable', scope: 'levels', levelId: level.id }, 100);
    const issue = sheetIssue(sheet);
    if (issue) throw new Error(issue);
    created.push(sheet);
  }

  const legend = nextSheet(t(lang, 'prevp_legend_sheet_name'));
  // A prancha do preventivo não mistura a legenda elétrica: só incêndio e sinalização.
  pushViewport(legend, { kind: 'mepLegend', part: 'fire' }, 100);
  pushViewport(legend, { kind: 'areaTable', scope: 'levels' }, 100);
  const legendIssue = sheetIssue(legend);
  if (legendIssue) throw new Error(legendIssue);
  created.push(legend);

  // Detalhes: os das famílias de incêndio usadas mais os detalhes construtivos típicos (sempre disponíveis),
  // divididos em pranchas quando não couberem numa só. Sem detalhe algum, nenhuma prancha vazia é criada.
  const detalhesViews: SheetViewSource[] = [];
  const seenDetails = new Set<string>();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || !e.familyId.startsWith('fam_inc_')) continue;
    const familia = p.componentFamilies?.[e.familyId];
    if (!familia?.detalhes?.length) continue;
    for (const detalhe of familia.detalhes) {
      const key = `${e.familyId}:${detalhe.id}`;
      if (seenDetails.has(key)) continue;
      seenDetails.add(key);
      detalhesViews.push({ kind: 'familyDetail', componentId: e.id, detailId: detalhe.id });
    }
  }
  for (const d of DETALHES_PREVENTIVO) {
    const key = `prev:${d.id}`;
    if (seenDetails.has(key)) continue;
    seenDetails.add(key);
    detalhesViews.push({ kind: 'detalhePreventivo', detalhe: d.id });
  }
  // Empacota os maiores detalhes primeiro: o encaixe em vão livre fica mais denso e um detalhe pequeno sozinho não
  // abre uma prancha nova quando caberia no vão que sobrou da anterior.
  const detalhesComTamanho = detalhesViews
    .map((view) => {
      const natural = naturalScaleOf(p, view);
      return { view, natural, size: contentSizeMm(p, view, natural) };
    })
    .sort((a, b) => b.size.w * b.size.h - a.size.w * a.size.h || a.view.kind.localeCompare(b.view.kind));
  let detalhesSheet: Sheet | null = null;
  for (const { view, natural, size } of detalhesComTamanho) {
    if (!detalhesSheet) {
      detalhesSheet = nextSheet(t(lang, 'prevp_details_sheet_name'));
    } else if (!freeSpotFor(detalhesSheet, detalhesSheet.viewports, size, stampBoxOf(p, detalhesSheet))) {
      const issue = sheetIssue(detalhesSheet);
      if (issue) throw new Error(issue);
      created.push(detalhesSheet);
      detalhesSheet = nextSheet(t(lang, 'prevp_details_sheet_name'));
    }
    pushViewport(detalhesSheet, view, natural);
  }
  if (detalhesSheet) {
    const detailsIssue = sheetIssue(detalhesSheet);
    if (detailsIssue) throw new Error(detailsIssue);
    created.push(detalhesSheet);
  }

  store.exec(
    { type: 'batch', commands: created.map((sheet) => ({ type: 'addSheet' as const, sheet })) },
    t(lang, 'prevp_undo_create_set'),
  );
  return created.map((s) => s.id);
}

/** Escala natural de uma vista (a que ela tem no projeto), usada ao arrastá-la do navegador para a prancha. */
export function naturalScaleOf(p: Project, view: SheetViewSource): number {
  if (view.kind === 'plan') return planGraphicsOf(p, view.levelId, view.planId).scale;
  if (view.kind === 'areaPlan') return areaPlanOf(p, view.planId)?.scale ?? 100;
  if (view.kind === 'section') return sectionGraphicsOf(p).scale;
  if (view.kind === 'armaduraDetail') {
    const kind = kindDoSeletorDetalheArmadura(p, view);
    return kind ? escalaDaParteDetalheArmadura(kind, view.part) : 25;
  }
  if (view.kind === 'familyDetail') {
    const c = p.elements[view.componentId];
    const detalhe = c?.kind === 'component' ? p.componentFamilies?.[c.familyId]?.detalhes?.find((d) => d.id === view.detailId) : undefined;
    return detalhe !== undefined && detalhe.escala > 0 ? detalhe.escala : 20;
  }
  if (view.kind === 'detalhePreventivo') return escalaDoDetalhePreventivo(view.detalhe);
  if (view.kind === 'planoEmergencia') return planGraphicsOf(p, view.levelId).scale;
  if (view.kind === 'tabelaDimensionamentoHidraulico') return 1;
  if (view.kind === 'unifilar') return UNIFILAR_NATURAL_SCALE;
  // O quadro é pequeno: 1:2 deixa os condutores e os números legíveis no papel.
  if (view.kind === 'esquemaQuadro') return 2;
  // Legenda e tabelas são desenho em papel: não têm escala de vista, mas a escala guardada é 1:100 (sem efeito no desenho).
  return 100;
}

/** Plano de uma vista arrastada: onde a caixa fica, em que escala e se a escala teve de descer para caber. */
export interface DragPlacement {
  at: { x: number; y: number };
  size: Size;
  scale: number;
  /** A escala natural não coube na folha e foi trocada pela maior que cabe. */
  adjusted: boolean;
}

/**
 * Coloca a vista arrastada com o centro no ponto onde o ponteiro foi solto, na escala natural da vista (como o Revit).
 * Se essa escala não couber na área de desenho, desce para a maior que cabe; se nem assim couber, devolve null.
 */
export function dragPlacement(p: Project, sheet: Sheet, view: SheetViewSource, centre: { x: number; y: number }): DragPlacement | null {
  const inner = sheetInnerBox(sheet);
  const innerSize = { w: inner.x1 - inner.x0, h: inner.y1 - inner.y0 };
  let scale = naturalScaleOf(p, view);
  let size = contentSizeMm(p, view, scale);
  let adjusted = false;
  const comMarcas = (e: number, s: Size): Size => tamanhoComMarcadores(p, view, e, s, innerSize);
  if (size.w > innerSize.w + 1e-6 || size.h > innerSize.h + 1e-6) {
    scale = autoScaleForView(p, view, innerSize);
    size = contentSizeMm(p, view, scale);
    adjusted = true;
    if (size.w > innerSize.w + 1e-6 || size.h > innerSize.h + 1e-6) return null;
  }
  size = comMarcas(scale, size);
  return {
    at: {
      x: Math.min(Math.max(centre.x - size.w / 2, inner.x0), Math.max(inner.x0, inner.x1 - size.w)),
      y: Math.min(Math.max(centre.y - size.h / 2, inner.y0 + titleReserveMm(sheet)), Math.max(inner.y0 + titleReserveMm(sheet), inner.y1 - size.h)),
    },
    size,
    scale,
    adjusted,
  };
}

/** Grava a vista arrastada na posição já ajustada (encaixe/clamp feitos por quem chama): um passo de desfazer. */
export function addViewportAtAction(store: ProjectStore, sheetId: Id, view: SheetViewSource, placement: DragPlacement): Id {
  const lang = useI18n.getState().lang;
  const sheet = sheetOf(store.project, sheetId);
  if (!sheet) throw new Error(t(lang, 'cvs_sheet_missing_err'));
  const issue = viewSourceIssue(store.project, view);
  if (issue) throw new Error(issue);
  const viewport: SheetViewport = {
    id: newViewportId(),
    view,
    at: placement.at,
    size: placement.size,
    scale: placement.scale,
    anchorModel: viewportModelPointOfView(store.project, view, placement.scale),
  };
  const invalid = viewportIssue(sheet, viewport);
  if (invalid) throw new Error(invalid);
  store.exec({ type: 'addViewport', sheetId, viewport }, t(lang, 'cvs_undo_add_view'));
  return viewport.id;
}

/** Instância da família no projeto para o detalhe: prefere a do tipo pedido; sem instância, null. */
export function instanciaParaDetalhe(p: Project, familiaId: Id, tipoId: Id | null): Id | null {
  const daFamilia = Object.values(p.elements).filter((e) => e.kind === 'component' && e.familyId === familiaId);
  const preferida = daFamilia.find((e) => e.kind === 'component' && e.typeId === tipoId) ?? daFamilia[0];
  return preferida?.id ?? null;
}

/**
 * Insere o detalhe de uma instância de família na prancha (D6b), na escala do detalhe. Sem `sheetId` válido usa a
 * primeira prancha e, se não houver nenhuma, cria uma. Devolve o id do viewport; lança Error se não couber.
 */
export function inserirDetalheDeFamilia(store: ProjectStore, componentId: Id, detailId: string, sheetId?: Id | null): Id {
  const view: SheetViewSource = { kind: 'familyDetail', componentId, detailId };
  const alvo = sheetId && sheetOf(store.project, sheetId) ? sheetId : (store.project.sheets?.[0]?.id ?? addSheetAction(store));
  const scale = naturalScaleOf(store.project, view);
  return addViewsAction(store, alvo, [{ view, scale }])[0] ?? '';
}

/**
 * Insere a tabela do dimensionamento hidráulico na prancha (frente c-dimens), em escala 1:1 de papel (a tabela não tem escala
 * de desenho). Sem `sheetId` válido usa a primeira prancha e, se não houver nenhuma, cria uma. A tabela se atualiza sozinha quando
 * o projeto muda, porque o desenho é calculado na hora de montar a prancha.
 */
export function inserirTabelaDimensionamentoHidraulico(store: ProjectStore, sheetId?: Id | null): Id {
  const alvo = sheetId && sheetOf(store.project, sheetId) ? sheetId : (store.project.sheets?.[0]?.id ?? addSheetAction(store));
  return addViewsAction(store, alvo, [{ view: { kind: 'tabelaDimensionamentoHidraulico' }, scale: 1 }])[0] ?? '';
}
