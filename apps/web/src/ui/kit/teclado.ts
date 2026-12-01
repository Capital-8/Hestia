/**
 * Decisão de teclado da `Janela` (pura, testável sem DOM): Esc fecha, Ctrl/Cmd+Enter envia, Tab fica preso dentro da moldura.
 * A `Janela` só traduz o evento do navegador para estes dados e executa a ação devolvida.
 */

export interface TeclaJanela {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export interface ContextoTecla {
  /** O alvo do evento é um `<select>` (Esc e Ctrl+Enter pertencem à lista aberta). */
  emSelect: boolean;
  /** Trap de foco ligado (`trapFocus`). */
  gerenciar: boolean;
  /** A janela tem `onSubmit`. */
  temSubmit: boolean;
  /** Quantos elementos focáveis visíveis há dentro da janela. */
  nItens: number;
  /** O foco atual está dentro da janela. */
  focoDentro: boolean;
  focoNoPrimeiro: boolean;
  focoNoUltimo: boolean;
}

export type AcaoTecla = 'fechar' | 'submeter' | 'focar-primeiro' | 'focar-ultimo' | null;

/** O que fazer com a tecla; `null` = deixar passar. */
export function decidirTecla(e: TeclaJanela, c: ContextoTecla): AcaoTecla {
  if (e.key === 'Escape') return c.emSelect ? null : 'fechar';
  if (!c.gerenciar) return null;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') return c.temSubmit && !c.emSelect ? 'submeter' : null;
  if (e.key === 'Tab' && c.nItens > 0) {
    if (!c.focoDentro) return e.shiftKey ? 'focar-ultimo' : 'focar-primeiro';
    if (e.shiftKey && c.focoNoPrimeiro) return 'focar-ultimo';
    if (!e.shiftKey && c.focoNoUltimo) return 'focar-primeiro';
  }
  return null;
}
