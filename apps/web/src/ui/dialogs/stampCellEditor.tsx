import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { vars } from '../kit/vars.ts';

export type EditMove = 'none' | 'down' | 'next' | 'back';

interface Props {
  initial: string;
  frame: { left: number; top: number; width: number; height: number };
  placeholder?: string;
  onCommit: (text: string, move: EditMove) => void;
}

/** Caixa de texto sobre a célula: Enter grava e desce, Tab vai à vizinha, Shift+Enter quebra a linha. */
export function StampCellEditor({ initial, frame, placeholder, onCommit }: Props): ReactElement {
  const { t } = useT();
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const finish = (move: EditMove): void => {
    if (done.current) return;
    // Esc (ver EscGuard): sai sem gravar.
    if (ref.current?.dataset['cancelled']) return;
    done.current = true;
    onCommit(text, move);
  };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish('down'); }
    else if (e.key === 'Tab') { e.preventDefault(); finish(e.shiftKey ? 'back' : 'next'); }
  };
  const pct = (v: number): string => `${Math.round(v * 1e5) / 1e3}%`;
  return (
    <textarea
      ref={ref}
      className="pr29-celledit"
      data-cell-editor
      aria-label={t('se31_cell_text')}
      placeholder={placeholder}
      value={text}
      style={vars({ '--l': pct(frame.left), '--t': pct(frame.top), '--w': pct(frame.width), '--h': pct(frame.height) })}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={key}
      onBlur={() => finish('none')}
    />
  );
}
