/* eslint-disable max-lines -- inserção em lote, legenda refluída em colunas e divisão em duas vistas no mesmo módulo. */
import {
  areaPlanOf,
  acharPlantaIncendio,
  DETALHES_PREVENTIVO,
  SHEET_BINDING_MARGINS,
  disciplineOfElement,
  isComponent,
  itensLegendaPreventivo,
  legendaDaVista,
  planGraphicsOf,
  nomeDaDisciplinaNaPlanta,
  projectSheets,
  sectionGraphicsOf,
  sectionLineOf,
  sheetInnerBox,
  sheetIssue,
  sheetOf,
  newSheetId,
  newViewportId,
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
import { areaTableLevelsSizeMm, armaduraDetailContentMm, caixaDaSecaoHorizontalPilar, caixaDasChamadasDaPlanta, computeSectionCached, detalhePreventivoContentMm, escalaDoDetalhePreventivo, familyDetailContentMm, legendaPreventivoSizeMm, mepSheetSizeMm, obraFrameBox, planoEmergenciaContentMm, scheduleTableSizeMm, sectionBox, sheetListSizeMm, tamanhoDoEsquemaDoQuadro, viewportModelPoint, viewportModelPointOfView, STAMP_H, STAMP_W, tamanhoDoUnifilarMm, extensaoDaObra, levelBox, mepSheetTemLinhas, t as tRender } from '@hestia/render';
import { dimensionamentoHidraulicoDoProjeto, quantitativosHidraulicosDoProjeto } from '@hestia/engine';
import { t, useI18n } from './i18n.ts';
import { addSheetAction, defaultViewSize, newSheet, SCALE_OPTIONS } from './sheetActions.ts';
import { tamanhoComMarcadores } from './sheetMarcadores.ts';
import { viewTitleReserveMm } from './sheetTitle.ts';

export const titleReserveMm = viewTitleReserveMm;
import { caixaDaPlantaEletrica, ehPlantaEletrica, ESCALA_PLANTA_ELETRICA } from './plantaEletricaFolha.ts';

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
    // A caixa da planta do preventivo inclui os círculos das chamadas (não podem sair cortados na borda da vista).
    const chamadas = view.kind === 'plan' ? caixaDasChamadasDaPlanta(p, view.levelId, view.planId, scale, p.lang ?? 'pt') : null;
    if (chamadas) {
      const centro = viewportModelPointOfView(p, view, scale);
      const minX = Math.min(box.minX, chamadas.minX);
      const maxX = Math.max(box.maxX, chamadas.maxX);
      const minY = Math.min(box.minY, chamadas.minY);
      const maxY = Math.max(box.maxY, chamadas.maxY);
      const meiaLargura = Math.max(centro.x - minX, maxX - centro.x);
      const meiaAltura = Math.max(centro.y - minY, maxY - centro.y);
      return {
        w: Math.max(0, 2 * meiaLargura) * mmPerM + CONTENT_PADDING_MM,
        h: Math.max(0, 2 * meiaAltura) * mmPerM + CONTENT_PADDING_MM,
      };
    }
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
  if (view.kind === 'unifilar') return tamanhoDoUnifilarMm(p, view, scale);
  return view.kind === 'areaTable' ? { ...AREA_TABLE_SIZE } : { ...MODEL_3D_SIZE };
}

/** Vistas cujo tamanho da caixa sai do conteúdo (legenda/tabela/unifilar): a tela avisa quando a caixa gravada ficou menor. */
const VISTAS_CAIXA_DE_CONTEUDO = new Set<SheetViewSource['kind']>([
  'mepLegend', 'loadSchedule', 'mepTable', 'preventivoTable', 'preventivoNotes', 'unifilar',
  'tabelaDimensionamentoHidraulico', 'scheduleTable', 'sheetList',
]);

export interface AvisoCaixaVista {
  viewportId: Id;
  necessaria: Size;
  atual: Size;
}

