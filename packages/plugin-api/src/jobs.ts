/**
 * Contrato de tarefas em segundo plano (`jobs.run`, docs/plugins/11 §Portas do runtime `script`).
 *
 * Diferente das portas comuns, um job NÃO ocupa a fila serial de `call`: depois de criado, o Worker e o host trocam
 * mensagens laterais `job.start`/`job.started`/`job.progress`/`job.result`/`job.cancel`. O host é quem manda no ciclo
 * (id, vaga na fila, timeout, cancelamento) e valida cada payload antes de aceitar.
 *
 * Este arquivo é só contrato/constantes/validação; a máquina de estados do app fica em
 * `apps/web/src/plugins/jobs.ts` (`JobManager`) e a ponte no Worker/`ScriptHost` é ligada na integração.
 */
import { approxBytes } from './limits.ts';
import type { CapabilityV2 } from './permissions.ts';

/** Capability que autoriza `ctx.jobs` (concedida pelo usuário, conferida a cada criação de job). */
export const CAP_JOBS_RUN = 'jobs.run' satisfies CapabilityV2;

// ---- limites ----

/** Tarefas ativas (na fila + rodando + cancelando) por suplemento. */
export const MAX_JOBS_PER_PLUGIN = 16;
/** Tarefas ativas no total (todos os suplementos). */
export const MAX_JOBS_GLOBAL = 64;
/** Tarefas rodando ao mesmo tempo por suplemento; o excedente entra na fila. */
export const MAX_CONCURRENT_JOBS_PER_PLUGIN = 2;
/** Tarefas rodando ao mesmo tempo no host; o excedente entra na fila. */
export const MAX_CONCURRENT_JOBS = 4;
/** Caracteres do nome da tarefa exibido na interface. */
export const MAX_JOB_NAME_CHARS = 80;
/** Caracteres da mensagem curta de progresso. */
export const MAX_PROGRESS_MESSAGE_CHARS = 160;
/** Bytes (JSON) de uma mensagem/patch de progresso. */
export const MAX_PROGRESS_BYTES = 2048;
/** Caracteres da mensagem de erro guardada no job. */
export const MAX_JOB_ERROR_CHARS = 500;
/** Bytes do resultado devolvido pelo job (`job.result.value`). */
export const MAX_JOB_RESULT_BYTES = 8 * 1024 * 1024;
/** Timeout padrão de um job (10 min). */
export const DEFAULT_JOB_TIMEOUT_MS = 10 * 60 * 1000;
/** Timeout máximo aceito (1 h); o pedido do manifesto/worker nunca amplia além disto. */
export const MAX_JOB_TIMEOUT_MS = 60 * 60 * 1000;
/** Timeout mínimo (1 s). */
export const MIN_JOB_TIMEOUT_MS = 1000;

/** Limites agrupados (nomes camelCase para consumo pela UI/integração). */
export const JOB_LIMITS = Object.freeze({
  maxJobsPerPlugin: MAX_JOBS_PER_PLUGIN,
  maxJobsGlobal: MAX_JOBS_GLOBAL,
  maxConcurrent: MAX_CONCURRENT_JOBS,
  maxConcurrentPerPlugin: MAX_CONCURRENT_JOBS_PER_PLUGIN,
  maxNameChars: MAX_JOB_NAME_CHARS,
  maxProgressMsgChars: MAX_PROGRESS_MESSAGE_CHARS,
  maxProgressBytes: MAX_PROGRESS_BYTES,
  maxErrorChars: MAX_JOB_ERROR_CHARS,
  maxResultBytes: MAX_JOB_RESULT_BYTES,
  defaultTimeoutMs: DEFAULT_JOB_TIMEOUT_MS,
  maxTimeoutMs: MAX_JOB_TIMEOUT_MS,
  minTimeoutMs: MIN_JOB_TIMEOUT_MS,
});

// ---- estados e progresso ----

export type JobState = 'queued' | 'running' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled';
export type JobTerminalState = Extract<JobState, 'succeeded' | 'failed' | 'cancelled'>;

/** Estados em que o job ainda não terminou. */
export const ACTIVE_JOB_STATES: readonly JobState[] = ['queued', 'running', 'cancelling'];
/** Estados finais (idempotentes para `finish`/`cancel`). */
export const TERMINAL_JOB_STATES: readonly JobTerminalState[] = ['succeeded', 'failed', 'cancelled'];

