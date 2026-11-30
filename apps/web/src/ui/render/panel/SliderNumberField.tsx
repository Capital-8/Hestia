import { memo, useEffect, useState, type ReactElement } from 'react';

export interface SliderNumberFieldProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  precision?: number;
  unit?: string;
  disabled?: boolean;
  onLiveChange: (value: number) => void;
  onCommit: (value: number) => void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Controle sincronizado de deslizante + caixa numérica com preview instantâneo e commit ao soltar. */
export const SliderNumberField = memo(function SliderNumberField({
  id,
  label,
  value,
  min,
  max,
  step,
  precision = 2,
  unit,
  disabled = false,
  onLiveChange,
  onCommit,
}: SliderNumberFieldProps): ReactElement {
  // units-ok: texto canonico de controle input type="number"
  const [text, setText] = useState(() => value.toFixed(precision));

  useEffect(() => {
    // units-ok: texto canonico de controle input type="number"
    setText(value.toFixed(precision));
  }, [value, precision]);

  const commitText = (): void => {
    const parsed = Number(text.replace(',', '.'));
    if (!Number.isFinite(parsed)) {
      // units-ok: texto canonico de controle input type="number"
      setText(value.toFixed(precision));
      return;
    }
    const clamped = clamp(parsed, min, max);
    // units-ok: texto canonico de controle input type="number"
    setText(clamped.toFixed(precision));
    onCommit(clamped);
  };

  return (
    <div className="rp-row rp-snum">
      <div className="rp-snum-head">
        <label className="rp-label" htmlFor={id}>
          {label}
        </label>
        <div className="rp-snum-box">
          <input
            type="number"
            className="rp-snum-input"
            aria-label={label}
            min={min}
            max={max}
            step={step}
            value={text}
            disabled={disabled}
            onChange={(e) => {
              const raw = e.target.value;
              setText(raw);
              const parsed = Number(raw.replace(',', '.'));
              if (Number.isFinite(parsed)) onLiveChange(clamp(parsed, min, max));
            }}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
          />
          {unit ? <span className="rp-snum-unit">{unit}</span> : null}
        </div>
      </div>
      <input
        id={id}
        className="rp-slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={clamp(value, min, max)}
        disabled={disabled}
        onChange={(e) => {
          const v = clamp(Number(e.target.value), min, max);
          // units-ok: texto canonico de controle input type="number"
          setText(v.toFixed(precision));
          onLiveChange(v);
        }}
        onPointerUp={() => onCommit(clamp(value, min, max))}
        onKeyUp={() => onCommit(clamp(value, min, max))}
      />
    </div>
  );
});
