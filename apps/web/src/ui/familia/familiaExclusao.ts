import { excluirPeca, removerPecaCaixaria } from '@hestia/model';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Exclusão de peça no editor, direto e sem confirmação: a peça sai no mesmo passo e a faixa oferece o Ctrl+Z por 5 s.
 * Devolve o motivo da recusa (ex.: id inexistente) ou `null`.
 */

export function excluirPecaDoEditor(id: string): string | null {
  const nome = useFamilia.getState().familia().pecas.find((p) => p.id === id)?.nome ?? '';
  // Peça gerada pela caixaria (`cx_*`): remove a decisão que a gera, senão a sincronização a recriaria.
  const geradaPelaCaixaria = id.startsWith('cx_') && useFamilia.getState().familia().caixaria !== undefined;
  const motivo = executarPeca('Excluir peça', (f) => (geradaPelaCaixaria ? removerPecaCaixaria(f, id) : excluirPeca(f, id)));
  if (motivo !== null) return motivo;
  useAvisoDesfazer.getState().mostrar(`Peça “${nome}” excluída. Ctrl+Z desfaz`, () => useFamilia.getState().desfazer());
  return null;
}