export function isTerminalJobState(state: JobState): state is JobTerminalState {
  return state === 'succeeded' || state === 'failed' || state === 'cancelled';
}

export function isActiveJobState(state: JobState): boolean {
  return state === 'queued' || state === 'running' || state === 'cancelling';
}

/** Progresso normalizado de um job: fração sempre em 0..1. */
export interface JobProgress {
  fraction: number;
  done?: number;
  total?: number;
  message?: string;
}

/** Atualização de progresso aceita do Worker (número = fração 0..1, ou objeto parcial). */
export interface JobProgressUpdate {
  fraction?: number;
  done?: number;
  total?: number;
  message?: string;
}

/** Registro imutável de um job (o que a UI e a integração enxergam). */
export interface JobRecord {
  id: string;
  pluginId: string;
  name: string;
  state: JobState;
  progress: JobProgress;
  /** Instante de criação (ms desde 1970). */
  createdAt: number;
  /** Instante em que ganhou vaga de execução (null enquanto na fila). */
  startedAt: number | null;
  /** Instante em que terminou (null enquanto ativo). */
  endedAt: number | null;
  /** Motivo de falha (curto), quando `state === 'failed'`. */
  error?: string;
  /** Resultado do job concluído, quando informado. */
  result?: unknown;
}

/** Foto estável para `useSyncExternalStore`: só muda de referência quando algo muda. */
export interface JobSnapshot {
  readonly jobs: readonly JobRecord[];
  /** Quantidade de jobs ativos (queued + running + cancelling). */
  readonly active: number;
  /** Contador crescente de publicações (útil para depuração). */
  readonly revision: number;
}

const clampUnit = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const PROGRESS_KEYS = new Set(['fraction', 'done', 'total', 'message']);

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function isFiniteNumber(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x);
}

/**
 * Normaliza e valida um payload de progresso (`number` ou objeto `{ fraction?, done?, total?, message? }`).
 * Fração fica em 0..1; `done`/`total` viram contagem inteira não negativa; sem `fraction`, deriva `done/total`.
 * A mensagem é cortada em `MAX_PROGRESS_MESSAGE_CHARS`. Devolve `null` se o payload for inválido.
 */
export function normalizeJobProgress(input: unknown): JobProgressUpdate | null {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return { fraction: clampUnit(input) };
  }
  if (!isObj(input)) return null;
  for (const k of Object.keys(input)) {
    if (!PROGRESS_KEYS.has(k)) return null;
  }
  if (approxBytes(input) > MAX_PROGRESS_BYTES) return null;
  const out: JobProgressUpdate = {};
  if (input.fraction !== undefined) {
    if (!isFiniteNumber(input.fraction)) return null;
    out.fraction = clampUnit(input.fraction);
  }
  if (input.done !== undefined) {
    if (!isFiniteNumber(input.done) || input.done < 0) return null;
    out.done = Math.floor(input.done);
  }
  if (input.total !== undefined) {
    if (!isFiniteNumber(input.total) || input.total < 0) return null;
    out.total = Math.floor(input.total);
  }
  if (input.message !== undefined) {
    if (typeof input.message !== 'string') return null;
    out.message = input.message.trim().slice(0, MAX_PROGRESS_MESSAGE_CHARS);
  }
  if (out.fraction === undefined && out.done !== undefined && out.total !== undefined && out.total > 0) {
    out.fraction = clampUnit(out.done / out.total);
  }
  return out;
}

/** Aplica um patch normalizado sobre o progresso anterior. */
export function mergeJobProgress(prev: JobProgress | undefined, update: JobProgressUpdate): JobProgress {
  const next: JobProgress = {
    fraction: update.fraction ?? prev?.fraction ?? 0,
  };
  const done = update.done ?? prev?.done;
  const total = update.total ?? prev?.total;
  if (done !== undefined) next.done = done;
  if (total !== undefined) next.total = total;
  if (update.message !== undefined && update.message.length > 0) next.message = update.message;
  else if (prev?.message !== undefined) next.message = prev.message;
  return next;
}

/** Nome curto e seguro para exibição (nunca vazio). */
export function sanitizeJobName(value: unknown): string {
  let s = '';
  if (typeof value === 'string') s = value.trim().replace(/\s+/g, ' ');
  else if (isFiniteNumber(value)) s = String(value);
  return (s || 'Tarefa').slice(0, MAX_JOB_NAME_CHARS);
}

function stripControlChars(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out += code < 32 || code === 127 ? ' ' : text.charAt(i);
  }
  return out;
}

