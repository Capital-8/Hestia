/**
 * Prancha de detalhamento automática (0.3.0, ficha det-prancha): monta uma folha A1 paisagem com as vistas de armadura
 * dos elementos/marcas escolhidos (escalas de convenção), o corte/seção de cada um, a tabela de ferros do elemento, o
 * resumo de aço por bitola no canto superior direito e o carimbo no inferior direito. Layout em grade, sem sobreposição,
 * num único passo de desfazer; depois a prancha é uma prancha comum, editável como as demais.
 */
import {
  isElementoEstrutural,
  newViewportId,
  partesDoDetalheArmadura,
  sheetInnerBox,
  stampBoxOf,
  temArmaduraDefinida,
  type ArmaduraDetailKind,
  type ElementoEstrutural,
  type Id,
  type Project,
  type ProjectStore,
  type Sheet,
  type SheetViewSource,
  type SheetViewport,
} from '@hestia/model';
import { scheduleTableSizeMm } from '@hestia/render';
import { t, useI18n } from './i18n.ts';
import { contentSizeMm } from './sheetInsert.ts';
import { newSheet } from './sheetActions.ts';

export interface OpcoesPranchaDetalhamento {
  /** Ids dos elementos escolhidos; ausente = seleção atual; sem seleção = todos os elementos com armadura definida. */
  ids?: readonly Id[];
  /** Data do carimbo (testes); ausente = hoje. */
  today?: Date;
}

export interface ResultadoPranchaDetalhamento {
  sheetId: Id;
  viewports: number;
  elementos: number;
  grupos: number;
}

interface GrupoDetalhe {
  chave: string;
  kind: ArmaduraDetailKind;
  marca?: string;
  elementoId?: Id;
  representanteId: Id;
  elementoIds: Id[];
}

const GAP = 8;
const TABLE_GAP = 8;

function gruposDoDetalhamento(p: Project, ids: readonly Id[]): GrupoDetalhe[] {
  const escolhidos = ids
    .map((id) => p.elements[id])
    .filter((e): e is ElementoEstrutural => !!e && isElementoEstrutural(e));
  const porChave = new Map<string, GrupoDetalhe>();
  for (const e of escolhidos) {
    const kind = e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing' || e.kind === 'pile' ? e.kind : null;
    if (!kind) continue;
    if (!temArmaduraDefinida(p, e)) continue;
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    const chave = marca !== '' ? `${kind}|${marca}` : `${kind}|el|${e.id}`;
    const atual = porChave.get(chave);
    if (atual) {
      atual.elementoIds.push(e.id);
      continue;
    }
    porChave.set(chave, {
      chave,
      kind,
      ...(marca !== '' ? { marca } : { elementoId: e.id }),
      representanteId: e.id,
      elementoIds: [e.id],
    });
  }
  return [...porChave.values()];
}

function viewsDoGrupo(g: GrupoDetalhe): { view: SheetViewSource; scale: number }[] {
  const selector = g.marca !== undefined ? { marca: g.marca, elementKind: g.kind } : { elementId: g.elementoId };
  return partesDoDetalheArmadura(g.kind).map((pt) => ({
    view: { kind: 'armaduraDetail', ...selector, part: pt.part } as SheetViewSource,
    scale: pt.scale,
  }));
}