/** Vistas da prancha cujo conteúdo pede caixa maior que a caixa gravada (aviso da tela; não altera o projeto). */
export function avisosDeCaixaDasVistas(p: Project, sheet: Pick<Sheet, 'viewports'>): AvisoCaixaVista[] {
  const out: AvisoCaixaVista[] = [];
  for (const vp of sheet.viewports) {
    if (!VISTAS_CAIXA_DE_CONTEUDO.has(vp.view.kind)) continue;
    const necessaria = contentSizeMm(p, vp.view, vp.scale);
    if (necessaria.w > vp.size.w + 0.05 || necessaria.h > vp.size.h + 0.05) {
      out.push({ viewportId: vp.id, necessaria, atual: { w: vp.size.w, h: vp.size.h } });
    }
  }
  return out;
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

/** Altura de papel reservada abaixo da vista para o título e a escala; texto/imagem livre não têm título. */
const TITULO_RESERVA_MM = 12;
const GAP_ALTO_MM = 5;
const PASSO_ALTO_MM = 5;
const KINDS_SEM_TITULO = new Set<SheetViewSource['kind']>(['freeText', 'freeImage']);

function vistaEhDeInstalacoesOuPreventivo(p: Project, view: SheetViewSource): boolean {
  if (view.kind === 'plan') {
    if (view.planId === undefined) return false;
    const d = p.planViews?.find((x) => x.id === view.planId)?.discipline ?? '';
    return d !== '' && d !== 'arquitetura' && d !== 'estrutura';
  }
  return view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable'
    || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes' || view.kind === 'tabelaDimensionamentoHidraulico'
    || view.kind === 'unifilar' || view.kind === 'esquemaQuadro' || view.kind === 'planoEmergencia' || view.kind === 'detalhePreventivo';
}

function folhaEhDeInstalacoesOuPreventivo(p: Project, sheet: Sheet): boolean {
  if (sheet.discipline !== undefined && /hidr|sanit|plumb|eletr|electr|prevent|inc[êe]nd|fire|mep|instal|hvac|clima|g[áa]s/i.test(sheet.discipline)) return true;
  return sheet.viewports.some((v) => vistaEhDeInstalacoesOuPreventivo(p, v.view));
}

/**
 * Primeiro lugar livre contando de cima para baixo e da esquerda para a direita, com margem, reservando a altura do
 * título abaixo de cada vista e sem cobrir o selo nem outra vista. Usado nas folhas automáticas de instalações e preventivo.
 */
export function freeSpotTopLeftFor(sheet: Sheet, planned: readonly SheetViewport[], size: Size, stamp?: Rect): { x: number; y: number } | null {
  const inner = sheetInnerBox(sheet);
  const stampRect: Rect = stamp ?? { x: inner.x1 - STAMP_W, y: inner.y0, w: STAMP_W, h: STAMP_H };
  const obstaculos = [...sheet.viewports, ...planned].map((v): Rect => {
    const reserva = KINDS_SEM_TITULO.has(v.view.kind) ? 0 : TITULO_RESERVA_MM;
    return { x: v.at.x, y: v.at.y - reserva, w: v.size.w, h: v.size.h + reserva };
  });
  if (size.w > inner.x1 - inner.x0 + 1e-6) return null;
  const reservaNova = TITULO_RESERVA_MM;
  if (size.h + reservaNova > inner.y1 - inner.y0 + 1e-6) return null;
  const bate = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w + GAP_ALTO_MM && b.x < a.x + a.w + GAP_ALTO_MM
    && a.y < b.y + b.h + GAP_ALTO_MM && b.y < a.y + a.h + GAP_ALTO_MM;
  for (let yTop = inner.y1 - size.h; yTop >= inner.y0 + reservaNova - 1e-6; yTop -= PASSO_ALTO_MM) {
    for (let x = inner.x0; x + size.w <= inner.x1 + 1e-6; x += PASSO_ALTO_MM) {
      const occ: Rect = { x, y: yTop - reservaNova, w: size.w, h: size.h + reservaNova };
      if (bate(occ, stampRect)) continue;
      if (obstaculos.some((o) => bate(occ, o))) continue;
      return { x, y: yTop };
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
  noAlto = false,
): boolean {
  if (!(size.w <= innerSize.w + 1e-6 && size.h + titleReserveMm(sheet) <= innerSize.h + 1e-6)) return false;
  // Uma vista de desenho sozinha numa prancha vazia entra centrada na área útil, não encostada no canto.
  // Legenda e tabelas de papel empacotam do canto: assim duas tabelas grandes cabem na mesma folha.
  const centra = reqsCount === 1 && sheet.viewports.length === 0 && !empacotaNoCanto(view) && !noAlto;
  let spot = centra
    ? centredSpotFor(sheet, size)
    : noAlto
      ? freeSpotTopLeftFor(sheet, state.planned, size, stamp)
      : freeSpotFor(sheet, state.planned, size, stamp);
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

function planejaNoAlto(p: Project, sheet: Sheet, view: SheetViewSource): boolean {
  return vistaEhDeInstalacoesOuPreventivo(p, view) || folhaEhDeInstalacoesOuPreventivo(p, sheet);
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
  const noAltoDaFolha = folhaEhDeInstalacoesOuPreventivo(p, sheet) || reqs.some((r) => vistaEhDeInstalacoesOuPreventivo(p, r.view));
  for (const [i, req] of reqs.entries()) {
    const sourceIssue = viewSourceIssue(p, req.view);
    if (sourceIssue) throw new Error(sourceIssue);
    const scale = req.scale ?? autoScaleForView(p, req.view, innerSize);
    if (!(Number.isFinite(scale) && scale > 0)) throw new Error(t(lang, 'cvs_scale_positive'));
    const size = tamanhoComMarcadores(p, req.view, scale, contentSizeMm(p, req.view, scale), innerSize);
    const noAlto = noAltoDaFolha || planejaNoAlto(p, sheet, req.view);
    const tentativa: InsertPlano = { planned: [...state.planned], ...(state.movida ? { movida: state.movida } : {}) };
    if (planejarVista(p, sheet, tentativa, req.view, scale, size, innerSize, stamp, reqs.length, noAlto)) {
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
        if (!planejarVista(p, sheet, dividida, parte, scale, tamanhoParte, innerSize, stamp, reqs.length, noAlto)) {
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

/** Disciplina da folha automática pela vista inserida (quando a prancha ainda não tem uma). */
function disciplinaDaFolhaAutomatica(p: Project, reqs: readonly InsertRequest[], lang: Lang): string | undefined {
  const instalacoes = reqs.map((r) => r.view).filter((v) => vistaEhDeInstalacoesOuPreventivo(p, v));
  if (instalacoes.length === 0) return undefined;
  const planta = instalacoes.find((v): v is Extract<SheetViewSource, { kind: 'plan' }> => v.kind === 'plan' && v.planId !== undefined);
  if (planta?.planId !== undefined) {
    const d = p.planViews?.find((x) => x.id === planta.planId)?.discipline;
    if (d !== undefined) return nomeDaDisciplinaNaPlanta(p, d);
  }
  if (instalacoes.some((v) => v.kind === 'preventivoTable' || v.kind === 'preventivoNotes' || v.kind === 'planoEmergencia' || v.kind === 'detalhePreventivo')) return t(lang, 'prevp_discipline');
  if (instalacoes.some((v) => v.kind === 'tabelaDimensionamentoHidraulico' || (v.kind === 'mepTable' && v.table === 'hidraulico'))) return nomeDaDisciplinaNaPlanta(p, 'hidrossanitario');
  if (instalacoes.some((v) => v.kind === 'mepTable' && (v.table === 'incendio' || v.table === 'placas'))) return t(lang, 'prevp_discipline');
  return nomeDaDisciplinaNaPlanta(p, 'eletrico');
}

export function addViewsAction(store: ProjectStore, sheetId: Id, reqs: InsertRequest[]): Id[] {
  const lang = useI18n.getState().lang;
  const sheet = sheetOf(store.project, sheetId);
  if (!sheet) throw new Error(t(lang, 'cvs_sheet_missing_err'));
  const expandidos = reqs.flatMap((r) => expandirRequisicoesArmadura(store.project, r.view, r.scale));
  const { planned, movida } = planViewsInsertion(store.project, sheet, expandidos, lang);

  store.transaction(t(lang, 'cvs_undo_add_views'), () => {
    if (sheet.discipline === undefined) {
      const disciplina = disciplinaDaFolhaAutomatica(store.project, expandidos, lang);
      if (disciplina !== undefined) store.exec({ type: 'updateSheet', id: sheetId, patch: { discipline: disciplina } }, t(lang, 'cvs_undo_add_views'));
    }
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
    const pos = at ?? freeSpotTopLeftFor(sheet, [], s, stampBoxOf(p, sheet));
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
    const planAt = { x: inner.x0, y: inner.y1 - planSize.h };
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

export interface RegerarFolhasOpcoes {
  /** Só regenera pranchas com este prefixo de número (ex.: 'A-1' ou 'A-101'). */
  prefixo?: string;
  lang?: Lang;
}

interface DefVista {
  view: SheetViewSource;
  scale: number;
}

/** Ajusta a escala ao que cabe na folha e devolve o tamanho já com os marcadores de corte. */
function ajustarVistaParaFolha(p: Project, sheet: Sheet, view: SheetViewSource, scale: number): { scale: number; size: Size } {
  const inner = sheetInnerBox(sheet);
  const innerSize = { w: inner.x1 - inner.x0, h: inner.y1 - inner.y0 };
  const util = { w: innerSize.w, h: innerSize.h - 14 };
  let s = scale;
  let size = contentSizeMm(p, view, s);
  if (size.w > util.w + 1e-6 || size.h > util.h + 1e-6) {
    const auto = autoScaleForView(p, view, util);
    if (auto > 0) {
      const tentativa = contentSizeMm(p, view, auto);
      if (tentativa.w <= util.w + 1e-6 && tentativa.h <= util.h + 1e-6) {
        s = auto;
        size = tentativa;
      }
    }
  }
  size = tamanhoComMarcadores(p, view, s, size, innerSize);
  return { scale: s, size };
}


/** Centro (m) da caixa da planta automática: obra + pontos da disciplina do nível (sem lote/terreno). */
function caixaDaPlantaAutomatica(p: Project, view: Extract<SheetViewSource, { kind: 'plan' }>, scale: number, lang: Lang): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (ehPlantaEletrica(p, view)) return caixaDaPlantaEletrica(p, view.levelId);
  const plano = p.planViews?.find((x) => x.id === view.planId);
  const disciplina = plano?.discipline;
  // A edificação (paredes, lajes, esquadrias...) mais os pontos da disciplina desta planta; lote, terreno e as
  // demais disciplinas ficam fora do enquadramento.
  const elementos = Object.fromEntries(Object.entries(p.elements).filter(([, e]) => {
    if (!isComponent(e)) return true;
    if (disciplina === undefined || disciplina === 'arquitetura') return true;
    const d = disciplineOfElement(e, p);
    return d === disciplina || p.componentFamilies?.[e.familyId]?.disciplina === disciplina;
  }));
  const raw = extensaoDaObra({ ...p, elements: elementos }, view.levelId);
  const chamadas = caixaDasChamadasDaPlanta(p, view.levelId, view.planId, scale, lang);
  if (!raw && !chamadas) return null;
  if (!raw) return { ...chamadas! };
  if (!chamadas) return { minX: raw.minX, minY: raw.minY, maxX: raw.maxX, maxY: raw.maxY };
  return {
    minX: Math.min(raw.minX, chamadas.minX),
    minY: Math.min(raw.minY, chamadas.minY),
    maxX: Math.max(raw.maxX, chamadas.maxX),
    maxY: Math.max(raw.maxY, chamadas.maxY),
  };
}

function tamanhoDaPlantaAutomatica(p: Project, view: Extract<SheetViewSource, { kind: 'plan' }>, scale: number, lang: Lang): { w: number; h: number } {
  const box = caixaDaPlantaAutomatica(p, view, scale, lang);
  if (!box) return contentSizeMm(p, view, scale);
  const mmPerM = 1000 / scale;
  return { w: Math.max(1, (box.maxX - box.minX) * mmPerM + 20), h: Math.max(1, (box.maxY - box.minY) * mmPerM + 20) };
}

function anchorDaPlantaAutomatica(p: Project, view: Extract<SheetViewSource, { kind: 'plan' }>, at: { x: number; y: number }, size: Size, scale: number, lang: Lang): { x: number; y: number } | undefined {
  const box = caixaDaPlantaAutomatica(p, view, scale, lang);
  const level = levelBox(p, view.levelId);
  if (!box || !level) return undefined;
  const centroDesejado = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  const centroNivel = { x: (level.minX + level.maxX) / 2, y: (level.minY + level.maxY) / 2 };
  const k = 1000 / scale;
  return {
    x: at.x + size.w / 2 - (centroDesejado.x - centroNivel.x) * k,
    y: at.y + size.h / 2 - (centroDesejado.y - centroNivel.y) * k,
  };
}

/** A vista tem conteúdo para entrar na folha automática? (tabela sem linhas e 3D sem disciplina ficam de fora) */
function vistaTemConteudo(p: Project, view: SheetViewSource, lang: Lang): boolean {
  if (view.kind === 'tabelaDimensionamentoHidraulico') return dimensionamentoHidraulicoDoProjeto(p).linhas.length > 0;
  if (view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable' || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes') {
    if (view.kind === 'mepTable' && view.table === 'hidraulico') {
      const q = quantitativosHidraulicosDoProjeto(p);
      if (q.tubos.length === 0 && q.conexoes.length === 0 && q.totalBarras === 0) return false;
    }
    if (view.kind === 'mepTable' && view.table === 'eletrico') {
      const temEletrico = Object.values(p.elements).some((e) => isComponent(e) && (disciplineOfElement(e, p) === 'eletrico' || p.componentFamilies?.[e.familyId]?.disciplina === 'eletrico'));
      if (!temEletrico && Object.keys(p.circuitosEletricos ?? {}).length === 0) return false;
    }
    return mepSheetTemLinhas(p, view, lang);
  }
  if (view.kind === '3d') {
    return Object.values(p.elements).some((e) => isComponent(e) && (() => {
      const d = disciplineOfElement(e, p);
      return d !== 'arquitetura' && d !== 'estrutura';
    })());
  }
  return true;
}


/** Preenche uma folha nova com as vistas dadas, do alto à esquerda, reservando título e sem cruzar vista/selo. */
function preencherFolha(p: Project, sheet: Sheet, defs: readonly DefVista[], lang: Lang, opcoes: { automatico?: boolean; centrar?: boolean } = {}): Sheet {
  const inner = sheetInnerBox(sheet);
  const innerSize = { w: inner.x1 - inner.x0, h: inner.y1 - inner.y0 };
  const stamp = stampBoxOf(p, sheet);
  const planned: SheetViewport[] = [];
  const tabelas = new Set<SheetViewSource['kind']>(['mepTable', 'loadSchedule', 'preventivoTable', 'preventivoNotes', 'scheduleTable', 'sheetList']);
  for (const def of defs) {
    let size: Size;
    let scale: number;
    if (opcoes.automatico && def.view.kind === 'plan') {
      const planView = def.view;
      const util = { w: innerSize.w, h: innerSize.h - 14 };
      scale = def.scale;
      size = tamanhoDaPlantaAutomatica(p, planView, scale, lang);
      if (size.w > util.w + 1e-6 || size.h > util.h + 1e-6) {
        const escalas = [...SCALE_OPTIONS].sort((a, b) => a - b);
        const achada = escalas.find((k) => {
          const c = tamanhoDaPlantaAutomatica(p, planView, k, lang);
          return c.w <= util.w + 1e-6 && c.h <= util.h + 1e-6;
        });
        if (achada !== undefined) {
          scale = achada;
          size = tamanhoDaPlantaAutomatica(p, planView, scale, lang);
        }
      }
    } else {
      const ajustada = ajustarVistaParaFolha(p, sheet, def.view, def.scale);
      size = ajustada.size;
      scale = ajustada.scale;
    }
    if (tabelas.has(def.view.kind) && size.w <= innerSize.w + 1e-6 && size.h > innerSize.h - 14 && innerSize.h - 14 >= 40) {
      // Tabela maior que a altura útil da folha: a vista fica com a altura possível e o desenho divide em colunas.
      size = { w: size.w, h: innerSize.h - 14 };
    }
    let spot = freeSpotTopLeftFor(sheet, planned, size, stamp);
    if (!spot && tabelas.has(def.view.kind)) {
      let h = size.h;
      for (let k = 0; k < 12 && !spot; k++) {
        h *= 0.9;
        if (h < 50) break;
        const tentativa = { w: size.w, h };
        spot = freeSpotTopLeftFor(sheet, planned, tentativa, stamp);
        if (spot) size = tentativa;
      }
    }
    if (!spot) {
      throw new Error(t(lang, def.view.kind === 'mepLegend' ? 'cvs_legend_does_not_fit' : 'cvs_view_does_not_fit', {
        n: planned.length + 1,
        w: mmTexto(size.w),
        h: mmTexto(size.h),
        aw: mmTexto(innerSize.w),
        ah: mmTexto(innerSize.h),
      }));
    }
    const autoPlan = opcoes.automatico && def.view.kind === 'plan';
    // Legenda e tabelas já desenham a própria moldura: a da vista sobraria.
    const semMoldura = opcoes.automatico && (def.view.kind === 'mepLegend' || def.view.kind === 'mepTable');
    const vp: SheetViewport = {
      id: newViewportId(), view: def.view, at: spot, size, scale,
      anchorModel: viewportModelPointOfView(p, def.view, scale),
      ...(autoPlan ? { showSectionMarks: false, frame: false } : semMoldura ? { frame: false } : {}),
    };
    if (autoPlan && def.view.kind === 'plan') {
      const anchor = anchorDaPlantaAutomatica(p, def.view, spot, size, scale, lang);
      if (anchor) vp.anchor = anchor;
    }
    planned.push(vp);
  }
  if (opcoes.centrar && planned.length > 0) {
    // Centraliza o conjunto na área útil (sem cruzar o carimbo): desloca o bloco inteiro.
    const minX = Math.min(...planned.map((v) => v.at.x));
    const maxX = Math.max(...planned.map((v) => v.at.x + v.size.w));
    const minY = Math.min(...planned.map((v) => v.at.y));
    const maxY = Math.max(...planned.map((v) => v.at.y + v.size.h));
    let dx = (inner.x0 + inner.x1) / 2 - (minX + maxX) / 2;
    let dy = (inner.y0 + inner.y1) / 2 - (minY + maxY) / 2;
    dx = Math.max(inner.x0 - minX, Math.min(inner.x1 - maxX, dx));
    dy = Math.max(inner.y0 - minY, Math.min(inner.y1 - maxY, dy));
    const bateSelo = (ox: number, oy: number): boolean => planned.some((v) => {
      const x0 = v.at.x + ox, x1 = x0 + v.size.w, y0 = v.at.y + oy, y1 = y0 + v.size.h + 14;
      return x0 < stamp.x + stamp.w - 1e-6 && stamp.x < x1 - 1e-6 && y0 < stamp.y + stamp.h - 1e-6 && stamp.y < y1 - 1e-6;
    });
    if (bateSelo(dx, dy)) {
      const acima = stamp.y + stamp.h + 10 - maxY;
      if (!bateSelo(dx, acima)) dy = acima;
    }
    for (const v of planned) {
      v.at = { x: v.at.x + dx, y: v.at.y + dy };
      if (v.anchor) v.anchor = { x: v.anchor.x + dx, y: v.anchor.y + dy };
    }
  }
  sheet.viewports = planned;
  const issue = sheetIssue(sheet) ?? planned.map((v) => viewportIssue(sheet, v) ?? viewSourceIssue(p, v.view)).find((x) => x !== null) ?? null;
  if (issue) throw new Error(issue);
  return sheet;
}


interface ItemPacote { view: SheetViewSource; scale: number; size: Size }

const GAP_PACOTE_MM = 10;
const RESERVA_TITULO_PACOTE_MM = 14;

/** Empacota itens em linhas no formato dado, centralizando o conjunto e evitando o carimbo. `null` se não cabe. */
function empacotarItensNoFormato(itens: readonly ItemPacote[], size: Sheet['size']): Array<{ item: ItemPacote; at: { x: number; y: number } }> | null {
  if (itens.length === 0) return [];
  const temp: Pick<Sheet, 'size' | 'orientation' | 'margin' | 'margins'> = { size, orientation: 'landscape', margin: 10, margins: SHEET_BINDING_MARGINS };
  const inner = sheetInnerBox(temp);
  const innerW = inner.x1 - inner.x0;
  const innerH = inner.y1 - inner.y0;
  const stamp = { x: inner.x1 - STAMP_W, y: inner.y0, w: STAMP_W, h: STAMP_H };
  const ordenados = [...itens].sort((a, b) => b.size.h - a.size.h || b.size.w - a.size.w || String(a.view.kind).localeCompare(String(b.view.kind)));
  const rows: Array<{ items: ItemPacote[]; w: number; h: number }> = [];
  let row: ItemPacote[] = [];
  let rowW = 0;
  let rowH = 0;
  for (const item of ordenados) {
    const slotW = item.size.w;
    const slotH = item.size.h + RESERVA_TITULO_PACOTE_MM;
    const precisa = row.length === 0 ? slotW : rowW + GAP_PACOTE_MM + slotW;
    if (precisa <= innerW + 1e-6) {
      row.push(item);
      rowW = precisa;
      rowH = Math.max(rowH, slotH);
    } else {
      if (row.length === 0) return null;
      rows.push({ items: row, w: rowW, h: rowH });
      row = [item];
      rowW = slotW;
      rowH = slotH;
    }
  }
  if (row.length > 0) rows.push({ items: row, w: rowW, h: rowH });
  const maxW = Math.max(...rows.map((r) => r.w));
  const totalH = rows.reduce((s, r) => s + r.h, 0) + GAP_PACOTE_MM * (rows.length - 1);
  if (maxW > innerW + 1e-6 || totalH > innerH + 1e-6) return null;

  const montar = (deslocY: number): Array<{ item: ItemPacote; at: { x: number; y: number } }> => {
    const xBloco = inner.x0 + (innerW - maxW) / 2;
    let topo = inner.y0 + (innerH + totalH) / 2 + deslocY;
    const out: Array<{ item: ItemPacote; at: { x: number; y: number } }> = [];
    for (const r of rows) {
      let x = xBloco + (maxW - r.w) / 2;
      for (const item of r.items) {
        out.push({ item, at: { x, y: topo - item.size.h } });
        x += item.size.w + GAP_PACOTE_MM;
      }
      topo -= r.h + GAP_PACOTE_MM;
    }
    return out;
  };
  const cabe = (placements: Array<{ item: ItemPacote; at: { x: number; y: number } }>): boolean => placements.every(({ item, at }) => {
    if (at.x < inner.x0 - 1e-6 || at.y < inner.y0 - 1e-6 || at.x + item.size.w > inner.x1 + 1e-6 || at.y + item.size.h > inner.y1 + 1e-6) return false;
    const x0 = at.x, x1 = at.x + item.size.w, y0 = at.y - RESERVA_TITULO_PACOTE_MM, y1 = at.y + item.size.h;
    return !(x0 < stamp.x + stamp.w - 1e-6 && stamp.x < x1 - 1e-6 && y0 < stamp.y + stamp.h - 1e-6 && stamp.y < y1 - 1e-6);
  });
  const centrarCaixas = (placements: Array<{ item: ItemPacote; at: { x: number; y: number } }>): Array<{ item: ItemPacote; at: { x: number; y: number } }> => {
    if (placements.length === 0) return placements;
    const minX = Math.min(...placements.map((q) => q.at.x));
    const maxX = Math.max(...placements.map((q) => q.at.x + q.item.size.w));
    const minY = Math.min(...placements.map((q) => q.at.y - RESERVA_TITULO_PACOTE_MM));
    const maxY = Math.max(...placements.map((q) => q.at.y + q.item.size.h));
    let dx = (inner.x0 + inner.x1) / 2 - (minX + maxX) / 2;
    let dy = (inner.y0 + inner.y1) / 2 - (minY + maxY) / 2;
    dx = Math.max(inner.x0 - minX, Math.min(inner.x1 - maxX, dx));
    dy = Math.max(inner.y0 - minY, Math.min(inner.y1 - maxY, dy));
    return placements.map((q) => ({ item: q.item, at: { x: q.at.x + dx, y: q.at.y + dy } }));
  };
  const base = centrarCaixas(montar(0));
  if (cabe(base)) return base;
  const slack = innerH - totalH;
  for (let d = 1; d <= Math.ceil(slack); d += 1) {
    const subiu = centrarCaixas(montar(Math.min(slack, d)));
    if (cabe(subiu)) return subiu;
  }
  return null;
}

/** Agrupa as vistas de detalhe em folhas: enche cada folha até o formato máximo (A1) e escolhe o menor formato que cabe. */
function agruparVistasEmFolhas(itens: readonly ItemPacote[]): Array<{ size: Sheet['size']; itens: ItemPacote[] }> {
  const formatos: readonly Sheet['size'][] = ['A4', 'A3', 'A2', 'A1'];
  const restantes = [...itens].sort((a, b) => b.size.w * b.size.h - a.size.w * a.size.h);
  const grupos: ItemPacote[][] = [];
  while (restantes.length > 0) {
    if (empacotarItensNoFormato(restantes, 'A1')) {
      grupos.push(restantes.splice(0, restantes.length));
      break;
    }
    let k = restantes.length - 1;
    while (k > 1 && !empacotarItensNoFormato(restantes.slice(0, k), 'A1')) k -= 1;
    if (k <= 0) k = 1;
    grupos.push(restantes.splice(0, k));
  }
  return grupos.map((itens) => {
    const size = formatos.find((sz) => empacotarItensNoFormato(itens, sz)) ?? 'A0';
    return { size, itens };
  });
}

/** Folhas automáticas de instalações e preventivo derivadas do modelo, sem depender de pranchas gravadas. */
const FORMATOS_AUTO: readonly Sheet['size'][] = ['A3', 'A2', 'A1'];
const ESCALAS_NORMAIS: readonly number[] = [20, 25, 50, 75, 100];
const GAP_AUTO_MM = 10;
const RESERVA_AUTO_MM = 14;
const OCUPACAO_MIN_AUTO = 0.55;

interface ItemAuto {
  view: SheetViewSource;
  scale: number;
  size: Size;
}

interface ColocacaoAuto {
  item: ItemAuto;
  at: { x: number; y: number };
}

interface RetAuto { x0: number; y0: number; x1: number; y1: number }

function ocupaSlot(a: RetAuto, b: RetAuto): boolean {
  return a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;
}

/**
 * Empacota as vistas na folha por cantos livres: reserva 14 mm de título sob cada vista, mantém 10 mm entre
 * vistas, evita o carimbo e centraliza o conjunto na área útil (margens iguais). Devolve null se não couber.
 */
function empacotarVistasAuto(p: Project, sheet: Sheet, itens: readonly ItemAuto[]): ColocacaoAuto[] | null {
  if (itens.length === 0) return [];
  const inner = sheetInnerBox(sheet);
  const stamp = stampBoxOf(p, sheet);
  const selo: RetAuto = { x0: stamp.x, y0: stamp.y, x1: stamp.x + stamp.w, y1: stamp.y + stamp.h };
  const ordenados = itens.map((item, idx) => ({ item, idx })).sort((a, b) => b.item.size.h - a.item.size.h || b.item.size.w - a.item.size.w || a.idx - b.idx);
  const colocados: Array<{ item: ItemAuto; idx: number; slot: RetAuto }> = [];
  for (const { item, idx } of ordenados) {
    const w = item.size.w;
    const h = item.size.h + RESERVA_AUTO_MM;
    const xsSet = new Set<number>([inner.x0, selo.x0, selo.x1, inner.x1 - w]);
    const ysSet = new Set<number>([inner.y0, selo.y0, selo.y1, inner.y1 - h]);
    for (const c of colocados) {
      xsSet.add(c.slot.x0); xsSet.add(c.slot.x1 + GAP_AUTO_MM); xsSet.add(c.slot.x0 - w - GAP_AUTO_MM);
      ysSet.add(c.slot.y0); ysSet.add(c.slot.y1 + GAP_AUTO_MM); ysSet.add(c.slot.y0 - h - GAP_AUTO_MM);
    }
    const xs = [...xsSet].sort((a, b) => a - b);
    const ys = [...ysSet].sort((a, b) => a - b);
    let melhor: { x: number; y: number } | null = null;
    let melhorScore = Infinity;
    for (const y of ys) {
      if (y < inner.y0 - 1e-6 || y + h > inner.y1 + 1e-6) continue;
      for (const x of xs) {
        if (x < inner.x0 - 1e-6 || x + w > inner.x1 + 1e-6) continue;
        const cand: RetAuto = { x0: x, y0: y, x1: x + w, y1: y + h };
        if (ocupaSlot(cand, selo)) continue;
        if (colocados.some((c) => ocupaSlot(cand, { x0: c.slot.x0 - GAP_AUTO_MM, y0: c.slot.y0 - GAP_AUTO_MM, x1: c.slot.x1 + GAP_AUTO_MM, y1: c.slot.y1 + GAP_AUTO_MM }))) continue;
        const score = (inner.y1 - (y + h)) * 1000 + (x - inner.x0);
        if (score < melhorScore) { melhorScore = score; melhor = { x, y }; }
      }
    }
    if (!melhor) return null;
    colocados.push({ item, idx, slot: { x0: melhor.x, y0: melhor.y, x1: melhor.x + w, y1: melhor.y + h } });
  }
  const minX = Math.min(...colocados.map((c) => c.slot.x0));
  const maxX = Math.max(...colocados.map((c) => c.slot.x1));
  const minY = Math.min(...colocados.map((c) => c.slot.y0));
  const maxY = Math.max(...colocados.map((c) => c.slot.y1));
  const centroX = (inner.x0 + inner.x1) / 2;
  const centroY = (inner.y0 + inner.y1) / 2;
  let dx = centroX - (minX + maxX) / 2;
  let dy = centroY - (minY + maxY) / 2;
  dx = Math.max(inner.x0 - minX, Math.min(inner.x1 - maxX, dx));
  dy = Math.max(inner.y0 - minY, Math.min(inner.y1 - maxY, dy));
  const bateSelo = (tx: number, ty: number): boolean => colocados.some((c) => ocupaSlot({ x0: c.slot.x0 + tx, y0: c.slot.y0 + ty, x1: c.slot.x1 + tx, y1: c.slot.y1 + ty }, selo));
  if (bateSelo(dx, dy)) return null;
  const saida = colocados.map((c): ColocacaoAuto => ({ item: c.item, at: { x: c.slot.x0 + dx, y: c.slot.y0 + dy + RESERVA_AUTO_MM } }));
  saida.sort((a, b) => itens.indexOf(a.item) - itens.indexOf(b.item));
  return saida;
}

function areaUtilDaFolha(p: Project, sheet: Sheet): number {
  const inner = sheetInnerBox(sheet);
  const s = stampBoxOf(p, sheet);
  return (inner.x1 - inner.x0) * (inner.y1 - inner.y0) - s.w * s.h;
}

function ocupacaoAuto(p: Project, sheet: Sheet, itens: readonly ItemAuto[]): number {
  return itens.reduce((soma, it) => soma + it.size.w * it.size.h, 0) / Math.max(1e-9, areaUtilDaFolha(p, sheet));
}

const TABELAS_AUTO: ReadonlySet<SheetViewSource['kind']> = new Set(['mepTable', 'loadSchedule', 'preventivoTable', 'preventivoNotes']);

function folhasAutomaticasDoModelo(p: Project, lang: Lang, prefixo?: string): Sheet[] {
  const pvs = p.planViews ?? [];
  const pvElet = pvs.filter((v) => v.discipline === 'eletrico');
  const pvHidro = pvs.filter((v) => v.discipline === 'hidrossanitario');
  const pvPrev = pvs.filter((v) => v.discipline === 'preventivo');
  const circuitos = Object.keys(p.circuitosEletricos ?? {}).length;
  const quadros = Object.keys(p.quadrosEletricos ?? {});
  const quantHidro = quantitativosHidraulicosDoProjeto(p);
  const temRedeHidro = quantHidro.tubos.length > 0 || quantHidro.conexoes.length > 0;
  const temEletrico = pvElet.length > 0 || circuitos > 0 || quadros.length > 0;
  const temHidro = pvHidro.length > 0 || temRedeHidro;
  const temPreventivo = pvPrev.length > 0 || Object.values(p.elements).some((e) => isComponent(e) && (e.familyId.startsWith('fam_inc_') || disciplineOfElement(e, p) === 'preventivo'));
  const criadas: Sheet[] = [];
  const today = new Date();
  const nomeNivel = (levelId: Id): string => p.levels.find((l) => l.id === levelId)?.name ?? levelId;
  const nomeElet = nomeDaDisciplinaNaPlanta(p, 'eletrico');
  const nomeHidro = nomeDaDisciplinaNaPlanta(p, 'hidrossanitario');
  const nomePrev = t(lang, 'prevp_discipline');

  const novaFolha = (name: string, size: Sheet['size'], discipline?: string, orientation: 'landscape' | 'portrait' = 'landscape'): Sheet => {
    const base = newSheet({ ...p, sheets: [...projectSheets(p), ...criadas] }, today);
    return { ...base, name, size, orientation, ...(discipline !== undefined ? { discipline } : {}) };
  };
  const tamanhoDeVista = (view: SheetViewSource, maxH?: number, escala?: number): Size => {
    const m = mepSheetSizeMm(p, view, lang);
    const s = escala ?? naturalScaleOf(p, view);
    let size: Size;
    if (m) size = m;
    else if (view.kind === 'scheduleTable') size = scheduleTableSizeMm(p, view, lang);
    else if (view.kind === 'sheetList') size = sheetListSizeMm(p, lang);
    else if (view.kind === 'areaTable') size = view.scope === 'levels' ? areaTableLevelsSizeMm(p, view) : { ...AREA_TABLE_SIZE };
    else if (view.kind === 'esquemaQuadro') {
      const c = p.elements[view.quadroId];
      size = c?.kind === 'component' ? tamanhoDoEsquemaDoQuadro(esquemaDeMontagemDoQuadro(p, c), s) : { w: 210, h: 316 };
    } else if (view.kind === 'unifilar') size = tamanhoDoUnifilarMm(p, view, s);
    else if (view.kind === 'tabelaDimensionamentoHidraulico') size = { ...TABELA_HIDRAULICA_SIZE };
    else if (view.kind === 'planoEmergencia') size = contentSizeMm(p, view, s);
    else if (view.kind === 'detalhePreventivo' || view.kind === 'familyDetail' || view.kind === 'armaduraDetail') size = contentSizeMm(p, view, s);
    else size = { ...MODEL_3D_SIZE };
    if (maxH !== undefined && maxH > 30 && size.h > maxH) size = { w: size.w, h: maxH };
    return size;
  };
  const itemPlano = (view: SheetViewSource, scale: number): ItemAuto => {
    const size = view.kind === 'plan' ? tamanhoDaPlantaAutomatica(p, view, scale, lang) : contentSizeMm(p, view, scale);
    return { view, scale, size };
  };
  const itemFixo = (view: SheetViewSource, scale: number, maxH?: number): ItemAuto => ({ view, scale, size: tamanhoDeVista(view, maxH, scale) });
  const preencher = (sheet: Sheet, colocacoes: readonly ColocacaoAuto[], autoPlan: boolean): Sheet => {
    sheet.viewports = colocacoes.map(({ item, at }) => {
      const auto = autoPlan && item.view.kind === 'plan';
      // Legenda e tabelas já desenham a própria moldura: a da vista sobraria.
      const semMoldura = item.view.kind === 'mepLegend' || item.view.kind === 'mepTable';
      const vp: SheetViewport = { id: newViewportId(), view: item.view, at, size: item.size, scale: item.scale, ...(auto ? { showSectionMarks: false, frame: false } : semMoldura ? { frame: false } : {}) };
      if (auto && item.view.kind === 'plan') {
        const anchor = anchorDaPlantaAutomatica(p, item.view, at, item.size, item.scale, lang);
        if (anchor) vp.anchor = anchor;
      }
      return vp;
    });
    const issue = sheetIssue(sheet) ?? sheet.viewports.map((v) => viewportIssue(sheet, v) ?? viewSourceIssue(p, v.view)).find((x) => x !== null) ?? null;
    if (issue) throw new Error(issue);
    criadas.push(sheet);
    return sheet;
  };

  const montarFolha = (
    nome: string,
    discipline: string | undefined,
    planos: readonly { view: SheetViewSource }[],
    fixos: readonly { view: SheetViewSource; scale: number }[],
    opts: { exigirOcupacao: boolean; escalaFixa?: number; formatos?: readonly Sheet['size'][] },
  ): { sheet: Sheet; escala: number } => {
    const formatos = opts.formatos ?? FORMATOS_AUTO;
    const orientacoes: readonly ('landscape' | 'portrait')[] = ['landscape', 'portrait'];
    let fallback: { sheet: Sheet; colocacoes: ColocacaoAuto[]; escala: number; orientation: 'landscape' | 'portrait' } | null = null;
    for (const formato of formatos) {
      for (const orientation of orientacoes) {
        const temp = novaFolha(nome, formato, discipline, orientation);
        const inner = sheetInnerBox(temp);
        const maxH = inner.y1 - inner.y0 - RESERVA_AUTO_MM;
        const escalas = opts.escalaFixa !== undefined ? [opts.escalaFixa] : [...ESCALAS_NORMAIS];
        for (const escala of escalas) {
          const itens: ItemAuto[] = [
            ...planos.map((d) => itemPlano(d.view, escala)),
            ...fixos.map((d) => itemFixo(d.view, d.scale, TABELAS_AUTO.has(d.view.kind) ? maxH : undefined)),
          ];
          if (itens.length === 0) continue;
          const colocacoes = empacotarVistasAuto(p, temp, itens);
          if (!colocacoes) continue;
          const occ = ocupacaoAuto(p, temp, itens);
          if (!fallback) fallback = { sheet: temp, colocacoes, escala, orientation };
          if (!opts.exigirOcupacao || occ >= OCUPACAO_MIN_AUTO - 1e-9) {
            const sheet = novaFolha(nome, formato, discipline, orientation);
            preencher(sheet, colocacoes, true);
            return { sheet, escala };
          }
        }
      }
    }
    if (fallback) {
      const sheet = novaFolha(nome, fallback.sheet.size, discipline, fallback.orientation);
      preencher(sheet, fallback.colocacoes, true);
      return { sheet, escala: fallback.escala };
    }
    throw new Error(t(lang, 'cvs_view_does_not_fit', { n: 1, w: '—', h: '—', aw: '—', ah: '—' }));
  };
  const montarFolhaFixa = (
    nome: string,
    discipline: string | undefined,
    fixos: readonly { view: SheetViewSource; scale: number }[],
    opts: { exigirOcupacao: boolean; formatos?: readonly Sheet['size'][] },
  ): Sheet => montarFolha(nome, discipline, [], fixos, opts).sheet;

  // ---------------------------------------------------------------- elétrica
  if (temEletrico) {
    const legendaElet = vistaTemConteudo(p, { kind: 'mepLegend', part: 'electrical' }, lang)
      ? [{ view: { kind: 'mepLegend' as const, part: 'electrical' as const }, scale: 100 }] : [];
    const quantElet = vistaTemConteudo(p, { kind: 'mepTable', table: 'eletrico' }, lang)
      ? [{ view: { kind: 'mepTable' as const, table: 'eletrico' as const }, scale: 100 }] : [];
    if (pvElet.length > 0) {
      const fiacaoSemLugar: Array<{ view: SheetViewSource; scale: number; levelId: Id }> = [];
      for (const [i, pv] of pvElet.entries()) {
        const nome = `${nomeElet} — ${nomeNivel(pv.levelId)}`;
        const planos = [{ view: { kind: 'plan' as const, levelId: pv.levelId, planId: pv.id } }];
        const fixos = i === 0 ? quantElet : i === 1 ? legendaElet : [];
        // A tabela de fiação vai na folha da planta; sem lugar nela, ganha folha própria.
        const fiacao = { view: { kind: 'mepTable' as const, table: 'fiacao' as const, levelId: pv.levelId, planId: pv.id }, scale: 100 };
        const temFiacao = !!mepSheetSizeMm({ ...p, sheets: [...criadas] }, fiacao.view, lang);
        // Planta elétrica em 1:50; obra que não cabe assim em formato nenhum usa a maior escala que couber.
        const tentativas = [temFiacao ? [...fixos, fiacao] : fixos, fixos].flatMap((f) => [
          { fixos: f, escalaFixa: ESCALA_PLANTA_ELETRICA as number | undefined },
          { fixos: f, escalaFixa: undefined },
        ]);
        let usados: readonly { view: SheetViewSource }[] | null = null;
        for (const [k, t2] of tentativas.entries()) {
          try {
            montarFolha(nome, nomeElet, planos, t2.fixos, { exigirOcupacao: true, ...(t2.escalaFixa !== undefined ? { escalaFixa: t2.escalaFixa } : {}) });
            usados = t2.fixos;
            break;
          } catch (erro) {
            if (k === tentativas.length - 1) throw erro;
          }
        }
        if (temFiacao && !usados?.some((f) => f.view === fiacao.view)) fiacaoSemLugar.push({ ...fiacao, levelId: pv.levelId });
      }
      for (const { view, scale, levelId } of fiacaoSemLugar) {
        montarFolhaFixa(`${nomeElet} — ${tRender(lang, 'rn_sheet_wiring_table')} — ${nomeNivel(levelId)}`, nomeElet, [{ view, scale }], { exigirOcupacao: false });
      }
    } else if (legendaElet.length > 0 || quantElet.length > 0) {
      montarFolhaFixa(`${nomeElet} — ${tRender(lang, 'rn_sheet_legend_electrical')} / ${tRender(lang, 'rn_sheet_mep_table_electrical')}`, nomeElet, [...legendaElet, ...quantElet], { exigirOcupacao: false });
    }
    if (quadros.length > 0) {
      const folhasQuadro: Array<{ nome: string; fixos: Array<{ view: SheetViewSource; scale: number }>; occ: number }> = [];
      for (const quadroId of quadros) {
        const elementoQuadro = p.elements[quadroId];
        const marcaQuadro = isComponent(elementoQuadro) && typeof elementoQuadro.mark === 'string' && elementoQuadro.mark.trim() !== '' ? elementoQuadro.mark : undefined;
        const nomeQuadro = p.quadrosEletricos?.[quadroId]?.nome ?? marcaQuadro ?? quadroId;
        const defs: Array<{ view: SheetViewSource; scale: number }> = [];
        if (vistaTemConteudo(p, { kind: 'loadSchedule', quadroId }, lang)) defs.push({ view: { kind: 'loadSchedule', quadroId }, scale: 100 });
        if (vistaTemConteudo(p, { kind: 'unifilar', quadroId }, lang)) defs.push({ view: { kind: 'unifilar', quadroId }, scale: 50 });
        if (p.elements[quadroId]?.kind === 'component') defs.push({ view: { kind: 'esquemaQuadro', quadroId }, scale: 3 });
        if (defs.length === 0) continue;
        const nome = `${nomeElet} — ${tRender(lang, 'rn_sheet_load_schedule')} / ${tRender(lang, 'rn_sheet_unifilar')} / ${tRender(lang, 'rn_sheet_panel_layout')} — ${nomeQuadro}`;
        const temp = novaFolha(nome, 'A2', nomeElet);
        const inner = sheetInnerBox(temp);
        const maxH = inner.y1 - inner.y0 - RESERVA_AUTO_MM;
        const itens = defs.map((d) => itemFixo(d.view, d.scale, TABELAS_AUTO.has(d.view.kind) ? maxH : undefined));
        folhasQuadro.push({ nome, fixos: defs, occ: ocupacaoAuto(p, temp, itens) });
      }
      folhasQuadro.sort((a, b) => b.occ - a.occ);
      for (const f of folhasQuadro) montarFolhaFixa(f.nome, nomeElet, f.fixos, { exigirOcupacao: false });
    }
  }

  // ---------------------------------------------------------------- hidráulica
  if (temHidro) {
    const temTabelaHidro = vistaTemConteudo(p, { kind: 'mepTable', table: 'hidraulico' }, lang);
    const temLegendaHidro = vistaTemConteudo(p, { kind: 'mepLegend', part: 'hydraulic' }, lang);
    if (pvHidro.length > 0) {
      let escalaHidroPlano = 100;
      for (const [i, pv] of pvHidro.entries()) {
        const planView: SheetViewSource = { kind: 'plan', levelId: pv.levelId, planId: pv.id };
        const legenda = i === 0 && temLegendaHidro ? [{ view: { kind: 'mepLegend' as const, part: 'hydraulic' as const, levelId: pv.levelId, planId: pv.id }, scale: 100 }] : [];
        const quant = i === 0 && temTabelaHidro ? [{ view: { kind: 'mepTable' as const, table: 'hidraulico' as const }, scale: 100 }] : [];
        const r = montarFolha(`${nomeHidro} — ${nomeNivel(pv.levelId)}`, nomeHidro, [{ view: planView }], [...legenda, ...quant], i === 0
          ? { exigirOcupacao: true }
          : { exigirOcupacao: false, escalaFixa: escalaHidroPlano });
        if (i === 0) escalaHidroPlano = r.escala;
      }
    } else if (temLegendaHidro || temTabelaHidro) {
      const fixos: Array<{ view: SheetViewSource; scale: number }> = [];
      if (temLegendaHidro) fixos.push({ view: { kind: 'mepLegend', part: 'hydraulic' }, scale: 100 });
      if (temTabelaHidro) fixos.push({ view: { kind: 'mepTable', table: 'hidraulico' }, scale: 100 });
      montarFolhaFixa(`${nomeHidro} — ${tRender(lang, 'rn_sheet_legend_hydraulic')} / ${tRender(lang, 'rn_sheet_mep_table_hydraulic')}`, nomeHidro, fixos, { exigirOcupacao: false });
    }
    const restantes: Array<{ view: SheetViewSource; scale: number }> = [];
    if (vistaTemConteudo(p, { kind: 'tabelaDimensionamentoHidraulico' }, lang)) restantes.push({ view: { kind: 'tabelaDimensionamentoHidraulico' }, scale: 100 });
    if (temRedeHidro) restantes.push({ view: { kind: '3d' }, scale: 50 });
    if (restantes.length > 0) montarFolhaFixa(`${nomeHidro} — ${tRender(lang, 'rn_sheet_legend_hydraulic')} / ${tRender(lang, 'rn_sheet_mep_table_hydraulic')}`, nomeHidro, restantes, { exigirOcupacao: false });
  }

  // ---------------------------------------------------------------- preventivo
  if (temPreventivo) {
    const detalhesDefs: ItemPacote[] = [];
    const vistos = new Set<string>();
    for (const e of Object.values(p.elements)) {
      if (!isComponent(e) || !e.familyId.startsWith('fam_inc_')) continue;
      const familia = p.componentFamilies?.[e.familyId];
      if (!familia?.detalhes?.length) continue;
      for (const detalhe of familia.detalhes) {
        const chave = `${e.familyId}:${detalhe.id}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        const view: SheetViewSource = { kind: 'familyDetail', componentId: e.id, detailId: detalhe.id };
        const scale = naturalScaleOf(p, view);
        const base = contentSizeMm(p, view, scale);
        detalhesDefs.push({ view, scale, size: { w: base.w + 4, h: base.h + 4 } });
      }
    }
    for (const d of DETALHES_PREVENTIVO) {
      const view: SheetViewSource = { kind: 'detalhePreventivo', detalhe: d.id };
      const scale = escalaDoDetalhePreventivo(d.id);
      const base = contentSizeMm(p, view, scale);
      detalhesDefs.push({ view, scale, size: { w: base.w + 4, h: base.h + 4 } });
    }
    const criarPacoteDetalhes = (): void => {
      const pacotes = agruparVistasEmFolhas(detalhesDefs);
      pacotes.forEach((pacote, i) => {
        const sufixo = pacotes.length > 1 ? ` ${i + 1}` : '';
        const nome = `${nomePrev} — ${t(lang, 'prevp_details_sheet_name')}${sufixo}`;
        const sheet = novaFolha(nome, pacote.size, nomePrev);
        const colocacao = empacotarItensNoFormato(pacote.itens, pacote.size);
        if (!colocacao) throw new Error(t(lang, 'cvs_view_does_not_fit', { n: 1, w: '—', h: '—', aw: '—', ah: '—' }));
        sheet.viewports = colocacao.map(({ item, at }) => ({ id: newViewportId(), view: item.view, at, size: item.size, scale: item.scale }));
        const issue = sheetIssue(sheet) ?? sheet.viewports.map((v) => viewportIssue(sheet, v) ?? viewSourceIssue(p, v.view)).find((x) => x !== null) ?? null;
        if (issue) throw new Error(issue);
        criadas.push(sheet);
      });
    };

    if (pvPrev.length > 0) {
      const legendaDoPlano = (pv: (typeof pvPrev)[number]): { view: SheetViewSource; scale: number } | null => {
        const view: SheetViewSource = { kind: 'mepLegend', part: 'fire', levelId: pv.levelId, planId: pv.id };
        return vistaTemConteudo(p, view, lang) ? { view, scale: 100 } : null;
      };
      const areaViews: Array<{ view: SheetViewSource; scale: number }> = [];
      const vAreaGlob: SheetViewSource = { kind: 'areaTable', scope: 'levels' };
      if (vistaTemConteudo(p, vAreaGlob, lang)) areaViews.push({ view: vAreaGlob, scale: 100 });
      for (const pv of pvPrev) {
        const at: SheetViewSource = { kind: 'areaTable', scope: 'levels', levelId: pv.levelId };
        if (vistaTemConteudo(p, at, lang)) areaViews.push({ view: at, scale: 100 });
      }
      const equipamentos = ['central', 'sirene', 'acionador', 'detector', 'cabo', 'luminaria'] as const;
      const eqViews: Array<{ view: SheetViewSource; scale: number }> = [];
      for (const equipamento of equipamentos) {
        const v: SheetViewSource = { kind: 'preventivoTable', equipamento };
        if (vistaTemConteudo(p, v, lang)) eqViews.push({ view: v, scale: 100 });
      }
      const notas = vistaTemConteudo(p, { kind: 'preventivoNotes' }, lang) ? [{ view: { kind: 'preventivoNotes' as const }, scale: 100 }] : [];
      const incendio = vistaTemConteudo(p, { kind: 'mepTable', table: 'incendio' }, lang) ? [{ view: { kind: 'mepTable' as const, table: 'incendio' as const }, scale: 100 }] : [];
      const placas = vistaTemConteudo(p, { kind: 'mepTable', table: 'placas' }, lang) ? [{ view: { kind: 'mepTable' as const, table: 'placas' as const }, scale: 100 }] : [];

      const equipsPlano0 = eqViews.slice(0, 4);
      const restantes = [...areaViews, ...eqViews.slice(4), ...notas, ...incendio, ...placas];

      const plano0 = pvPrev[0]!;
      const legendaPlano0 = legendaDoPlano(plano0);
      const fixosPlano0 = [...(legendaPlano0 ? [legendaPlano0] : []), ...equipsPlano0];
      const r0 = montarFolha(`${nomePrev} — ${t(lang, 'prevp_equipment_plan_sheet_name', { level: nomeNivel(plano0.levelId) })}`, nomePrev,
        [{ view: { kind: 'plan', levelId: plano0.levelId, planId: plano0.id } }], fixosPlano0, { exigirOcupacao: true });
      const escalaPrev = r0.escala;

      for (const pv of pvPrev.slice(1)) {
        const legenda = legendaDoPlano(pv);
        const fixos = legenda ? [legenda] : [];
        montarFolha(`${nomePrev} — ${t(lang, 'prevp_equipment_plan_sheet_name', { level: nomeNivel(pv.levelId) })}`, nomePrev,
          [{ view: { kind: 'plan', levelId: pv.levelId, planId: pv.id } }], fixos, { exigirOcupacao: true, escalaFixa: escalaPrev });
      }

      const emerg0 = pvPrev[0]!;
      montarFolha(`${nomePrev} — ${t(lang, 'prevp_emergency_plan_sheet_name', { level: nomeNivel(emerg0.levelId) })}`, nomePrev,
        [{ view: { kind: 'planoEmergencia', levelId: emerg0.levelId, planId: emerg0.id } }], restantes, { exigirOcupacao: true, escalaFixa: escalaPrev });
      for (const pv of pvPrev.slice(1)) {
        montarFolha(`${nomePrev} — ${t(lang, 'prevp_emergency_plan_sheet_name', { level: nomeNivel(pv.levelId) })}`, nomePrev,
          [{ view: { kind: 'planoEmergencia', levelId: pv.levelId, planId: pv.id } }], [], { exigirOcupacao: true, escalaFixa: escalaPrev });
      }
      criarPacoteDetalhes();
    } else {
      if (detalhesDefs.length > 0) criarPacoteDetalhes();
    }
  }

  if (prefixo !== undefined) return criadas.filter((s) => s.number.startsWith(prefixo));
  return criadas;
}

/**
 * Refaz as pranchas de instalações/preventivo a partir do modelo, descartando posições e caixas gravadas: recalcula o
 * tamanho do conteúdo (inclusive a altura nova do unifilar e das tabelas), reserva o título e reencaixa do alto à
 * esquerda sem cruzar outra vista nem o selo. Sem pranchas de instalação no modelo, deriva as folhas do próprio modelo.
 */
export function regerarFolhasDeInstalacoes(p: Project, opts: RegerarFolhasOpcoes = {}): Project {
  const lang = opts.lang ?? 'pt';
  const antigas = projectSheets(p).filter((s) =>
    folhaEhDeInstalacoesOuPreventivo(p, s) && (opts.prefixo === undefined || s.number.startsWith(opts.prefixo)));
  if (antigas.length === 0) {
    return { ...p, sheets: folhasAutomaticasDoModelo(p, lang, opts.prefixo) };
  }
  const novas: Sheet[] = [];
  for (const old of antigas) {
    const sheet: Sheet = { ...old, id: newSheetId(), viewports: [] };
    const defs: DefVista[] = old.viewports.map((v) => ({ view: v.view, scale: v.scale }));
    // Reaproveita o id/atalhos da vista antiga somente no preenchimento; posição, caixa e escala saem do conteúdo.
    const preenchida = preencherFolha(p, sheet, defs, lang);
    preenchida.viewports = preenchida.viewports.map((v, i) => ({ ...v, id: old.viewports[i]!.id }));
    novas.push(preenchida);
  }
  return { ...p, sheets: novas };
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