/** Mensagem curta de progresso (corta e remove controle básico). */
export function sanitizeJobMessage(value: unknown): string {
  return typeof value === 'string' ? stripControlChars(value).trim().slice(0, MAX_PROGRESS_MESSAGE_CHARS) : '';
}

/** Mensagem de erro legível e limitada; nunca lança (nem para objetos com getter quebrado). */
export function sanitizeJobError(value: unknown): string {
  let text = '';
  try {
    if (value instanceof Error) text = value.message || value.name;
    else if (typeof value === 'string') text = value;
    else if (typeof value === 'number' || typeof value === 'boolean') text = String(value);
    else if (value !== null && value !== undefined) text = String(value);
  } catch {
    text = '';
  }
  text = stripControlChars(text).trim().slice(0, MAX_JOB_ERROR_CHARS);
  return text || 'falha na tarefa';
}

/** Resolve o timeout pedido: inválido = padrão; fora da faixa = mínimo/máximo. */
export function clampJobTimeout(requested?: unknown): number {
  if (!isFiniteNumber(requested) || requested <= 0) return DEFAULT_JOB_TIMEOUT_MS;
  return Math.min(MAX_JOB_TIMEOUT_MS, Math.max(MIN_JOB_TIMEOUT_MS, Math.floor(requested)));
}

// ---- contrato do Worker (`ctx.jobs`) ----

/** Reporta progresso: `progress(0.5)`, `progress(0.5, 'mensagem')` ou `progress({ done, total, message })`. */
export type JobProgressReporter = (progress: number | JobProgressUpdate, message?: string) => void;

/** Trabalho em segundo plano registrado pelo script. */
export interface JobSpec<Result = unknown> {
  /** Nome curto exibido na barra de status/popover. */
  name: string;
  /** Executa fora da fila de `call`; deve cooperar com `signal` (AbortSignal) e reportar progresso. */
  run(signal: AbortSignal, progress: JobProgressReporter): Promise<Result> | Result;
}

/** Retorno de `ctx.jobs.run`: id do job no host e promessa que resolve/rejeita quando o job termina. */
export interface JobHandle<Result = unknown> {
  id: string;
  done: Promise<Result>;
}

/** Porta `ctx.jobs` disponível quando `jobs.run` foi concedido. */
export interface JobsContext {
  run<Result = unknown>(spec: JobSpec<Result>): Promise<JobHandle<Result>>;
}

// ---- mensagens laterais Worker ↔ host (fora da fila de `call`) ----

/** Worker -> host: pede a criação de um job (o host responde `job.started` com o id ou o erro). */
export interface JobStartMessage {
  t: 'job.start';
  /** Correlaciona o pedido com a resposta `job.started`. */
  reqId: number;
  name: string;
  timeoutMs?: number;
}

/** Host -> Worker: job criado (e com vaga) ou recusado (limite/permissão). */
export interface JobStartedMessage {
  t: 'job.started';
  reqId: number;
  ok: boolean;
  id?: string;
  error?: string;
}

/** Worker -> host: progresso (fora da fila serial de `call`). */
export interface JobProgressMessage {
  t: 'job.progress';
  id: string;
  progress: JobProgressUpdate | number;
}

/** Worker -> host: resultado final (ok=true com value; ok=false com error). */
export interface JobResultMessage {
  t: 'job.result';
  id: string;
  ok: boolean;
  value?: unknown;
  error?: string;
}

/** Host -> Worker: pede cancelamento (o Worker aborta o `signal` do job). */
export interface JobCancelMessage {
  t: 'job.cancel';
  id: string;
}

export type JobWorkerToHost = JobStartMessage | JobProgressMessage | JobResultMessage;
export type JobHostToWorker = JobStartedMessage | JobCancelMessage;
export type JobLateralMessage = JobWorkerToHost | JobHostToWorker;

const isJobId = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= 64;
const isReqId = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const hasUnknownKeys = (o: Record<string, unknown>, allowed: readonly string[]): string | null => {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) return k;
  return null;
};

