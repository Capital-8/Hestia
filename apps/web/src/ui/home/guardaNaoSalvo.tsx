import { useMemo, useState, type ReactElement } from 'react';
import { editor } from '../../editor/controller.ts';
import { NaoSalvoDialog } from './dialogos.tsx';

export interface GuardaNaoSalvo {
  temNaoSalvo: boolean;
  /** Faz a ação já ou, com projeto não salvo, só depois da resposta da pessoa. */
  comGuarda: (acao: () => void) => void;
  janela: (onRecuperar: () => void) => ReactElement | null;
}

/** Abrir outro projeto substitui a cópia de recuperação: com trabalho não salvo, a tela inicial pergunta antes. */
export function useGuardaNaoSalvo(): GuardaNaoSalvo {
  const temNaoSalvo = useMemo(() => editor.temProjetoNaoSalvo(), []);
  const [pendente, setPendente] = useState<{ acao: () => void } | null>(null);
  return {
    temNaoSalvo,
    comGuarda: (acao) => {
      if (temNaoSalvo) setPendente({ acao });
      else acao();
    },
    janela: (onRecuperar) =>
      pendente ? (
        <NaoSalvoDialog
          onFechar={() => setPendente(null)}
          onRecuperar={onRecuperar}
          onAbrirMesmoAssim={() => {
            setPendente(null);
            pendente.acao();
          }}
        />
      ) : null,
  };
}
