/**
 * Transações e envio contínuo do painel Render (F1.15; `UI §7.2`/`§7.12`).
 *
 * Duas regras convivem e **não** podem virar uma só:
 * - **um gesto = um comando = um undo**: enquanto o usuário digita, arrasta ou usa as setas, o valor
 *   fica só no rascunho (`change`); ao soltar/confirmar, `end` entrega **um** valor ao comando;
 * - **prévia contínua**: durante o gesto, o valor vai para a prévia com debounce de 80 ms e no máximo
 *   20 envios por segundo. A prévia nunca grava no projeto e é a sessão (F1.12) quem fala com o backend.
 *
 * O relógio e os temporizadores são injetáveis para o teste não depender de tempo real.
 */

/** Espera do debounce da prévia (`UI §7.12`: ~80 ms). */
export const PREVIEW_DEBOUNCE_MS = 80;
/** Teto de envios da prévia: 20 por segundo (`F1.15`; `UI §7.12`). */
export const PREVIEW_MAX_PER_SECOND = 20;

export interface TimerApi {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

const defaultTimers: TimerApi = {
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface PreviewScheduler<T> {
  /** Novo valor do gesto: coalescido e enviado no máximo a cada 50 ms (20/s). */
  push: (value: T) => void;
  /** Envia agora o valor pendente (fim do gesto). Não fura o limite de 20/s. */
  flush: () => void;
  /** Descarta o pendente (cancelar/desmontar). */
  cancel: () => void;
  /** Valor ainda não enviado (`undefined` = nada pendente). */
  pending: () => T | undefined;
}

/**
 * Agenda envios contínuos: cada `push` reinicia o debounce de 80 ms e o envio respeita o intervalo
 * mínimo de 50 ms. Um `push` mais novo sempre substitui o anterior (*latest-wins*).
 */
export function createPreviewScheduler<T>(emit: (value: T) => void, timers: Partial<TimerApi> = {}): PreviewScheduler<T> {
  const api: TimerApi = { ...defaultTimers, ...timers };
  const debounceMs = PREVIEW_DEBOUNCE_MS;
  const minIntervalMs = 1000 / PREVIEW_MAX_PER_SECOND;
  let handle: unknown = null;
  let has = false;
  let value: T | undefined;
  let lastEmit = Number.NEGATIVE_INFINITY;

  const clear = (): void => {
    if (handle !== null) {
      api.clearTimer(handle);
      handle = null;
    }
  };

  const fire = (): void => {
    if (!has) return;
    const wait = minIntervalMs - (api.now() - lastEmit);
    if (wait > 0) {
      clear();
      handle = api.setTimer(() => {
        handle = null;
        fire();
      }, wait);
      return;
    }
    has = false;
    const out = value as T;
    value = undefined;
    lastEmit = api.now();
    emit(out);
  };

  const schedule = (delay: number): void => {
    clear();
    handle = api.setTimer(() => {
      handle = null;
      fire();
    }, delay);
  };

  return {
    push(next) {
      value = next;
      has = true;
      schedule(debounceMs);
    },
    flush() {
      clear();
      fire();
    },
    cancel() {
      clear();
      has = false;
      value = undefined;
    },
    pending() {
      return has ? value : undefined;
    },
  };
}

export interface FieldTransaction<T> {
  /** Valor em edição; não grava nada. */
  change: (value: T) => void;
  /** Confirma **uma vez** o valor em edição; `false` quando não havia nada pendente. */
  end: () => boolean;
  /** Descarta o valor em edição (`Esc`). */
  cancel: () => void;
  /** Valor pendente, ou `null`. */
  pending: () => T | null;
}

/** Rascunho de um campo: várias mudanças, **um** commit ao confirmar. */
export function createFieldTransaction<T>(commit: (value: T) => void): FieldTransaction<T> {
  let pending: T | null = null;
  return {
    change(value) {
      pending = value;
    },
    end() {
      if (pending === null) return false;
      const value = pending;
      pending = null;
      commit(value);
      return true;
    },
    cancel() {
      pending = null;
    },
    pending() {
      return pending;
    },
  };
}
