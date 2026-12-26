/** Quadros de pilares, vigas e sapatas da prancha: os mesmos cálculos dos diálogos, com a unidade do projeto no cabeçalho. */
import { buildBeamSchedule, buildColumnSchedule, buildFootingSchedule } from '@hestia/engine';
import { footingTypeMap, formatQuantity, unitSymbol, unitsOf, type Project, type Quantity } from '@hestia/model';
import { t, type Lang } from '../i18n.ts';
import type { PaperTableContent, PaperTableRow } from './paperTable.ts';

export type TabelaEstrutura = 'columns' | 'beams' | 'footings';

/** Título do quadro de fundações: só blocos, blocos e sapatas, ou só sapatas. */
export function tituloDasFundacoes(p: Project, lang: Lang): string {
  const tipos = footingTypeMap(p);
  const formas = buildFootingSchedule(p).rows.map((r) => tipos[r.typeId]?.shape === 'blocoEstaca');
  const chave = formas.length > 0 && formas.every(Boolean) ? 'rn_sheet_schedule_pile_caps' : formas.some(Boolean) ? 'rn_sheet_schedule_footings_caps' : 'rn_sheet_schedule_footings';
  return t(lang, chave);
}

export function conteudoDaTabelaEstrutura(p: Project, table: TabelaEstrutura, lang: Lang): PaperTableContent {
  const units = unitsOf(p);
  const num = (q: Quantity, v: number, decimals = 2): string => formatQuantity(units, q, v, { decimals, withUnit: false });
  const rotulo = (chave: Parameters<typeof t>[1], q: Quantity): string => `${t(lang, chave)} (${unitSymbol(units, q)})`;
  const base = [
    { label: t(lang, 'rn_col_mark'), weight: 0.1 },
    { label: t(lang, 'rn_col_type'), weight: 0.3 },
    { label: t(lang, 'rn_col_level'), weight: 0.16 },
  ];
  const total = (n: number, resto: string[]): PaperTableRow => ({ strong: true, cells: [t(lang, 'rn_sheet_schedule_total'), String(n), '', ...resto] });

  if (table === 'columns') {
    const s = buildColumnSchedule(p);
    return {
      title: t(lang, 'rn_sheet_schedule_columns'),
      widthMm: 200,
      columns: [
        ...base,
        { label: rotulo('rn_col_height', 'length'), weight: 0.14, right: true },
        { label: rotulo('rn_col_volume', 'volume'), weight: 0.14, right: true },
        { label: rotulo('rn_col_formwork', 'area'), weight: 0.16, right: true },
      ],
      rows: [
        ...s.rows.map((r) => ({ cells: [r.mark, r.typeName, r.baseLevelName, num('length', r.height), num('volume', r.volume, 3), num('area', r.areaFormwork)] })),
        total(s.totals.count, ['', num('volume', s.totals.volume, 3), num('area', s.totals.areaFormwork)]),
      ],
    };
  }
  if (table === 'beams') {
    const s = buildBeamSchedule(p);
    return {
      title: t(lang, 'rn_sheet_schedule_beams'),
      widthMm: 200,
      columns: [
        ...base,
        { label: rotulo('rn_col_span', 'length'), weight: 0.14, right: true },
        { label: rotulo('rn_col_volume', 'volume'), weight: 0.14, right: true },
        { label: rotulo('rn_col_formwork', 'area'), weight: 0.16, right: true },
      ],
      rows: [
        ...s.rows.map((r) => ({ cells: [r.mark, r.typeName, r.levelName, num('length', r.length), num('volume', r.volume, 3), num('area', r.areaFormwork)] })),
        total(s.totals.count, [num('length', s.totals.length), num('volume', s.totals.volume, 3), num('area', s.totals.areaFormwork)]),
      ],
    };
  }
  const s = buildFootingSchedule(p);
  return {
    title: tituloDasFundacoes(p, lang),
    widthMm: 190,
    columns: [...base, { label: rotulo('rn_col_area', 'area'), weight: 0.22, right: true }, { label: rotulo('rn_col_volume', 'volume'), weight: 0.22, right: true }],
    rows: [
      ...s.rows.map((r) => ({ cells: [r.mark, r.typeName, r.levelName, num('area', r.area), num('volume', r.volume, 3)] })),
      total(s.totals.count, [num('area', s.totals.area), num('volume', s.totals.volume, 3)]),
    ],
  };
}
