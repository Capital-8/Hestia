import type { ReactElement } from 'react';
import './falhaNoPalco.css';

/** Erro do render por cima do palco, com o botão de tentar de novo. */
export function FalhaNoPalco({ mensagem, rotulo, onTentar }: { mensagem: string; rotulo: string; onTentar: () => void }): ReactElement {
  return (
    <div className="rv-falha" role="alert">
      <p>{mensagem}</p>
      <button type="button" className="rv-falha-botao" onClick={onTentar}>
        {rotulo}
      </button>
    </div>
  );
}
