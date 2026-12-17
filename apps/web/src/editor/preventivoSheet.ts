import { projectSheets, sheetOf, type Id, type ProjectStore } from '@hestia/model';
import { addSheetAction, addViewAction } from './sheetActions.ts';

/*
 * Coloca o quantitativo do preventivo na prancha ativa (ou na primeira prancha do projeto); sem prancha, cria uma nova.
 * Tudo numa transação de desfazer (a criação da prancha e a inserção da vista).
 */
export interface ResultadoColocarPreventivo {
  sheetId: Id;
  viewportId: Id;
  criouPrancha: boolean;
}

export function colocarQuantitativoPreventivoNaPrancha(store: ProjectStore, sheetIdAtual?: Id | null): ResultadoColocarPreventivo {
  const atual = sheetIdAtual && sheetOf(store.project, sheetIdAtual) ? sheetIdAtual : projectSheets(store.project).at(-1)?.id;
  const criouPrancha = atual === undefined;
  const sheetId = atual ?? addSheetAction(store);
  const viewportId = addViewAction(store, sheetId, { kind: 'mepTable', table: 'incendio' }, 100);
  return { sheetId, viewportId, criouPrancha };
}
