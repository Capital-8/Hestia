/**
 * Matemática pura dos deslizadores numéricos do painel Render (W34; `UI §7.2`).
 *
 * O trilho usa `<input type="range">` nativo (teclado do navegador e `aria-valuenow`), mas o arrasto
 * sobre o número/rótulo é calculado aqui, sem DOM: 4 px por passo, Shift deixa o passo 10× mais fino
 * e Ctrl força passo inteiro. Nada arredonda para fora da faixa: todo valor é preso entre `min`/`max`
 * antes de virar prévia. Os testes usam valores literais e não dependem do componente React.
 */

/** Sensibilidade do arrasto horizontal: 4 px = um passo base (`Blender/Enscape`). */
export const DRAG_PIXELS_PER_STEP = 4;

/** Teto da prévia durante o arrasto (`~30/s`); o painel ainda coalesce no `createPreviewScheduler`. */
export const SLIDER_PREVIEW_MAX_PER_SECOND = 30;
export const SLIDER_PREVIEW_INTERVAL_MS = 1000 / SLIDER_PREVIEW_MAX_PER_SECOND;

/** Quantas casas decimais o texto do passo precisa para não perder precisão. */
export const MAX_SLIDER_DECIMALS = 6;

export interface DragModifiers {
  shift?: boolean;
  ctrl?: boolean;
}

const decimalsOf = (n: number): number => {
  const text = String(n);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
};

/** Arredonda só o ruído de ponto flutuante; nunca muda a faixa. */
export function roundSliderValue(value: number, decimals = MAX_SLIDER_DECIMALS): number {
  if (!Number.isFinite(value)) return value;
  // units-ok: arredondamento interno do controle deslizante adimensional
  return Number(value.toFixed(Math.min(Math.max(decimals, 0), MAX_SLIDER_DECIMALS)));
}

/** Valor dentro de `[min, max]` (limites ausentes não restringem). */
export function clampSliderValue(value: number, min?: number, max?: number): number {
  const lo = min ?? Number.NEGATIVE_INFINITY;
  const hi = max ?? Number.POSITIVE_INFINITY;
  return Math.min(hi, Math.max(lo, value));
}

/**
 * Passo efetivo do gesto: Ctrl = 1 (passo inteiro), Shift = base/10 (10× mais fino) e, em campos
 * inteiros, nunca abaixo de 1. Sem modificador, o passo do campo.
 */
export function effectiveSliderStep(step: number, mods: DragModifiers = {}, integer = false): number {
  if (mods.ctrl) return 1;
  const next = mods.shift ? step / 10 : step;
  if (!integer) return next;
  return Math.max(1, Math.round(next));
}

/** Encaixa no passo a partir de `min`, preservando o valor quando o passo é inválido. */
export function snapSliderValue(value: number, step: number, min = 0): number {
  if (!Number.isFinite(step) || step <= 0) return roundSliderValue(value);
  const base = Number.isFinite(min) ? min : 0;
  const snapped = base + Math.round((value - base) / step) * step;
  return roundSliderValue(snapped, Math.max(decimalsOf(step) + 2, 2));
}

/** Valor do arrasto horizontal: `dx` pixels a partir do valor inicial, já preso e encaixado. */
export function dragSliderValue(
  start: number,
  dx: number,
  step: number,
  options: { min?: number; max?: number; integer?: boolean; mods?: DragModifiers } = {},
): number {
  const effective = effectiveSliderStep(step, options.mods, options.integer);
  const delta = (dx / DRAG_PIXELS_PER_STEP) * effective;
  const raw = clampSliderValue(start + delta, options.min, options.max);
  return clampSliderValue(snapSliderValue(raw, effective, options.min ?? 0), options.min, options.max);
}

const SLIDER_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);

export function isSliderKey(key: string): boolean {
  return SLIDER_KEYS.has(key);
}

/**
 * Valor de uma tecla do trilho: setas = um passo, PageUp/PageDown = dez passos, Home/End = limites.
 * Devolve `null` para teclas que o campo deve ignorar (o navegador cuida do resto).
 */
export function keyboardSliderValue(
  value: number,
  key: string,
  options: { step: number; min?: number; max?: number; integer?: boolean },
): number | null {
  if (!isSliderKey(key)) return null;
  if (key === 'Home') return options.min ?? null;
  if (key === 'End') return options.max ?? null;
  const effective = options.integer ? Math.max(1, Math.round(options.step)) : options.step;
  const direction = key === 'ArrowUp' || key === 'ArrowRight' || key === 'PageUp' ? 1 : -1;
  const factor = key === 'PageUp' || key === 'PageDown' ? 10 : 1;
  const next = value + direction * effective * factor;
  return clampSliderValue(snapSliderValue(next, effective, options.min ?? 0), options.min, options.max);
}

/** Texto do número durante o gesto (sem `1.0000000000000002`). */
export function formatSliderValue(value: number): string {
  return String(roundSliderValue(value));
}

/** Duplo clique no rótulo restaura o padrão (`onReset`), sem selecionar o texto do rótulo. */
export function doubleClickReset(
  onReset?: () => void,
): ((event: { preventDefault: () => void }) => void) | undefined {
  if (!onReset) return undefined;
  return (event) => {
    event.preventDefault();
    onReset();
  };
}

export interface DragGestureOptions {
  start: number;
  step: number;
  min?: number;
  max?: number;
  integer?: boolean;
  /** Validação do campo (ex.: par largura×altura); valor recusado não vira prévia nem commit. */
  validate?: (value: number) => string | null;
  /** Prévia contínua, sem undo. */
  onPreview?: (value: number) => void;
  /** Um único commit ao soltar, com o último valor válido. */
  onCommit: (value: number) => void;
}

export interface DragGesture {
  /** Move `dx` px; devolve o valor aplicado (ou o último válido quando o novo é recusado). */
  move: (dx: number, mods?: DragModifiers) => number | null;
  /** Solta: devolve `true` quando havia um valor diferente do inicial e ele foi commitado. */
  end: () => boolean;
  /** Cancela: devolve a prévia ao valor inicial e não commita. */
  cancel: () => void;
  active: () => boolean;
  value: () => number | null;
}

/**
 * Gesto de arrasto de um campo: cada movimento chama `onPreview`; `end` chama `onCommit` **uma vez**
 * (e só quando o valor mudou). O componente React só traduz ponteiro para `dx`/modificadores.
 */
export function createDragGesture(options: DragGestureOptions): DragGesture {
  const { start, step, min, max, integer = false, validate, onPreview, onCommit } = options;
  let current: number | null = null;
  let moved = false;
  let active = true;

  const accepts = (value: number): boolean => {
    if (!Number.isFinite(value)) return false;
    if (min !== undefined && value < min) return false;
    if (max !== undefined && value > max) return false;
    return !validate?.(value);
  };

  return {
    move(dx, mods = {}) {
      if (!active) return current;
      const next = dragSliderValue(start, dx, step, { min, max, integer, mods });
      if (!accepts(next)) return current;
      if (next !== start) moved = true;
      current = next;
      onPreview?.(next);
      return next;
    },
    end() {
      if (!active) return false;
      active = false;
      if (!moved || current === null || current === start) return false;
      onCommit(current);
      return true;
    },
    cancel() {
      if (!active) return;
      active = false;
      if (moved && current !== null) onPreview?.(start);
    },
    active: () => active,
    value: () => current,
  };
}
