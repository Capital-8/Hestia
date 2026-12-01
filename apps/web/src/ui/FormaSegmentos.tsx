import type { ReactElement, ReactNode } from 'react';

/** Uma forma do controle: o desenho em miniatura (planta da escada ou da rampa) e o rótulo curto. */
export interface FormaSegmento<T extends string> {
  value: T;
  label: string;
}

/** Miniaturas 24×24 (traço) das formas de escada e rampa, na planta. */
const DESENHO: Record<string, ReactNode> = {
  free: <path d="M3 19C7 5 11 19 21 5" />,
  straight: <path d="M4 4H20V20H4ZM4 9H20M4 14H20" />,
  lshape: <path d="M4 4H9V14H20V20H4Z" />,
  ushape: <path d="M4 4H9V14H15V4H20V20H4Z" />,
  winder: <path d="M12 20L4 6M12 20L8 4M12 20L16 4M12 20L20 6" />,
  spiral: <path d="M12 12A1 1 0 1 0 13 11A3 3 0 1 0 9 14A5 5 0 1 0 19 12A7 7 0 1 0 5 16" />,
};

/**
 * Seletor de forma em botões com ícone (controle segmentado, `.seg`): a forma ativa fica marcada. Usado nas barras das
 * ferramentas de escada e rampa, no lugar do campo oculto (a livre aparece primeiro, para ser achada).
 */
export function FormaSegmentos<T extends string>({ label, value, opcoes, onChange }: {
  label: string;
  value: T;
  opcoes: readonly FormaSegmento<T>[];
  onChange: (v: T) => void;
}): ReactElement {
  return (
    <div className="seg seg-forma" role="radiogroup" aria-label={label}>
      {opcoes.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.label}
          className={value === o.value ? 'on' : undefined}
          onClick={() => onChange(o.value)}
        >
          <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {DESENHO[o.value] ?? null}
          </svg>
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}
