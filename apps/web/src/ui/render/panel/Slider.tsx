/**
 * Deslizador do painel Render (W34): trilho nativo + arrasto horizontal sobre número/rótulo.
 *
 * O trilho é um `<input type="range">` (foco, teclado, `aria-valuenow`) estilizado pelo tema. O
 * número continua sendo o `input` de texto do campo. A prévia é contínua e o commit é **um só** ao
 * soltar (`useNumberDrag`/`createDragGesture`); teclado no trilho também commita ao soltar a tecla.
 */

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import { useT } from '../../../editor/i18n.ts';
import {
  clampSliderValue,
  createDragGesture,
  formatSliderValue,
  isSliderKey,
  keyboardSliderValue,
  type DragGesture,
} from './slider.ts';

export interface SliderProps {
  id: string;
  /** Rótulo do campo; o trilho ganha um nome acessível "Deslizador de {rótulo}". */
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  /** Campo inteiro: Home/End/PageUp/PageDown e o passo do trilho nunca descem abaixo de 1. */
  integer?: boolean;
  validate?: (value: number) => string | null;
  hintId?: string;
  onPreview?: (value: number) => void;
  onCommit: (value: number) => void;
}

/** Trilho acessível: arrastar/preview contínuos, commit único ao soltar ou ao soltar a tecla. */
export function Slider(props: SliderProps): ReactElement {
  const { id, label, value, min, max, step, disabled, integer, validate, hintId, onPreview, onCommit } = props;
  const { t } = useT();
  const [draft, setDraft] = useState(value);
  const dragging = useRef(false);
  const pending = useRef<number | null>(null);

  useEffect(() => {
    if (!dragging.current) {
      setDraft(value);
      pending.current = null;
    }
  }, [value]);

  const accepted = (next: number): boolean =>
    Number.isFinite(next) && next >= min && next <= max && !validate?.(next);

  const preview = (next: number): void => {
    if (!accepted(next)) return;
    setDraft(next);
    pending.current = next;
    onPreview?.(next);
  };

  const commitPending = (): void => {
    const next = pending.current;
    pending.current = null;
    if (next !== null && next !== value) onCommit(next);
  };

  return (
    <input
      id={id}
      type="range"
      className="rp-range rp-slider"
      min={min}
      max={max}
      step={integer ? Math.max(1, Math.round(step)) : step}
      value={clampSliderValue(draft, min, max)}
      disabled={disabled}
      aria-label={t('render.slider.label', { label })}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clampSliderValue(draft, min, max)}
      aria-describedby={hintId}
      onPointerDown={() => {
        dragging.current = true;
        pending.current = draft;
      }}
      onChange={(event) => preview(Number(event.target.value))}
      onPointerUp={() => {
        dragging.current = false;
        commitPending();
      }}
      onPointerCancel={() => {
        dragging.current = false;
        if (pending.current !== null) onPreview?.(value);
        pending.current = null;
        setDraft(value);
      }}
      onKeyDown={(event) => {
        const next = keyboardSliderValue(draft, event.key, { step, min, max, integer });
        if (next === null) return;
        event.preventDefault();
        preview(next);
      }}
      onKeyUp={(event) => {
        if (!isSliderKey(event.key)) return;
        event.preventDefault();
        commitPending();
      }}
      onBlur={() => {
        if (pending.current === null) return;
        dragging.current = false;
        commitPending();
      }}
    />
  );
}

export interface NumberDragOptions {
  /** Valor de partida do arrasto (normalmente o valor do projeto; texto editado vale se parsear). */
  value: number;
  step: number;
  min?: number;
  max?: number;
  integer?: boolean;
  disabled?: boolean;
  validate?: (value: number) => string | null;
  onPreview?: (value: number) => void;
  onCommit: (value: number) => void;
}

export interface NumberDragHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

/** Distância mínima para não confundir clique (foco/edição) com arrasto. */
const DRAG_START_PX = 3;

/**
 * Arrasto horizontal do número/rótulo (Blender/Enscape): Shift = 10× mais fino, Ctrl/Meta = passo
 * inteiro. Enquanto arrasta só há prévia; ao soltar, um único commit com o último valor válido.
 */
export function useNumberDrag(options: NumberDragOptions): NumberDragHandlers {
  const { value, step, min, max, integer, disabled, validate, onPreview, onCommit } = options;
  const gesture = useRef<DragGesture | null>(null);
  const startX = useRef(0);
  const moved = useRef(false);

  return {
    onPointerDown(event) {
      if (disabled || event.button !== 0) return;
      startX.current = event.clientX;
      moved.current = false;
      gesture.current = createDragGesture({ start: value, step, min, max, integer, validate, onPreview, onCommit });
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove(event) {
      const current = gesture.current;
      if (!current) return;
      const dx = event.clientX - startX.current;
      if (!moved.current && Math.abs(dx) < DRAG_START_PX) return;
      moved.current = true;
      event.preventDefault();
      current.move(dx, { shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey });
    },
    onPointerUp(event) {
      const current = gesture.current;
      if (!current) return;
      gesture.current = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      if (moved.current) current.end();
      else current.cancel();
    },
    onPointerCancel(event) {
      const current = gesture.current;
      if (!current) return;
      gesture.current = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      current.cancel();
    },
  };
}

/** Texto do número durante o arrasto (exportado para o campo compartilhar a formatação). */
export const formatDragText = formatSliderValue;
