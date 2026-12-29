import { gridCellAt, putGridCell, type StampFieldRef, type StampGridCell, type StampGridEl } from '@hestia/model';

/** O que a lista de campos oferece: um campo (do programa ou criado) ou um conteúdo especial. */
export type PaletteItem = { field: StampFieldRef } | { special: NonNullable<StampGridCell['special']> };

type Look = Pick<StampGridCell, 'sizeMm' | 'align' | 'label' | 'bold'>;

/** Aparência de partida de cada campo ao entrar numa célula. */
function lookOf(item: PaletteItem): Look {
  if ('special' in item) return item.special === 'logo' ? { align: 'center' } : {};
  switch (item.field) {
    case 'project': return { sizeMm: 3.5, align: 'center', bold: true };
    case 'preventiveTitle':
    case 'sheetName': return { sizeMm: 3, bold: true };
    case 'sheetTitle': return { sizeMm: 3, align: 'center', bold: true };
    case 'sheetNumber': return { sizeMm: 5, align: 'center', bold: true };
    case 'office': return { sizeMm: 3.5, align: 'center', bold: true, label: '' };
    case 'officeContact': return { sizeMm: 2, align: 'center', label: '' };
    case 'date':
    case 'scale':
    case 'revision':
    case 'sheetOf': return { sizeMm: 2.5, align: 'center' };
    default: return { sizeMm: 2.5 };
  }
}

/** Preenche a célula que cobre (r, c); fundo e cor que já estavam lá ficam. */
export function fillCell(g: StampGridEl, r: number, c: number, item: PaletteItem): StampGridEl {
  const cur = gridCellAt(g, r, c);
  const next: StampGridCell = { r: cur.r, c: cur.c };
  if (cur.rs !== undefined) next.rs = cur.rs;
  if (cur.cs !== undefined) next.cs = cur.cs;
  if (cur.color !== undefined) next.color = cur.color;
  if (cur.fill !== undefined) next.fill = cur.fill;
  return putGridCell(g, { ...next, ...lookOf(item), ...item });
}

export const PALETTE_MIME = 'application/x-hestia-selo-campo';

/** O item em arraste: o navegador só entrega o conteúdo ao soltar, e o destino precisa mostrá-lo antes. */
export const dragged: { item: PaletteItem | null } = { item: null };

/** Cores de partida dos seletores de cor do texto e do fundo. */
export const CELL_TEXT_COLOR = '#000000';
export const CELL_FILL_COLOR = '#e6e6e6';
