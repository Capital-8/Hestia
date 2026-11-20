import { create } from 'zustand';

/*
 * Faixa discreta "X excluída. Ctrl+Z desfaz" (ou "Desfazer" no botão). Exclusões dispensam janela de confirmação: o
 * item some na hora e esta faixa oferece a volta por 5 s (8 s para o que fica fora do histórico, como "Meus modelos").
 * Só uma faixa por vez: `mostrar` cancela a anterior.
 */

export interface EstadoAvisoDesfazer {
  texto: string | null;
  desfazer: (() => void) | null;
  mostrar: (texto: string, desfazer: () => void, ms?: number) => void;
  fechar: () => void;
}

let temporizador: ReturnType<typeof setTimeout> | null = null;

const cancelarTemporizador = (): void => {
  if (temporizador !== null) clearTimeout(temporizador);
  temporizador = null;
};

export const useAvisoDesfazer = create<EstadoAvisoDesfazer>((set) => ({
  texto: null,
  desfazer: null,
  mostrar: (texto, desfazer, ms = 5000) => {
    cancelarTemporizador();
    set({ texto, desfazer });
    temporizador = setTimeout(() => {
      temporizador = null;
      set({ texto: null, desfazer: null });
    }, ms);
  },
  fechar: () => {
    cancelarTemporizador();
    set({ texto: null, desfazer: null });
  },
}));
