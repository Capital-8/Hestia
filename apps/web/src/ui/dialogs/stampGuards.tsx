import { useEffect, useRef } from 'react';

/**
 * Esc antes da janela: cancela o que estiver aberto por cima (medida, texto da célula, menu, área do quadro) em vez de
 * fechar o editor. Precisa estar DENTRO da janela, para registrar o ouvinte antes do dela.
 */
export function EscGuard({ onEscape }: { onEscape: () => boolean }): null {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    const h = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !ref.current()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);
  return null;
}
