/**
 * Limites de execução de suplementos de script (docs/plugins/08 §2 e §7). O manifesto só PEDE; o host LIMITA ao teto e
 * nunca amplia. Tempos em milissegundos (ms), memória em mebibytes (MiB), lote em bytes.
 */

/** Limites efetivos de um suplemento de script. */
export interface ScriptLimits {
  /** Tempo máximo de UMA chamada ao script, em ms (o tempo esperando o host responder não conta). */
  timeoutMs: number;
  /** Memória máxima estimada do Worker, em MiB. */
  memoryMiB: number;
  /** Comandos por aplicação de lote (`model.apply`). */
  maxCommandsPerAction: number;
}

export const DEFAULT_SCRIPT_LIMITS: Readonly<ScriptLimits> = { timeoutMs: 2000, memoryMiB: 64, maxCommandsPerAction: 5000 };
export const MAX_SCRIPT_LIMITS: Readonly<ScriptLimits> = { timeoutMs: 30000, memoryMiB: 256, maxCommandsPerAction: 50000 };

/**
 * Tempo máximo de um handler de IMPORTAR ou EXPORTAR arquivo, em ms. É fixo do host e não depende de `limits.timeoutMs`:
 * essas operações mostram andamento e podem ser canceladas pelo usuário, e crescem com o tamanho do projeto.
 */
export const IO_HANDLER_TIMEOUT_MS = 10 * 60 * 1000;

/** Tamanho máximo de um lote de comandos: 8 MiB (em bytes, medido pelo JSON). */
export const MAX_BATCH_BYTES = 8 * 1024 * 1024;
/** Janela das falhas consecutivas, em ms. */
export const FAILURE_WINDOW_MS = 60000;
/** Falhas dentro da janela que levam o suplemento ao estado `failed`. */
export const MAX_FAILURES_IN_WINDOW = 3;

function clamp(v: unknown, def: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1) return def;
  return Math.min(Math.floor(v), max);
}

/** Resolve o pedido do manifesto: ausente ou inválido = padrão; acima do teto = teto. */
export function resolveLimits(requested?: Partial<ScriptLimits> | null): ScriptLimits {
  const d = DEFAULT_SCRIPT_LIMITS;
  const m = MAX_SCRIPT_LIMITS;
  return {
    timeoutMs: clamp(requested?.timeoutMs, d.timeoutMs, m.timeoutMs),
    memoryMiB: clamp(requested?.memoryMiB, d.memoryMiB, m.memoryMiB),
    maxCommandsPerAction: clamp(requested?.maxCommandsPerAction, d.maxCommandsPerAction, m.maxCommandsPerAction),
  };
}

/**
 * Tamanho aproximado, em bytes, de um valor clonável (JSON + binários). TypedArrays/ArrayBuffer contam por
 * `byteLength` (sem `JSON.stringify`, que transformaria um bloco de 8 MiB num objeto gigante); `Infinity` se o valor
 * não for serializável (ciclo, função, símbolo, BigInt).
 */
export function approxBytes(value: unknown): number {
  return estimateBytes(value, new Set<object>());
}

function estimateBytes(value: unknown, path: Set<object>): number {
  if (value === null || value === undefined) return 0;
  const t = typeof value;
  if (t === 'string') return (value as string).length * 2 + 2;
  if (t === 'number' || t === 'boolean') return 8;
  if (t === 'bigint' || t === 'function' || t === 'symbol') return Infinity;
  if (ArrayBuffer.isView(value)) {
    const v = value as ArrayBufferView;
    // O structured clone leva o ArrayBuffer inteiro por baixo de uma view.
    const bufferBytes = typeof (v.buffer as ArrayBuffer | undefined)?.byteLength === 'number' ? (v.buffer as ArrayBuffer).byteLength : v.byteLength;
    return Math.max(v.byteLength, bufferBytes) + 16;
  }
  const tag = Object.prototype.toString.call(value);
  if (tag === '[object ArrayBuffer]') return (value as ArrayBuffer).byteLength + 8;
  if (tag === '[object SharedArrayBuffer]') return ((value as { byteLength: number }).byteLength ?? 0) + 8;
  const obj = value as object;
  if (path.has(obj)) return Infinity;
  path.add(obj);
  try {
    if (Array.isArray(obj)) {
      let total = 8 + obj.length * 2;
      for (const item of obj) {
        total += estimateBytes(item, path);
        if (!Number.isFinite(total)) return Infinity;
      }
      return total;
    }
    if (tag === '[object Date]') return 24;
    let total = 4;
    for (const key of Object.keys(obj)) {
      total += key.length * 2 + 4;
      total += estimateBytes((obj as Record<string, unknown>)[key], path);
      if (!Number.isFinite(total)) return Infinity;
    }
    return total;
  } finally {
    path.delete(obj);
  }
}