/** Valida só o payload de progresso (usado antes de aceitar `updateProgress`/`job.progress`). */
export function validateJobProgressPayload(progress: unknown): string | null {
  if (typeof progress === 'number') return Number.isFinite(progress) ? null : 'progresso precisa ser número finito';
  if (!isObj(progress)) return 'progresso precisa ser número ou objeto';
  const extra = hasUnknownKeys(progress, ['fraction', 'done', 'total', 'message']);
  if (extra) return `campo desconhecido em progresso: ${extra}`;
  if (approxBytes(progress) > MAX_PROGRESS_BYTES) return `progresso acima de ${MAX_PROGRESS_BYTES} bytes`;
  if (progress.fraction !== undefined && !isFiniteNumber(progress.fraction)) return 'fraction precisa ser número finito';
  if (progress.done !== undefined && (!isFiniteNumber(progress.done) || progress.done < 0)) return 'done precisa ser número >= 0';
  if (progress.total !== undefined && (!isFiniteNumber(progress.total) || progress.total < 0)) return 'total precisa ser número >= 0';
  if (progress.message !== undefined && typeof progress.message !== 'string') return 'message precisa ser texto';
  if (typeof progress.message === 'string' && progress.message.length > MAX_PROGRESS_MESSAGE_CHARS * 4) {
    return `message longa demais (máximo ${MAX_PROGRESS_MESSAGE_CHARS} caracteres)`;
  }
  return null;
}

/** Valida uma mensagem lateral `job.*` (Worker -> host ou host -> Worker). Devolve o problema ou `null`. */
export function validateJobMessage(m: unknown): string | null {
  if (!isObj(m) || typeof m.t !== 'string') return 'mensagem de job precisa ser objeto com "t"';
  switch (m.t) {
    case 'job.start': {
      const extra = hasUnknownKeys(m, ['t', 'reqId', 'name', 'timeoutMs']);
      if (extra) return `campo desconhecido: ${extra}`;
      if (!isReqId(m.reqId)) return '"reqId" precisa ser inteiro >= 0';
      if (typeof m.name !== 'string' || m.name.trim().length === 0) return '"name" obrigatório';
      if (m.name.length > MAX_JOB_NAME_CHARS) return `"name" acima de ${MAX_JOB_NAME_CHARS} caracteres`;
      if (m.timeoutMs !== undefined && (!isFiniteNumber(m.timeoutMs) || m.timeoutMs <= 0)) return '"timeoutMs" inválido';
      return null;
    }
    case 'job.started': {
      const extra = hasUnknownKeys(m, ['t', 'reqId', 'ok', 'id', 'error']);
      if (extra) return `campo desconhecido: ${extra}`;
      if (!isReqId(m.reqId)) return '"reqId" precisa ser inteiro >= 0';
      if (typeof m.ok !== 'boolean') return '"ok" precisa ser booleano';
      if (m.ok) {
        if (!isJobId(m.id)) return '"id" inválido';
      } else if (m.error !== undefined && (typeof m.error !== 'string' || m.error.length > MAX_JOB_ERROR_CHARS)) {
        return '"error" inválido';
      }
      return null;
    }
    case 'job.progress': {
      const extra = hasUnknownKeys(m, ['t', 'id', 'progress']);
      if (extra) return `campo desconhecido: ${extra}`;
      if (!isJobId(m.id)) return '"id" inválido';
      if (approxBytes(m) > MAX_PROGRESS_BYTES) return `mensagem de progresso acima de ${MAX_PROGRESS_BYTES} bytes`;
      return validateJobProgressPayload(m.progress);
    }
    case 'job.result': {
      const extra = hasUnknownKeys(m, ['t', 'id', 'ok', 'value', 'error']);
      if (extra) return `campo desconhecido: ${extra}`;
      if (!isJobId(m.id)) return '"id" inválido';
      if (typeof m.ok !== 'boolean') return '"ok" precisa ser booleano';
      if (m.error !== undefined && (typeof m.error !== 'string' || m.error.length > MAX_JOB_ERROR_CHARS)) {
        return '"error" inválido';
      }
      if (m.ok && m.value !== undefined) {
        if (approxBytes(m.value) > MAX_JOB_RESULT_BYTES) return `resultado acima de ${MAX_JOB_RESULT_BYTES} bytes`;
      }
      return null;
    }
    case 'job.cancel': {
      const extra = hasUnknownKeys(m, ['t', 'id']);
      if (extra) return `campo desconhecido: ${extra}`;
      return isJobId(m.id) ? null : '"id" inválido';
    }
    default:
      return `tipo de mensagem de job desconhecido: ${m.t.slice(0, 40)}`;
  }
}

/** É uma mensagem lateral de job? (para o despacho do Worker/host antes das mensagens comuns). */
export function isJobLateralMessage(m: unknown): m is JobLateralMessage {
  return isObj(m) && typeof m.t === 'string' && m.t.startsWith('job.');
}
