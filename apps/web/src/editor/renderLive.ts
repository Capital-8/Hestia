import { create } from 'zustand';

/**
 * Render ao vivo (princípio do Enscape): uma janela de apresentação sobre a cena atual, aberta pela aba Vista.
 * Store próprio para não entrar em `UiState` nem em `DialogKind` (não é modal e não bloqueia a edição).
 */
interface RenderLiveState {
  aberto: boolean;
  abrir: () => void;
  fechar: () => void;
}

export const useRenderLive = create<RenderLiveState>((set) => ({
  aberto: false,
  abrir: () => set({ aberto: true }),
  fechar: () => set({ aberto: false }),
}));
