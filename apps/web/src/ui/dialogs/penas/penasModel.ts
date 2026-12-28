import {
  PEN_FUNCTIONS,
  PEN_LAYERED,
  penMm,
  samePenTable,
  penTablePreset,
  type GraphicsCategory,
  type PenGroup,
  type PenKey,
  type PenTable,
  type PenTablePresetId,
  type UserPenSet,
} from '@hestia/model';
import type { Dict } from '../../../editor/i18n.ts';

/** Coluna de valores de uma linha da janela. */
export type PenCol = 'cut' | 'view' | 'elev' | 'inner' | 'value';

/**
 * Uma linha da janela de penas: o elemento e as chaves da tabela que cada coluna edita. `categoria` dá o nome do elemento
 * (o mesmo da lista de categorias do projeto); as demais linhas têm texto próprio (`rotulo`).
 */
export interface PenRow {
  id: string;
  categoria?: GraphicsCategory;
  rotulo?: keyof Dict;
  cells: Partial<Record<PenCol, PenKey>>;
}

const daCategoria = (g: PenGroup): PenRow => ({ id: g, categoria: g as GraphicsCategory, cells: { cut: `${g}.cut`, view: `${g}.view`, elev: `${g}.elev`, inner: `${g}.inner` } });

/** Aba "Contornos": elementos agrupados pelo papel na obra; quatro colunas (cortado, planta, elevação, linhas de dentro). */
export const PEN_OUTLINE_GROUPS: ReadonlyArray<{ id: string; rotulo: keyof Dict; linhas: readonly PenRow[] }> = [
  {
    id: 'envelope',
    rotulo: 'pen_grp_envelope',
    linhas: [
      { id: 'wall', categoria: 'wall', cells: { cut: 'wall.cut', view: 'wall.view', elev: 'wall.elev' } },
      ...(['floor', 'roof', 'ceiling'] as const).map(daCategoria),
    ],
  },
  { id: 'structure', rotulo: 'pen_grp_structure', linhas: (['slab', 'column', 'beam', 'footing'] as const).map(daCategoria) },
  { id: 'openings', rotulo: 'pen_grp_openings', linhas: (['door', 'window', 'stair', 'ramp', 'railing', 'brise'] as const).map(daCategoria) },
  {
    id: 'site',
    rotulo: 'pen_grp_site',
    linhas: [
      { id: 'site', rotulo: 'pen_row_site', cells: { cut: 'site.cut', view: 'site.major', elev: 'site.elev', inner: 'site.minor' } },
      { id: 'lot', rotulo: 'pen_row_lot', cells: { view: 'lot.view' } },
      ...(['pool', 'vegetacao', 'component', 'room', 'mass', 'generic'] as const).map(daCategoria),
    ],
  },
];

export const PEN_ELEMENT_ROWS: readonly PenRow[] = PEN_OUTLINE_GROUPS.flatMap((g) => g.linhas);

/** Aba "Anotação e símbolos": um valor por linha. */
export const PEN_NOTE_ROWS: readonly PenRow[] = [
  { id: 'dim', rotulo: 'pen_row_dim', cells: { value: 'dim' } },
  { id: 'hatch', rotulo: 'pen_row_hatch', cells: { value: 'hatch' } },
  { id: 'axis', rotulo: 'pen_row_axis', cells: { value: 'axis' } },
  { id: 'projection', rotulo: 'pen_row_projection', cells: { value: 'projection' } },
  { id: 'hidden', rotulo: 'pen_row_hidden', cells: { value: 'hidden' } },
  { id: 'cutMark.ends', rotulo: 'pen_row_cutmark_ends', cells: { value: 'cutMark.ends' } },
  { id: 'cutMark.mid', rotulo: 'pen_row_cutmark_mid', cells: { value: 'cutMark.mid' } },
  { id: 'mep.rede', rotulo: 'pen_row_mep_rede', cells: { value: 'mep.rede' } },
];

