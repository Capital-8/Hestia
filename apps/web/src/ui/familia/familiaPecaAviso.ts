import type { Familia } from '@hestia/model';
import { create } from 'zustand';
import { useFamilia } from './familiaStore.ts';

/*
 * Estado compartilhado das ações sobre peças: a última recusa (faixa vermelha no topo das propriedades). A exclusão não
 * passa mais por aqui: apaga direto e a faixa de desfazer cuida do aviso (familiaExclusao.ts).
 */

export interface EstadoAvisoPeca {
  erro: string | null;
  recusar: (motivo: string) => void;
  limpar: () => void;
}

export const useAvisoPeca = create<EstadoAvisoPeca>((set) => ({
  erro: null,
  recusar: (motivo) => set({ erro: motivo }),
  limpar: () => set({ erro: null }),
}));

/** Executa a receita no histórico e guarda a recusa para a faixa de aviso; devolve o motivo (ou `null`). */
export function executarPeca(rotulo: string, receita: (rascunho: Familia) => string | null): string | null {
  const motivo = useFamilia.getState().executar(rotulo, receita);
  if (motivo === null) useAvisoPeca.getState().limpar();
  else useAvisoPeca.getState().recusar(motivo);
  return motivo;
}
