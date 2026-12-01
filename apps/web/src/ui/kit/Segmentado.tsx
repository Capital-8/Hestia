import { useRef, type KeyboardEvent, type ReactElement } from 'react';
import { Icon } from '../Icon.tsx';

export interface OpcaoSegmentada<V extends string = string> {
  valor: V;
  /** Texto do botão (obrigatório se não houver ícone). */
  rotulo?: string;
  icone?: string;
  /** Dica e nome acessível quando só há ícone. */
  titulo?: string;
  desabilitada?: boolean;
}

export interface SegmentadoProps<V extends string = string> {
  value: V;
  opcoes: readonly OpcaoSegmentada<V>[];
  onChange: (valor: V) => void;
  ariaLabel: string;
  disabled?: boolean;
}

/** Próximo índice habilitado ao navegar por setas (com volta ao início/fim); `-1` se não houver nenhum. */
export function proximoHabilitado(desabilitados: readonly boolean[], atual: number, passo: 1 | -1): number {
  const n = desabilitados.length;
  for (let i = 1; i <= n; i++) {
    const j = (((atual + passo * i) % n) + n) % n;
    if (!desabilitados[j]) return j;
  }
  return -1;
}

/** Botões segmentados (escolha única), com ícone e/ou rótulo. `role="radiogroup"`, setas movem a seleção. */
export function Segmentado<V extends string = string>({ value, opcoes, onChange, ariaLabel, disabled }: SegmentadoProps<V>): ReactElement {
  const raiz = useRef<HTMLDivElement>(null);
  const aoTeclar = (e: KeyboardEvent<HTMLDivElement>): void => {
    const passo = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!passo) return;
    const atual = opcoes.findIndex((o) => o.valor === value);
    const j = proximoHabilitado(opcoes.map((o) => !!o.desabilitada), atual, passo);
    if (j < 0) return;
    e.preventDefault();
    onChange(opcoes[j]!.valor);
    raiz.current?.querySelectorAll<HTMLElement>('[role="radio"]')[j]?.focus();
  };
  return (
    <div ref={raiz} className="kit-seg" role="radiogroup" aria-label={ariaLabel} onKeyDown={aoTeclar}>
      {opcoes.map((o) => {
        const on = o.valor === value;
        return (
          <button
            key={o.valor}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className={`kit-seg-op${on ? ' on' : ''}`}
            title={o.titulo ?? o.rotulo}
            aria-label={o.rotulo ? undefined : o.titulo}
            disabled={disabled || o.desabilitada}
            onClick={() => onChange(o.valor)}
          >
            {o.icone ? <Icon name={o.icone} size={16} /> : null}
            {o.rotulo}
          </button>
        );
      })}
    </div>
  );
}