/** Aba "Detalhamento": os papéis de traço da ferragem. */
export const PEN_DETAIL_ROWS: readonly PenRow[] = [
  { id: 'det.concreto', rotulo: 'pen_row_det_concreto', cells: { value: 'det.concreto' } },
  { id: 'det.barra', rotulo: 'pen_row_det_barra', cells: { value: 'det.barra' } },
  { id: 'det.arranque', rotulo: 'pen_row_det_arranque', cells: { value: 'det.arranque' } },
  { id: 'det.estribo', rotulo: 'pen_row_det_estribo', cells: { value: 'det.estribo' } },
  { id: 'det.forma', rotulo: 'pen_row_det_forma', cells: { value: 'det.forma' } },
  { id: 'det.cota', rotulo: 'pen_row_det_cota', cells: { value: 'det.cota' } },
  { id: 'det.tabela', rotulo: 'pen_row_det_tabela', cells: { value: 'det.tabela' } },
];

export const PEN_ALL_ROWS: readonly PenRow[] = [...PEN_ELEMENT_ROWS, ...PEN_NOTE_ROWS, ...PEN_DETAIL_ROWS];

/** Chaves da aba "Camadas por função": a coluna Todos e as camadas de cada elemento. */
export const PEN_LAYER_KEYS: readonly PenKey[] = [
  'all.cut',
  ...PEN_FUNCTIONS.flatMap((f): PenKey[] => [`all.layer.${f}`, ...PEN_LAYERED.map((e): PenKey => `${e}.layer.${f}`)]),
];

/** Chaves de uma linha, na ordem das colunas. */
export const chavesDaLinha = (r: PenRow): PenKey[] => Object.values(r.cells) as PenKey[];

/**
 * Valor digitado numa célula: vale para a própria linha e, se ela está entre as escolhidas, para a MESMA coluna de todas as
 * escolhidas (as que não têm essa coluna ficam como estão). Devolve o que gravar, chave a chave.
 */
export function valoresAoDigitar(linhaId: string, coluna: PenCol, mm: number, escolhidas: ReadonlySet<string>): Map<PenKey, number> {
  const alvo = escolhidas.has(linhaId) && escolhidas.size > 1 ? PEN_ALL_ROWS.filter((r) => escolhidas.has(r.id)) : PEN_ALL_ROWS.filter((r) => r.id === linhaId);
  const out = new Map<PenKey, number>();
  for (const r of alvo) {
    const k = r.cells[coluna];
    if (k) out.set(k, mm);
  }
  return out;
}

/** Seleção por clique: simples troca, Ctrl alterna, Shift estende desde a âncora. */
export function escolherLinha(atual: ReadonlySet<string>, ancora: string | null, id: string, mods: { ctrl: boolean; shift: boolean }): { escolhidas: Set<string>; ancora: string } {
  if (mods.shift && ancora) {
    const ids = PEN_ALL_ROWS.map((r) => r.id);
    const a = ids.indexOf(ancora);
    const b = ids.indexOf(id);
    if (a >= 0 && b >= 0) return { escolhidas: new Set(ids.slice(Math.min(a, b), Math.max(a, b) + 1)), ancora };
  }
  if (mods.ctrl) {
    const n = new Set(atual);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return { escolhidas: n, ancora: id };
  }
  return { escolhidas: new Set([id]), ancora: id };
}

/** Quanto cada coluna da linha sai no papel na escala dada (mm), na ordem das colunas. */
export const saiNaEscala = (table: PenTable, r: PenRow, escala: number): number[] => chavesDaLinha(r).map((k) => penMm(table, k, escala));

/** Id do conjunto em uso: padrão, leve ou forte (iguais à tabela, no modo dela) ou um conjunto do usuário com a mesma tabela. */
export function conjuntoEmUso(table: PenTable, doUsuario: readonly UserPenSet[]): string | null {
  for (const id of ['standard', 'light', 'heavy'] as PenTablePresetId[]) if (samePenTable(table, penTablePreset(id, table.mode))) return id;
  const u = doUsuario.find((s) => s.penTable && samePenTable(table, s.penTable));
  return u ? u.id : null;
}

/** Escalas oferecidas na prévia. */
export const PEN_PREVIEW_SCALES = [25, 50, 75, 100, 200] as const;

/** Cor mostrada no seletor enquanto a linha usa a cor do tema. */
export const COR_ENTRADA_PADRAO = '#808080';

/** Linhas em que o traço (tracejado, traço e ponto...) vale: as que o desenho já traça (eixo, projeção, escondido). Nas demais a coluna fica desligada. */
export const PEN_ROWS_COM_TRACO: ReadonlySet<string> = new Set(['axis', 'projection', 'hidden']);
