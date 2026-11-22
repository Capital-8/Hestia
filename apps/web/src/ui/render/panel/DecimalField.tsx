/**
 * Campo numérico decimal do painel Render (F2.7; `UI §7.2`).
 *
 * Mesma transação do `NumberField`: setas só geram prévia, `Enter`/saída confirmam uma vez e `Esc`
 * reverte. Fora da faixa vira erro abaixo do campo, **sem clamp**; aceita vírgula ou ponto.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createFieldTransaction, type FieldTransaction } from './commit.ts';
import { createFieldKeyController, type FieldKeyController } from './fieldKeys.ts';
import { decimalProblem, parseDecimal } from './limits.ts';
import { Frame } from './fields.tsx';

export interface DecimalFieldProps {
  id: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  hint?: string;
  scope?: 'project' | 'session';
  disabled?: boolean;
  disabledReason?: string;
  /** Valor já gravado fora do limite: marca `aria-invalid` mesmo antes de qualquer commit. */
  invalid?: boolean;
  validate?: (value: number) => string | null;
  onCommit: (value: number) => void;
  /** Setas: prévia contínua (sem undo); o commit continua sendo um só, ao sair do campo. */
  onPreview?: (value: number) => void;
  onReset?: () => void;
}

const decimalsOf = (n: number): number => {
  const text = String(n);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
};

export function DecimalField(props: DecimalFieldProps): ReactElement {
  const { id, label, value, min, max, step = 0.05, unit, hint, scope, disabled, disabledReason, invalid, validate, onCommit, onPreview, onReset } = props;
  const [text, setText] = useState(String(value));
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const latestCommit = useRef(onCommit);
  latestCommit.current = onCommit;
  const gesture = useRef<FieldTransaction<number> | null>(null);
  if (!gesture.current) gesture.current = createFieldTransaction<number>((next) => latestCommit.current(next));
  const keys = useRef<FieldKeyController | null>(null);
  if (!keys.current) keys.current = createFieldKeyController();
  useEffect(() => {
    if (!focused) setText(String(value));
  }, [value, focused]);

  const commit = (): void => {
    if (disabled) return;
    const result = decimalProblem(text, min, max, label, validate);
    if (result.value === null) return setError(result.error);
    gesture.current?.change(result.value);
    gesture.current?.end();
    setError(null);
  };

  const bump = (direction: 1 | -1): void => {
    if (disabled) return;
    const base = parseDecimal(text) ?? value;
    const decimals = Math.max(decimalsOf(step), decimalsOf(base));
    const next = Number((base + direction * step).toFixed(Math.min(decimals, 6)));
    if (min !== undefined && next < min) return;
    if (max !== undefined && next > max) return;
    const blocked = validate?.(next) ?? null;
    if (blocked) return setError(blocked);
    setError(null);
    setText(String(next));
    onPreview?.(next);
  };

  const detailId = `${id}-detalhe`;
  return (
    <Frame
      id={id}
      label={label}
      scope={scope}
      hint={hint}
      error={error}
      disabled={disabled}
      disabledReason={disabledReason}
      onReset={onReset}
    >
      <span className="rp-number">
        <input
          id={id}
          className="rp-input"
          value={text}
          inputMode="decimal"
          disabled={disabled}
          aria-invalid={error || invalid ? true : undefined}
          aria-describedby={error || hint ? detailId : undefined}
          onChange={(e) => {
            keys.current?.typed();
            setText(e.target.value);
            setError(null);
          }}
          onFocus={(e) => {
            setFocused(true);
            e.target.select();
          }}
          onBlur={() => {
            setFocused(false);
            if (keys.current?.blur() ?? true) commit();
          }}
          onKeyDown={(e) => {
            const intent = keys.current?.keyDown(e.key) ?? 'ignore';
            if (intent === 'commit') {
              e.preventDefault();
              commit();
              e.currentTarget.blur();
              return;
            }
            if (intent === 'cancel') {
              e.preventDefault();
              gesture.current?.cancel();
              setText(String(value));
              setError(null);
              e.currentTarget.blur();
              return;
            }
            if (intent === 'bump-up' || intent === 'bump-down') {
              e.preventDefault();
              bump(intent === 'bump-up' ? 1 : -1);
            }
          }}
        />
        {unit ? <span className="rp-unit">{unit}</span> : null}
      </span>
    </Frame>
  );
}
