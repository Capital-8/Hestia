/** Nós do navegador que se arrastam para a prancha (Revit: arrastar a vista do navegador para o *Sheet*). */
import type { Id, SheetViewSource } from '@hestia/model';
import { beginSheetDrag, endSheetDrag, SHEET_VIEW_MIME } from '../../editor/sheetDrag.ts';
import type { DragData } from './Tree.tsx';

/** Uma vista: entra na folha centrada no ponto solto, na escala natural (ou na maior que cabe). */
export const dragView = (view: SheetViewSource, label: string): DragData => ({
  type: SHEET_VIEW_MIME,
  value: JSON.stringify(view),
  label,
  onStart: () => beginSheetDrag({ view, label }),
  onEnd: endSheetDrag,
});

/** Um item de "Detalhamentos": entra com todas as vistas dele, no ponto solto. */
export const dragDetalhe = (id: Id, label: string): DragData => ({
  type: SHEET_VIEW_MIME,
  value: JSON.stringify({ detalhe: id }),
  label,
  onStart: () => beginSheetDrag({ detalhe: id, label }),
  onEnd: endSheetDrag,
});
