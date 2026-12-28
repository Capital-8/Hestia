import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import type { Pt } from './projecao.ts';

/** Clique em controles sobre a vista não chega ao desenho. */
export const segurar = {
  onPointerDown: (e: ReactPointerEvent): void => e.stopPropagation(),
  onPointerUp: (e: ReactPointerEvent): void => e.stopPropagation(),
};

const BORDA = 4;

/** Centro de uma etiqueta de tamanho `lado` presa à vista de tamanho `vista`; longe da vista fica onde está. */
export function dentro(centro: number, lado: number, vista: number): number {
  if (centro < -lado || centro > vista + lado || vista < lado + 2 * BORDA) return centro;
  return Math.max(lado / 2 + BORDA, Math.min(vista - lado / 2 - BORDA, centro));
}

/** Etiqueta de medida: clicar abre o campo; Enter aplica e Esc desiste. */
export function Valor({ em, texto, inicial, aplicar, titulo }: { em: Pt; texto: string; inicial?: string; aplicar?: (digitado: string) => void; titulo?: string }): ReactElement {
  const [campo, setCampo] = useState<string | null>(null);
  const estilo = { left: em.x, top: em.y };
  const ref = useRef<HTMLElement | null>(null);
  // Perto da borda, a etiqueta encosta nela por dentro em vez de ser cortada.
  useLayoutEffect(() => {
    const el = ref.current;
    const camada = el?.parentElement;
    if (!el || !camada) return;
    el.style.left = `${dentro(em.x, el.offsetWidth, camada.clientWidth)}px`;
    el.style.top = `${dentro(em.y, el.offsetHeight, camada.clientHeight)}px`;
  });
  const guardar = (el: HTMLElement | null): void => {
    ref.current = el;
  };
  if (campo === null) {
    return (
      <button ref={guardar} type="button" className="sel-valor" style={estilo} title={titulo} disabled={!aplicar} {...segurar} onClick={() => setCampo(inicial ?? '')}>
        {texto}
      </button>
    );
  }
  return (
    <input
      ref={guardar}
      className="sel-valor sel-valor--campo"
      style={estilo}
      autoFocus
      value={campo}
      aria-label={titulo ?? texto}
      {...segurar}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setCampo(e.target.value)}
      onBlur={() => setCampo(null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          aplicar?.(campo);
          setCampo(null);
        } else if (e.key === 'Escape') setCampo(null);
      }}
    />
  );
}
