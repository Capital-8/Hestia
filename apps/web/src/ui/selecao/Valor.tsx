import { useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import type { Pt } from './projecao.ts';

/** Clique em controles sobre a vista não chega ao desenho. */
export const segurar = {
  onPointerDown: (e: ReactPointerEvent): void => e.stopPropagation(),
  onPointerUp: (e: ReactPointerEvent): void => e.stopPropagation(),
};

/** Etiqueta de medida: clicar abre o campo; Enter aplica e Esc desiste. */
export function Valor({ em, texto, inicial, aplicar, titulo }: { em: Pt; texto: string; inicial?: string; aplicar?: (digitado: string) => void; titulo?: string }): ReactElement {
  const [campo, setCampo] = useState<string | null>(null);
  const estilo = { left: em.x, top: em.y };
  if (campo === null) {
    return (
      <button type="button" className="sel-valor" style={estilo} title={titulo} disabled={!aplicar} {...segurar} onClick={() => setCampo(inicial ?? '')}>
        {texto}
      </button>
    );
  }
  return (
    <input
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
