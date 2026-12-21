import { create } from 'zustand';

/** Estado de interface da janela "Resumo de aço" (fora do projeto e do Ctrl+Z). */
interface EstadoResumoAco {
  aberto: boolean;
}

export const useResumoAcoUi = create<EstadoResumoAco>(() => ({ aberto: false }));

export function abrirResumoAco(): void {
  useResumoAcoUi.setState({ aberto: true });
}

export function fecharResumoAco(): void {
  useResumoAcoUi.setState({ aberto: false });
}

export function alternarResumoAco(): void {
  useResumoAcoUi.setState((s) => ({ aberto: !s.aberto }));
}
