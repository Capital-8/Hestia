import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import type { GridAction } from '../../editor/stampCellActions.ts';
import { useT } from '../../editor/i18n.ts';
import { vars } from '../kit/vars.ts';

export interface MenuExtra {
  key: string;
  label: string;
  disabled?: boolean;
  run: () => void;
}

interface Props {
  x: number;
  y: number;
  actions: readonly GridAction[];
  extras: readonly MenuExtra[];
  onPick: (action: GridAction) => void;
  onClose: () => void;
}

/** Menu do botão direito sobre o quadro. */
export function StampCellMenu({ x, y, actions, extras, onPick, onClose }: Props): ReactElement {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  // Encostado na borda, o menu volta para dentro da tela.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--x', `${Math.max(4, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`);
    el.style.setProperty('--y', `${Math.max(4, Math.min(y, window.innerHeight - el.offsetHeight - 8))}px`);
    el.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }, [x, y]);
  useEffect(() => {
    const out = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', out, true);
    return () => window.removeEventListener('pointerdown', out, true);
  }, [onClose]);
  return (
    <div ref={ref} className="pr29-menu" role="menu" aria-label={t('se31_actions')} style={vars({ '--x': `${x}px`, '--y': `${y}px` })} onContextMenu={(e) => e.preventDefault()}>
      {extras.map((m) => (
        <button key={m.key} type="button" role="menuitem" data-action={m.key} disabled={m.disabled} onClick={() => { m.run(); onClose(); }}>{m.label}</button>
      ))}
      {actions.map((a, i) => (
        <button key={a.key} type="button" role="menuitem" data-action={a.key} className={i === 0 || actions[i - 1]!.group !== a.group ? 'first' : undefined} disabled={a.disabled} onClick={() => { onPick(a); onClose(); }}>{t(a.label)}</button>
      ))}
    </div>
  );
}
