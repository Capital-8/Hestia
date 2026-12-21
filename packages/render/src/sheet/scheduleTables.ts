import {
  buildCeilingSchedule,
  buildFloorSchedule,
  buildGuardaCorpoSchedule,
  buildOpeningSchedule,
  buildRampSchedule,
  buildRoofSchedule,
  buildRoomSchedule,
  buildSlabSchedule,
  buildStairSchedule,
  buildWallSchedule,
} from '@hestia/engine';
import { elementosDoDetalheArmadura, formatQuantity, tabelaFerrosDoProjeto, unitsOf, type ArmaduraDetailKind, type Id, type Project, type Quantity, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { t, type Lang } from '../i18n.ts';
import { paperTableHeightMm, paperTablePartsOf, type PaperTableContent, type PaperTableRow } from './paperTable.ts';
import type { ViewportParts } from './types.ts';

/** Quadros/quantitativos do programa desenhados em mm de papel na prancha (mesmo desenho na tela, PDF e DXF). */
const num = (p: Project, q: Quantity, v: number, decimals = 2): string =>
  formatQuantity(unitsOf(p), q, v, { decimals, withUnit: false });

type ScheduleView = Extract<SheetViewSource, { kind: 'scheduleTable' }>;

/** Projeto restrito aos elementos escolhidos no quadro de ferros/resumo (ausente = projeto inteiro). */
function projetoComEscopo(p: Project, view: ScheduleView): Project {
  const temEscopo =
    (Array.isArray(view.elementoIds) && view.elementoIds.length > 0) ||
    view.elementId !== undefined ||
    (typeof view.marca === 'string' && view.marca.trim() !== '');
  if (!temEscopo) return p;
  const ids = new Set<Id>();
  if (Array.isArray(view.elementoIds) && view.elementoIds.length > 0) {
    for (const id of view.elementoIds) ids.add(id);
  } else if (view.elementId !== undefined) {
    ids.add(view.elementId);
  } else if (typeof view.marca === 'string' && view.marca.trim() !== '') {
    for (const e of elementosDoDetalheArmadura(p, { marca: view.marca, ...(view.elementKind !== undefined ? { elementKind: view.elementKind as ArmaduraDetailKind } : {}) })) {
      ids.add(e.id);
    }
  }
  const elements: Project['elements'] = {};
  for (const id of ids) {
    const el = p.elements[id];
    if (el) elements[id] = el;
  }
  return { ...p, elements };
}

function conteudoDaTabela(p: Project, view: ScheduleView, lang: Lang): PaperTableContent {
  const table = view.table;
  const title = (key: Parameters<typeof t>[1]): string => t(lang, key);
  switch (table) {
    case 'openings': {
      const s = buildOpeningSchedule(p, lang);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.code || '—', r.typeName, num(p, 'length', r.width), num(p, 'length', r.height), String(r.count), num(p, 'area', r.totalArea)],
      }));
      rows.push({ strong: true, cells: [title('rn_sheet_schedule_total'), '', '', '', String(s.totals.count), num(p, 'area', s.totals.totalArea)] });
      return {
        title: title('rn_sheet_schedule_openings'),
        widthMm: 210,
        columns: [
          { label: t(lang, 'rn_col_code'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.44 },
          { label: t(lang, 'rn_col_width'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_height'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_quantity'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_area'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'rooms': {
      const s = buildRoomSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.number, r.name, r.levelName, num(p, 'area', r.area), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.area), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_rooms'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_no'), weight: 0.1 },
          { label: t(lang, 'rn_col_room'), weight: 0.32 },
          { label: t(lang, 'rn_col_level'), weight: 0.18 },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.14, right: true },
        ],
        rows,
      };
    }
    case 'walls': {
      const s = buildWallSchedule(p, lang);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'length', r.length), num(p, 'area', r.netFaceArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'length', s.totals.length), num(p, 'area', s.totals.netFaceArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_walls'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_length'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_net_area'), weight: 0.16, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'materials': {
      const s = buildWallSchedule(p, lang);
      const rows: PaperTableRow[] = s.volumeByMaterial.map((m) => ({ cells: [m.name, num(p, 'volume', m.volume, 3)] }));
      const total = s.volumeByMaterial.reduce((acc, m) => acc + m.volume, 0);
      rows.push({ strong: true, cells: [title('rn_sheet_schedule_total'), num(p, 'volume', total, 3)] });
      return {
        title: title('rn_sheet_schedule_materials'),
        widthMm: 160,
        columns: [
          { label: t(lang, 'rn_col_material'), weight: 0.72 },
          { label: t(lang, 'rn_col_volume'), weight: 0.28, right: true },
        ],
        rows,
      };
    }
    case 'floors': {
      const s = buildFloorSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.area), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.area), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_floors'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'slabs': {
      const s = buildSlabSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.planArea), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.planArea), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_slabs'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_plan_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'ceilings': {
      const s = buildCeilingSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.area), num(p, 'length', r.perimeter), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.area), num(p, 'length', s.totals.perimeter), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_ceilings'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_perimeter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'roofs': {
      const s = buildRoofSchedule(p, lang);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.levelName, num(p, 'area', r.planArea), num(p, 'area', r.faceArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', num(p, 'area', s.totals.planArea), num(p, 'area', s.totals.faceArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_roofs'),
        widthMm: 200,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.1 },
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_plan_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_face_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.18, right: true },
        ],
        rows,
      };
    }
    case 'stairs': {
      const s = buildStairSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.baseLevelName, String(r.riserCount), num(p, 'length', r.treadMean), num(p, 'area', r.planArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', '', '', num(p, 'area', s.totals.planArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_stairs'),
        widthMm: 210,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.09 },
          { label: t(lang, 'rn_col_type'), weight: 0.25 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_risers'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_tread'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_area'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'ramps': {
      const s = buildRampSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.mark, r.typeName, r.baseLevelName, num(p, 'slope', r.slope, 2), num(p, 'length', r.pathLength), num(p, 'area', r.planArea), num(p, 'volume', r.volume, 3)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), String(s.totals.count), '', '', '', num(p, 'area', s.totals.planArea), num(p, 'volume', s.totals.volume, 3)],
      });
      return {
        title: title('rn_sheet_schedule_ramps'),
        widthMm: 210,
        columns: [
          { label: t(lang, 'rn_col_mark'), weight: 0.09 },
          { label: t(lang, 'rn_col_type'), weight: 0.25 },
          { label: t(lang, 'rn_col_level'), weight: 0.16 },
          { label: t(lang, 'rn_col_slope'), weight: 0.1, right: true },
          { label: t(lang, 'rn_col_length'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_area'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.16, right: true },
        ],
        rows,
      };
    }
    case 'railings': {
      const s = buildGuardaCorpoSchedule(p);
      const rows: PaperTableRow[] = s.rows.map((r) => ({
        cells: [r.typeName, r.levelName, num(p, 'length', r.comprimentoDesenvolvido), String(r.balaustres), String(r.postes), num(p, 'volume', r.volume, 3)],
      }));
      const total = s.rows.reduce((acc, r) => acc + r.comprimentoDesenvolvido, 0);
      rows.push({ strong: true, cells: [title('rn_sheet_schedule_total'), String(s.rows.length), num(p, 'length', total), '', '', ''] });
      return {
        title: title('rn_sheet_schedule_railings'),
        widthMm: 190,
        columns: [
          { label: t(lang, 'rn_col_type'), weight: 0.28 },
          { label: t(lang, 'rn_col_level'), weight: 0.18 },
          { label: t(lang, 'rn_col_length'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_balusters'), weight: 0.14, right: true },
          { label: t(lang, 'rn_col_posts'), weight: 0.12, right: true },
          { label: t(lang, 'rn_col_volume'), weight: 0.14, right: true },
        ],
        rows,
      };
    }
    case 'ferros': {
      const tf = tabelaFerrosDoProjeto(projetoComEscopo(p, view));
      const rows: PaperTableRow[] = [];
      for (const g of tf.grupos) {
        rows.push({ strong: true, cells: [g.pecas > 1 ? `${g.marca} x ${g.pecas} ${t(lang, 'rn_rebar_pieces')}` : g.marca, '', '', '', ''] });
        for (const pos of g.posicoes) {
          rows.push({
            cells: [
              pos.posicao,
              pos.bitolaMm.toFixed(1),
              String(pos.quantidade),
              String(pos.comprimentoUnitarioCm),
              num(p, 'length', pos.comprimentoTotalM, 3),
            ],
          });
        }
        for (const tb of g.totaisPorBitola) {
          rows.push({
            strong: true,
            cells: [title('rn_rebar_total'), `Ø${tb.bitolaMm.toFixed(1)}`, '', '', num(p, 'length', tb.comprimentoTotalM, 3)],
          });
        }
      }
      return {
        title: title('rn_sheet_schedule_rebar'),
        widthMm: 190,
        columns: [
          { label: t(lang, 'rn_rebar_col_pos'), weight: 0.16 },
          { label: t(lang, 'rn_rebar_col_diameter'), weight: 0.14, right: true },
          { label: t(lang, 'rn_rebar_col_qty'), weight: 0.12, right: true },
          { label: t(lang, 'rn_rebar_col_unit_cm'), weight: 0.28, right: true },
          { label: t(lang, 'rn_rebar_col_total_m'), weight: 0.30, right: true },
        ],
        rows,
      };
    }
    case 'resumoAco': {
      const tf = tabelaFerrosDoProjeto(projetoComEscopo(p, view));
      const rows: PaperTableRow[] = tf.resumo.porBitola.map((b) => ({
        cells: [`Ø${b.bitolaMm.toFixed(1)}`, num(p, 'length', b.comprimentoTotalM, 3), num2(b.pesoKg)],
      }));
      rows.push({
        strong: true,
        cells: [title('rn_sheet_schedule_total'), num(p, 'length', tf.resumo.total.comprimentoTotalM, 3), num2(tf.resumo.total.pesoKg)],
      });
      return {
        title: title('rn_sheet_schedule_resumo_aco'),
        widthMm: 165,
        columns: [
          { label: t(lang, 'rn_rebar_col_diameter'), weight: 0.26 },
          { label: t(lang, 'rn_rebar_col_total_m'), weight: 0.4, right: true },
          { label: t(lang, 'rn_rebar_col_weight'), weight: 0.34, right: true },
        ],
        rows,
      };
    }
  }
}

function num2(v: number): string {
  return (Number.isFinite(v) ? v : 0).toFixed(3).replace('.', ',');
}

/** Tamanho (mm de papel) do quadro, contando as linhas: o mesmo usado na inserção e no desenho. */
export function scheduleTableSizeMm(p: Project, view: ScheduleView, lang: Lang = 'pt'): { w: number; h: number } {
  const content = conteudoDaTabela(p, view, lang);
  return { w: content.widthMm, h: paperTableHeightMm(content.rows.length) };
}

/** Desenho do quadro na caixa da vista, em mm de papel. */
export function scheduleTablePartsOf(p: Project, vp: SheetViewport, view: ScheduleView, lang: Lang = 'pt'): ViewportParts {
  return paperTablePartsOf(vp, conteudoDaTabela(p, view, lang), lang);
}

