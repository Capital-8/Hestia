import type { ReactElement, ReactNode } from 'react';

/** Dica discreta (explicação curta, faixa aceita). */
export function Dica({ children }: { children: ReactNode }): ReactElement {
  return <p className="kit-dica">{children}</p>;
}

export type NivelAviso = 'info' | 'aviso' | 'erro';

/** Aviso em bloco. `erro` anuncia-se para leitores de tela (`role="alert"`); os demais são `role="status"`. */
export function Aviso({ nivel = 'info', children }: { nivel?: NivelAviso; children: ReactNode }): ReactElement {
  return (
    <div className={`kit-aviso ${nivel}`} role={nivel === 'erro' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

/** Estado vazio de lista/tabela: mensagem central com ação opcional. */
export function Vazio({ children, acao }: { children: ReactNode; acao?: ReactNode }): ReactElement {
  return (
    <div className="kit-vazio">
      <p>{children}</p>
      {acao}
    </div>
  );
}
