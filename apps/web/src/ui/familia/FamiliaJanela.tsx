import type { ReactElement, ReactNode } from 'react';
import { Janela as JanelaKit } from '../kit/Janela.tsx';
import { Rodape } from '../kit/Rodape.tsx';
import { useFamilia } from './familiaStore.ts';

/**
 * Janela de diálogo do editor de famílias: a `Janela` do kit presa ao editor (`contida`), com a mesma pele dos diálogos do app.
 * `rodape` fica à ESQUERDA do rodapé padrão (depois de Excluir, Duplicar e Novo, se pedidos) e a ação principal (OK, ou `rotuloOk`) é sempre
 * a última à direita; `larga` usa o tamanho XG (senão G).
 * O corpo rola e a altura é limitada. Fecha por Esc, ✕ ou clique fora. Sem `id`, não lembra posição.
 */
export interface FamiliaJanelaProps {
  titulo: string;
  children: ReactNode;
  rodape?: ReactNode;
  larga?: boolean;
  id?: string;
  /** Ação principal da direita (padrão: fechar). */
  aoOk?: () => void;
  /** Rótulo da ação principal (padrão: OK). */
  rotuloOk?: string;
  okDesabilitado?: boolean;
  /** Botões padrão da esquerda: Excluir, Duplicar, Novo (nesta ordem). */
  onExcluir?: () => void;
  onDuplicar?: () => void;
  onNovo?: () => void;
  /** Fechar por Esc, ✕ ou clique fora (padrão: só fecha o diálogo). */
  aoFechar?: () => void;
}

export function Janela({ titulo, children, rodape, larga, id, aoOk, rotuloOk, okDesabilitado, onExcluir, onDuplicar, onNovo, aoFechar }: FamiliaJanelaProps): ReactElement {
  const fechar = aoFechar ?? ((): void => useFamilia.getState().set({ dialogo: null }));
  return (
    <JanelaKit
      id={id}
      titulo={titulo}
      tamanho={larga ? 'XG' : 'G'}
      contida
      onFechar={fechar}
      rodape={<Rodape esquerda={rodape} onExcluir={onExcluir} onDuplicar={onDuplicar} onNovo={onNovo} onOk={aoOk ?? fechar} rotuloOk={rotuloOk} okDesabilitado={okDesabilitado} />}
    >
      {children}
    </JanelaKit>
  );
}
