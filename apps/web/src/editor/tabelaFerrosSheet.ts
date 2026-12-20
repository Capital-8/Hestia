import { projectSheets, sheetOf, type Id, type ProjectStore } from '@hestia/model';
import { addSheetAction } from './sheetActions.ts';
import { addViewsAction } from './sheetInsert.ts';

/*
 * Coloca a tabela de ferros na prancha ativa (ou na primeira prancha do projeto); sem prancha, cria uma nova.
 * Tudo numa transação de desfazer (criação da prancha e inserção da vista), como o quantitativo do preventivo.
 */
export interface ResultadoColocarTabelaFerros {
  sheetId: Id;
  viewportId: Id;
  criouPrancha: boolean;
}

export function colocarTabelaFerrosNaPrancha(store: ProjectStore, sheetIdAtual?: Id | null): ResultadoColocarTabelaFerros {
  const atual = sheetIdAtual && sheetOf(store.project, sheetIdAtual) ? sheetIdAtual : projectSheets(store.project).at(-1)?.id;
  const criouPrancha = atual === undefined;
  const sheetId = atual ?? addSheetAction(store);
  const viewportId = addViewsAction(store, sheetId, [{ view: { kind: 'scheduleTable', table: 'ferros' }, scale: 100 }])[0] ?? '';
  return { sheetId, viewportId, criouPrancha };
}
