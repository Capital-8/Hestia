/**
 * Medição derivada de `ResizeObserver` adiada para o próximo quadro. Alterar o layout sincronamente dentro do próprio
 * callback do observador (ex.: uma caixa do tamanho do conteúdo que esconde itens) faz o navegador acusar
 * "ResizeObserver loop completed with undelivered notifications", sobretudo no motor embutido do programa de mesa.
 * Vários pedidos no mesmo quadro são coalescidos; `cancelar` solta o quadro pendente ao desmontar.
 */
export interface MedicaoDiferida {
  /** Pede a medição para o próximo quadro (ou roda na hora quando não há `requestAnimationFrame`). */
  agendar(): void;
  /** Cancela uma medição ainda não executada. */
  cancelar(): void;
}

export function criarMedicaoDiferida(medir: () => void): MedicaoDiferida {
  let quadro: number | null = null;
  return {
    agendar(): void {
      if (quadro !== null) return;
      if (typeof requestAnimationFrame !== 'function') {
        medir();
        return;
      }
      quadro = requestAnimationFrame(() => {
        quadro = null;
        medir();
      });
    },
    cancelar(): void {
      if (quadro !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(quadro);
      quadro = null;
    },
  };
}