/** Cria a prancha de detalhamento (um passo de desfazer). Lança Error no idioma ativo se não houver elemento ou lugar. */
export function criarPranchaDetalhamento(store: ProjectStore, opts: OpcoesPranchaDetalhamento = {}): ResultadoPranchaDetalhamento {
  const lang = useI18n.getState().lang;
  const p = store.project;
  const ids = opts.ids ?? Object.values(p.elements)
    .filter((e) => isElementoEstrutural(e) && (e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing' || e.kind === 'pile') && temArmaduraDefinida(p, e))
    .map((e) => e.id);
  const grupos = gruposDoDetalhamento(p, ids);
  if (grupos.length === 0) throw new Error(t(lang, 'dph_err_none'));

  const base = newSheet(p, opts.today);
  const sheet: Sheet = {
    ...base,
    name: t(lang, 'dph_sheet_name'),
    size: 'A1',
    orientation: 'landscape',
    margin: 10,
    titleBlock: { ...base.titleBlock, project: p.name },
    viewports: [],
  };
  const inner = sheetInnerBox(sheet);
  const stamp = stampBoxOf(p, sheet);
  const viewports: SheetViewport[] = [];

  type ScheduleView = Extract<SheetViewSource, { kind: 'scheduleTable' }>;
  const todosIds = [...new Set(grupos.flatMap((g) => g.elementoIds))];
  const resumo: ScheduleView = { kind: 'scheduleTable', table: 'resumoAco', elementoIds: todosIds };
  const tabelas: ScheduleView[] = grupos.map((g) =>
    g.marca !== undefined
      ? { kind: 'scheduleTable', table: 'ferros', marca: g.marca, elementKind: g.kind }
      : { kind: 'scheduleTable', table: 'ferros', elementId: g.elementoId },
  );
  const resumoSize = scheduleTableSizeMm(p, resumo, lang);
  const tabelaSizes = tabelas.map((view) => scheduleTableSizeMm(p, view, lang));
  const colW = Math.max(resumoSize.w, ...tabelaSizes.map((s) => s.w));
  const colLeft = inner.x1 - colW;

  // Coluna direita: resumo no canto superior direito e tabelas de ferros abaixo, sem invadir o carimbo.
  let colX = colLeft;
  let y = inner.y1;
  {
    const at = { x: colX + colW - resumoSize.w, y: y - resumoSize.h };
    viewports.push({ id: newViewportId(), view: resumo, at, size: { w: resumoSize.w, h: resumoSize.h }, scale: 100 });
    y -= resumoSize.h + TABLE_GAP;
  }
  for (const [i, view] of tabelas.entries()) {
    const size = tabelaSizes[i]!;
    const limiteBaixo = (xRange: { x: number; w: number }): number =>
      xRange.x + xRange.w > stamp.x && xRange.x < stamp.x + stamp.w ? stamp.y + stamp.h + TABLE_GAP : inner.y0;
    if (y - size.h < limiteBaixo({ x: colX, w: colW })) {
      colX -= colW + GAP;
      y = inner.y1;
    }
    if (colX < inner.x0) throw new Error(t(lang, 'dph_err_no_space'));
    if (y - size.h < inner.y0) throw new Error(t(lang, 'dph_err_no_space'));
    const at = { x: colX + (colW - size.w) / 2, y: y - size.h };
    viewports.push({ id: newViewportId(), view, at, size: { w: size.w, h: size.h }, scale: 100 });
    y -= size.h + TABLE_GAP;
  }

  // Vistas de detalhe em grade na área à esquerda das tabelas, da esquerda para a direita e de cima para baixo.
  const leftLimit = colX - GAP;
  const areaW = leftLimit - inner.x0;
  const items = grupos.flatMap((g) => viewsDoGrupo(g)).map((item) => ({ ...item, size: contentSizeMm(p, item.view, item.scale) }));
  if (items.some((it) => it.size.w > areaW + 1e-6)) throw new Error(t(lang, 'dph_err_no_space'));
  // Grade de colunas iguais (largura da vista mais larga), linha a linha de cima para baixo.
  const maxW = Math.max(0, ...items.map((it) => it.size.w));
  const cols = Math.max(1, Math.min(items.length, Math.floor((areaW + GAP) / (maxW + GAP))));
  const rows = Math.ceil(items.length / cols);
  const rowHeights = Array.from({ length: rows }, (_, r) =>
    Math.max(0, ...items.slice(r * cols, (r + 1) * cols).map((it) => it.size.h)),
  );
  let rowY = inner.y1;
  for (let r = 0; r < rows; r++) {
    const rowH = rowHeights[r]!;
    if (rowY - rowH < inner.y0 - 1e-6) throw new Error(t(lang, 'dph_err_no_space'));
    for (let c = 0; c < cols; c++) {
      const item = items[r * cols + c];
      if (!item) continue;
      viewports.push({ id: newViewportId(), view: item.view, at: { x: inner.x0 + c * (maxW + GAP), y: rowY - item.size.h }, size: item.size, scale: item.scale });
    }
    rowY -= rowH + GAP;
  }

  sheet.viewports = viewports;
  store.exec({ type: 'addSheet', sheet }, t(lang, 'dph_undo_create'));
  return { sheetId: sheet.id, viewports: viewports.length, elementos: todosIds.length, grupos: grupos.length };
}


