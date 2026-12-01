import type { ReactElement, ReactNode } from 'react';
import { Janela as JanelaKit } from '../kit/Janela.tsx';
import { Rodape } from '../kit/Rodape.tsx';
import { useFamilia } from './familiaStore.ts';

/**
 * Janela de diálogo do editor de famílias: a `Janela` do kit presa ao editor (`contida`), com a mesma pele dos diálogos do app.
 * `rodape` fica à ESQUERDA do rodapé padrão e o OK (i18n) é sempre o último à direita; `larga` usa o tamanho XG (senão G).
 * O corpo rola e a altura é limitada. Fecha por Esc, ✕ ou clique fora. Sem `id`, não lembra posição.
 */
export function Janela({ titulo, children, rodape, larga, id, aoOk }: { titulo: string; children: ReactNode; rodape?: ReactNode; larga?: boolean; id?: string; aoOk?: () => void }): ReactElement {
  const fechar = (): void => useFamilia.getState().set({ dialogo: null });
  return (
    <JanelaKit
      id={id}
      titulo={titulo}
      tamanho={larga ? 'XG' : 'G'}
      contida
      onFechar={fechar}
      rodape={<Rodape esquerda={rodape} onOk={aoOk ?? fechar} />}
    >
      {children}
    </JanelaKit>
  );
}
