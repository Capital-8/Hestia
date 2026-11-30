/**
 * Campo numérico decimal do painel Render (F2.7; `UI §7.2`), com deslizador e arrasto no rótulo (W34).
 *
 * Mesma transação do `NumberField`: setas só geram prévia, `Enter`/saída confirmam uma vez e `Esc`
 * reverte. Fora da faixa vira erro abaixo do campo, **sem clamp**; aceita vírgula ou ponto. O trilho
 * e o arrasto horizontal presos a `min`/`max` fazem prévia contínua e um único commit ao soltar.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { createFieldTransaction, type FieldTransaction } from './commit.ts';
import { createFieldKeyController, type FieldKeyController } from './fieldKeys.ts';
import { decimalProblem, parseDecimal } from './limits.ts';
import { Frame } from './Frame.tsx';
import { Slider, formatDragText, useNumberDrag } from './Slider.tsx';
import { doubleClickReset } from './slider.ts';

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
  /** `false` esconde o trilho, mas mantém o arrasto sobre número/rótulo. */
  slider?: boolean;
  validate?: (value: number) => string | null;
  onCommit: (value: number) => void;
  /** Setas/trilho/arrasto: prévia contínua (sem undo); o commit continua sendo um só ao soltar. */
  onPreview?: (value: number) => void;
  onReset?: () => void;
}

const decimalsOf = (n: number): number => {
  const text = String(n);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
};

export function DecimalField(props: DecimalFieldProps): ReactElement {
  const {
    id,
    label,
    value,
    min,
    max,
    step = 0.05,
    unit,
    hint,
    scope,
    disabled,
    disabledReason,
    invalid,
    slider = true,
    validate,
    onCommit,
    onPreview,
    onReset,
  } = props;
  const { t } = useT();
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
    // units-ok: arredondamento numerico de passo decimal
    const next = Number((base + direction * step).toFixed(Math.min(decimals, 6)));
    if (min !== undefined && next < min) return;
    if (max !== undefined && next > max) return;
    const blocked = validate?.(next) ?? null;
    if (blocked) return setError(blocked);
    setError(null);
    setText(String(next));
    onPreview?.(next);
  };

  const dragPreview = (next: number): void => {
    setText(formatDragText(next));
    setError(null);
    onPreview?.(next);
  };

  const dragCommit = (next: number): void => {
    setText(formatDragText(next));
    setError(null);
    latestCommit.current(next);
  };

  const drag = useNumberDrag({
    value: parseDecimal(text) ?? value,
    step,
    min,
    max,
    disabled,
    validate,
    onPreview: dragPreview,
    onCommit: dragCommit,
  });

  const hasRange = min !== undefined && max !== undefined;
  const showSlider = slider && hasRange;

  const labelProps = {
    ...drag,
    className: 'rp-drag-label',
    title: t('render.slider.dragHint'),
    onDoubleClick: doubleClickReset(onReset),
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
      labelProps={labelProps}
    >
      <span className="rp-number">
        <input
          {...drag}
          id={id}
          className="rp-input rp-number-input"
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
        {showSlider ? (
          <Slider
            id={`${id}-range`}
            label={label}
            value={value}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            validate={validate}
            hintId={error || hint ? detailId : undefined}
            onPreview={dragPreview}
            onCommit={dragCommit}
          />
        ) : null}
      </span>
    </Frame>
  );
}
