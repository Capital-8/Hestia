import { useId, useRef, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../Icon.tsx';
import { proximoHabilitado } from './Segmentado.tsx';

export interface Aba {
  id: string;
  rotulo: string;
  icone?: string;
  desabilitada?: boolean;
}

export interface AbasProps {
  abas: readonly Aba[];
  ativa: string;
  onChange: (id: string) => void;
  /** Painel da aba ativa (`role="tabpanel"`). */
  children?: ReactNode;
  ariaLabel?: string;
}

/**
 * Tecla -> índice da próxima aba habilitada (Esquerda/Direita com volta, Home/End); `null` se a tecla não navega.
 * Pura, para teste.
 */
export function abaPorTecla(abas: readonly Aba[], ativa: string, tecla: string): number | null {
  const desab = abas.map((a) => !!a.desabilitada);
  const atual = abas.findIndex((a) => a.id === ativa);
  if (tecla === 'ArrowRight') return proximoHabilitado(desab, atual, 1);
  if (tecla === 'ArrowLeft') return proximoHabilitado(desab, atual, -1);
  if (tecla === 'Home') return proximoHabilitado(desab, -1, 1);
  if (tecla === 'End') return proximoHabilitado(desab, abas.length, -1);
  return null;
}

/** Abas (`role="tablist"`): setas, Home e End trocam de aba; só a ativa entra na ordem do Tab. */
export function Abas({ abas, ativa, onChange, children, ariaLabel }: AbasProps): ReactElement {
  const base = useId();
  const lista = useRef<HTMLDivElement>(null);
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>): void => {
    const j = abaPorTecla(abas, ativa, e.key);
    if (j === null) return;
    e.preventDefault();
    if (j < 0) return;
    onChange(abas[j]!.id);
    lista.current?.querySelectorAll<HTMLElement>('[role="tab"]')[j]?.focus();
  };
  return (
    <div className="kit-abas">
      <div ref={lista} className="kit-abas-lista" role="tablist" aria-label={ariaLabel} onKeyDown={aoTeclar}>
        {abas.map((a) => {
          const on = a.id === ativa;
          return (
            <button
              key={a.id}
              type="button"
              role="tab"
              id={`${base}-t-${a.id}`}
              aria-selected={on}
              aria-controls={`${base}-p`}
              tabIndex={on ? 0 : -1}
              disabled={a.desabilitada}
              className={`kit-aba${on ? ' on' : ''}`}
              onClick={() => onChange(a.id)}
            >
              {a.icone ? <Icon name={a.icone} size={14} /> : null}
              {a.rotulo}
            </button>
          );
        })}
      </div>
      {children !== undefined ? (
        <div className="kit-abas-painel" role="tabpanel" id={`${base}-p`} aria-labelledby={`${base}-t-${ativa}`}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
