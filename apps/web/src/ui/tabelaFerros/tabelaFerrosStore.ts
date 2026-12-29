import { create } from 'zustand';

/** Estado de interface do painel Tabela de ferros (fora do projeto e do Ctrl+Z). */
interface EstadoTabelaFerros {
  aberto: boolean;
}

export const useTabelaFerrosUi = create<EstadoTabelaFerros>(() => ({ aberto: false }));

export function abrirTabelaFerros(): void {
  useTabelaFerrosUi.setState({ aberto: true });
}

export function fecharTabelaFerros(): void {
  useTabelaFerrosUi.setState({ aberto: false });
}

export function alternarTabelaFerros(): void {
  useTabelaFerrosUi.setState((s) => ({ aberto: !s.aberto }));
}
