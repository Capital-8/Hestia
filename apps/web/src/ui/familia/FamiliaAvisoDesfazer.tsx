import type { ReactElement } from 'react';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';

/*
 * Faixa de aviso com o botão Desfazer. `flutuante` fixa a faixa sobre o editor (sem empurrar a tela); nas janelas de
 * diálogo ela entra no fluxo. `role="status"`: a faixa avisa sem interromper, não é um diálogo.
 */

export function FamiliaAvisoDesfazer({ flutuante = false }: { flutuante?: boolean }): ReactElement | null {
  const texto = useAvisoDesfazer((s) => s.texto);
  const desfazer = useAvisoDesfazer((s) => s.desfazer);
  if (texto === null) return null;
  const pressionarDesfazer = (): void => {
    const acao = useAvisoDesfazer.getState().desfazer;
    useAvisoDesfazer.getState().fechar();
    acao?.();
  };
  return (
    <div className={`fam-aviso-desfazer${flutuante ? ' flutuante' : ''}`} role="status">
      <span>{texto}</span>
      {desfazer !== null && <button type="button" className="fam-bt" onClick={pressionarDesfazer}>Desfazer</button>}
      <button type="button" className="fam-aviso-fechar" aria-label="Fechar aviso" onClick={() => useAvisoDesfazer.getState().fechar()}>✕</button>
    </div>
  );
}
