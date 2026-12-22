import {
  PEN_GROUPS,
  penMm,
  samePenTable,
  penTablePreset,
  type GraphicsCategory,
  type PenKey,
  type PenTable,
  type PenTablePresetId,
  type UserPenSet,
} from '@hestia/model';
import type { Dict } from '../../../editor/i18n.ts';

/** Coluna de valores de uma linha da janela. */
export type PenCol = 'cut' | 'inner' | 'view' | 'value';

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

/** Linhas de elemento (três colunas: cortado, linhas de dentro, em vista), na ordem da janela. */
export const PEN_ELEMENT_ROWS: readonly PenRow[] = [
  { id: 'wall', categoria: 'wall', cells: { cut: 'wall.cut', view: 'wall.view' } },
  { id: 'wall.structure', rotulo: 'pen_row_wall_structure', cells: { inner: 'wall.structure' } },
  { id: 'wall.finish', rotulo: 'pen_row_wall_finish', cells: { inner: 'wall.finish' } },
  ...PEN_GROUPS.map((g): PenRow => ({
    id: g,
    categoria: g as GraphicsCategory,
    cells: { cut: `${g}.cut`, inner: `${g}.inner`, view: `${g}.view` } as PenRow['cells'],
  })),
  { id: 'site', rotulo: 'pen_row_site', cells: { cut: 'site.cut', inner: 'site.minor', view: 'site.major' } },
  { id: 'lot', rotulo: 'pen_row_lot', cells: { view: 'lot.view' } },
];

/** Linhas de um valor só: anotação e linhas auxiliares. */
export const PEN_SINGLE_ROWS: readonly PenRow[] = [
  { id: 'dim', rotulo: 'pen_row_dim', cells: { value: 'dim' } },
  { id: 'hatch', rotulo: 'pen_row_hatch', cells: { value: 'hatch' } },
  { id: 'axis', rotulo: 'pen_row_axis', cells: { value: 'axis' } },
  { id: 'projection', rotulo: 'pen_row_projection', cells: { value: 'projection' } },
  { id: 'hidden', rotulo: 'pen_row_hidden', cells: { value: 'hidden' } },
  { id: 'cutMark.ends', rotulo: 'pen_row_cutmark_ends', cells: { value: 'cutMark.ends' } },
  { id: 'cutMark.mid', rotulo: 'pen_row_cutmark_mid', cells: { value: 'cutMark.mid' } },
  { id: 'mep.rede', rotulo: 'pen_row_mep_rede', cells: { value: 'mep.rede' } },
  { id: 'det.concreto', rotulo: 'pen_row_det_concreto', cells: { value: 'det.concreto' } },
  { id: 'det.barra', rotulo: 'pen_row_det_barra', cells: { value: 'det.barra' } },
  { id: 'det.arranque', rotulo: 'pen_row_det_arranque', cells: { value: 'det.arranque' } },
  { id: 'det.estribo', rotulo: 'pen_row_det_estribo', cells: { value: 'det.estribo' } },
  { id: 'det.forma', rotulo: 'pen_row_det_forma', cells: { value: 'det.forma' } },
  { id: 'det.cota', rotulo: 'pen_row_det_cota', cells: { value: 'det.cota' } },
  { id: 'det.tabela', rotulo: 'pen_row_det_tabela', cells: { value: 'det.tabela' } },
];

export const PEN_ALL_ROWS: readonly PenRow[] = [...PEN_ELEMENT_ROWS, ...PEN_SINGLE_ROWS];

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
