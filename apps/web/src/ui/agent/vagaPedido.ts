/** O lugar do cartão dentro do painel: o aviso flutuante se encaixa ali, sem cobrir o texto nem o campo. */

import { create } from 'zustand';

export const useVagaPedido = create<{ readonly vaga: HTMLElement | null; readonly altura: number }>(() => ({
  vaga: null,
  altura: 0,
}));

export const definirVaga = (vaga: HTMLElement | null): void => useVagaPedido.setState({ vaga });
