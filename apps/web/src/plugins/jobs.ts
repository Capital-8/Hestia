/* eslint-disable max-lines -- máquina de estados completa (fila, timeout, progresso, snapshot, registro global) num módulo puro. */
/**
 * Gerenciador de tarefas em segundo plano (`jobs.run`, docs/plugins/11): estado, fila, progresso, timeout e
 * cancelamento. É PURO em relação ao ambiente: sem React, sem Worker, sem DOM. A integração injeta
 * `sendCancel(pluginId, jobId)` (e opcionalmente `sendStart(pluginId, jobId, name)`) para falar com o Worker; a UI lê
 * por `subscribe`/`snapshot` (compatível com `useSyncExternalStore`, snapshot estável).
 *
 * Nenhum método público lança: erros de callback/assinante viram log e o app segue.
 */
import {
  DEFAULT_JOB_TIMEOUT_MS,
  MAX_CONCURRENT_JOBS,
  MAX_CONCURRENT_JOBS_PER_PLUGIN,
  MAX_JOB_TIMEOUT_MS,
  MAX_JOBS_GLOBAL,
  MAX_JOBS_PER_PLUGIN,
  clampJobTimeout,
  isActiveJobState,
  isTerminalJobState,
  mergeJobProgress,
  normalizeJobProgress,
  sanitizeJobError,
  sanitizeJobName,
  type JobProgress,
  type JobRecord,
  type JobSnapshot,
  type JobState,
  type JobTerminalState,
} from '@hestia/plugin-api/src/jobs.ts';

/** Intervalo mínimo entre publicações de progresso (ms); atualizações no meio são coalescidas. */
export const PROGRESS_THROTTLE_MS = 50;
/** Histórico máximo de jobs concluídos guardados por suplemento (os mais antigos saem). */
export const MAX_COMPLETED_JOBS_PER_PLUGIN = 20;

export interface JobManagerOptions {
  /** Envia `job.cancel` ao Worker do plugin (running/queued). Chamado também no timeout. */
  sendCancel?: (pluginId: string, jobId: string) => void;
  /** Avisa o Worker que o job ganhou vaga e pode executar (`job.started` com id). */
  sendStart?: (pluginId: string, jobId: string, name: string) => void;
  /** Relógio em ms (injetável para teste). */
  now?: () => number;
  /** Sobrescreve o intervalo de coalescência (testes; 0 desliga o atraso). */
  progressIntervalMs?: number;
  /** Tetos opcionais (testes); nunca acima dos limites do contrato. */
  maxJobsPerPlugin?: number;
  maxJobsGlobal?: number;
  maxConcurrent?: number;
  maxConcurrentPerPlugin?: number;
  /** Log curto (nível + texto); nunca recebe dados do modelo. */
  log?: (level: 'warn' | 'error', text: string) => void;
}

export type CreateJobResult =
  | { ok: true; job: JobRecord }
  | { ok: false; error: string };

interface InternalJob {
  id: string;
  pluginId: string;
  name: string;
  state: JobState;
  progress: JobProgress;
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  error?: string;
  result?: unknown;
  timeoutMs: number;
  timer: ReturnType<typeof setTimeout> | null;
  /** Chamado quando o job ganha vaga e entra em execução (gancho por job, sem corrida entre jobs). */
  onStarted?: (jobId: string) => void;
}

const EMPTY_SNAPSHOT: JobSnapshot = Object.freeze({ jobs: Object.freeze([]), active: 0, revision: 0 });

function positiveInt(v: unknown, def: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1) return def;
  return Math.min(max, Math.max(1, Math.floor(v)));
}

function snapshotRecord(j: InternalJob): JobRecord {
  const progress: JobProgress = Object.freeze({ ...j.progress });
  const rec: JobRecord = {
    id: j.id,
    pluginId: j.pluginId,
    name: j.name,
    state: j.state,
    progress,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    ...(j.error !== undefined ? { error: j.error } : {}),
    ...(j.result !== undefined ? { result: j.result } : {}),
  };
  return Object.freeze(rec);
}

export class JobManager {
  private readonly jobs = new Map<string, InternalJob>();
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly sendCancel?: (pluginId: string, jobId: string) => void;
  private readonly sendStart?: (pluginId: string, jobId: string, name: string) => void;
  private readonly log?: (level: 'warn' | 'error', text: string) => void;
  private readonly progressIntervalMs: number;
  private readonly maxJobsPerPlugin: number;
  private readonly maxJobsGlobal: number;
  private readonly maxConcurrent: number;
  private readonly maxConcurrentPerPlugin: number;
  private nextId = 1;
  private revision = 0;
  private currentSnapshot: JobSnapshot = EMPTY_SNAPSHOT;
  private progressTimer: ReturnType<typeof setTimeout> | null = null;
  private dirtyProgress = false;
  private lastProgressEmit = Number.NEGATIVE_INFINITY;

  constructor(options: JobManagerOptions = {}) {
    const o = options ?? {};
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.sendCancel = typeof o.sendCancel === 'function' ? o.sendCancel : undefined;
    this.sendStart = typeof o.sendStart === 'function' ? o.sendStart : undefined;
    this.log = typeof o.log === 'function' ? o.log : undefined;
    this.progressIntervalMs =
      typeof o.progressIntervalMs === 'number' && Number.isFinite(o.progressIntervalMs) && o.progressIntervalMs >= 0
        ? Math.min(1000, o.progressIntervalMs)
        : PROGRESS_THROTTLE_MS;
    this.maxJobsPerPlugin = positiveInt(o.maxJobsPerPlugin, MAX_JOBS_PER_PLUGIN, MAX_JOBS_PER_PLUGIN);
    this.maxJobsGlobal = positiveInt(o.maxJobsGlobal, MAX_JOBS_GLOBAL, MAX_JOBS_GLOBAL);
    this.maxConcurrent = positiveInt(o.maxConcurrent, MAX_CONCURRENT_JOBS, MAX_CONCURRENT_JOBS);
    this.maxConcurrentPerPlugin = positiveInt(
      o.maxConcurrentPerPlugin,
      MAX_CONCURRENT_JOBS_PER_PLUGIN,
      MAX_CONCURRENT_JOBS_PER_PLUGIN,
    );
  }

  // ---- observação (useSyncExternalStore) ----

  subscribe = (listener: () => void): (() => void) => {
    try {
      if (typeof listener !== 'function') return () => undefined;
      this.listeners.add(listener);
      return () => {
        try {
          this.listeners.delete(listener);
        } catch {
          /* ignora */
        }
      };
    } catch {
      return () => undefined;
    }
  };

  /** Foto imutável e ESTÁVEL: a mesma referência enquanto nada mudar. */
  snapshot = (): JobSnapshot => this.currentSnapshot;

  /** Lista (cópia imutável do snapshot), opcionalmente só de um suplemento. */
  list(pluginId?: string): readonly JobRecord[] {
    try {
      const jobs = this.currentSnapshot.jobs;
      if (pluginId === undefined) return jobs;
      return Object.freeze(jobs.filter((j) => j.pluginId === pluginId));
    } catch {
      return EMPTY_SNAPSHOT.jobs;
    }
  }

  /** Registro atual de um job (ou null). */
  get(jobId: string): JobRecord | null {
    try {
      return this.currentSnapshot.jobs.find((j) => j.id === jobId) ?? null;
    } catch {
      return null;
    }
  }

  // ---- ciclo de vida ----

  /**
   * Cria e enfileira um job. Se houver vaga (global e por plugin), já entra em `running` e `sendStart` é chamado.
   * Devolve `{ ok: false, error }` nos limites/inválidos; nunca lança.
   */
  create(pluginId: string, name: string, opts?: { timeoutMs?: number; onStarted?: (jobId: string) => void }): CreateJobResult {
    try {
      const pid = typeof pluginId === 'string' ? pluginId.trim().slice(0, 120) : '';
      if (!pid) return { ok: false, error: 'plugin inválido' };
      let activePlugin = 0;
      let activeGlobal = 0;
      for (const j of this.jobs.values()) {
        if (!isActiveJobState(j.state)) continue;
        activeGlobal++;
        if (j.pluginId === pid) activePlugin++;
      }
      if (activePlugin >= this.maxJobsPerPlugin) {
        return { ok: false, error: `limite de ${this.maxJobsPerPlugin} tarefa(s) ativa(s) do suplemento` };
      }
      if (activeGlobal >= this.maxJobsGlobal) {
        return { ok: false, error: `limite de ${this.maxJobsGlobal} tarefa(s) ativa(s)` };
      }
      const id = this.nextId++;
      const jobId = `j${id}`;
      const timeoutMs = clampJobTimeout(opts?.timeoutMs);
      const rec: InternalJob = {
        id: jobId,
        pluginId: pid,
        name: sanitizeJobName(name),
        state: 'queued',
        progress: { fraction: 0 },
        createdAt: this.now(),
        startedAt: null,
        endedAt: null,
        timeoutMs,
        timer: null,
        ...(typeof opts?.onStarted === 'function' ? { onStarted: opts.onStarted } : {}),
      };
      this.jobs.set(jobId, rec);
      this.pruneCompleted(pid);
      const started: InternalJob[] = [];
      this.pump(started);
      this.publish();
      this.notifyStarted(started);
      return { ok: true, job: this.get(jobId) ?? snapshotRecord(rec) };
    } catch (e) {
      this.logSafe('error', `falha ao criar job: ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false, error: 'falha ao criar tarefa' };
    }
  }

  /** Atualiza o progresso de um job em execução (normaliza, limita e coalesce publicações). */
  updateProgress(jobId: string, input: unknown): boolean {
    try {
      if (typeof jobId !== 'string') return false;
      const j = this.jobs.get(jobId);
      if (!j || j.state !== 'running') return false;
      const patch = normalizeJobProgress(input);
      if (!patch) return false;
      j.progress = mergeJobProgress(j.progress, patch);
      this.dirtyProgress = true;
      const t = this.now();
      const interval = this.progressIntervalMs;
      if (interval <= 0 || t - this.lastProgressEmit >= interval) {
        this.lastProgressEmit = t;
        this.publish();
      } else if (this.progressTimer === null) {
        const wait = Math.max(1, interval - (t - this.lastProgressEmit));
        try {
          this.progressTimer = setTimeout(() => {
            this.progressTimer = null;
            try {
              if (!this.dirtyProgress) return;
              this.lastProgressEmit = this.now();
              this.publish();
            } catch {
              /* timer nunca derruba o app */
            }
          }, wait);
        } catch {
          // Sem timer (ambiente restrito): publica direto.
          this.publish();
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Publica imediatamente um progresso retido pelo coalescimento (útil em testes/integração). */
  flush(): void {
    try {
      this.clearProgressTimer();
      if (this.dirtyProgress) this.publish();
    } catch {
      /* nunca lança */
    }
  }

  /**
   * Conclui um job. Idempotente: chamadas depois de um estado terminal não mudam nada e devolvem `false`.
   * Se o job estava `cancelling`, o desfecho vira `cancelled` (o cancelamento pedido vence a corrida).
   */
  finish(jobId: string, ok: boolean, payload?: unknown): boolean {
    try {
      if (typeof jobId !== 'string') return false;
      const j = this.jobs.get(jobId);
      if (!j || isTerminalJobState(j.state)) return false;
      if (j.state === 'cancelling') {
        this.settle(j, 'cancelled', {});
      } else if (ok) {
        this.settle(j, 'succeeded', { result: payload });
      } else {
        this.settle(j, 'failed', { error: payload });
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Cancela um job. Na fila vira `cancelled` na hora; em execução avisa o Worker (`sendCancel`) e vira `cancelling`
   * até o Worker confirmar com `finish` (ou a integração encerrar via `failAllOfPlugin`/`cleanup`/timeout).
   */
  cancel(jobId: string): boolean {
    try {
      if (typeof jobId !== 'string') return false;
      const j = this.jobs.get(jobId);
      if (!j || isTerminalJobState(j.state) || j.state === 'cancelling') return false;
      if (j.state === 'queued') {
        this.settle(j, 'cancelled', {});
        this.safeSendCancel(j);
        return true;
      }
      if (!this.sendCancel) {
        this.settle(j, 'cancelled', {});
        return true;
      }
      j.state = 'cancelling';
      this.publish();
      try {
        this.sendCancel(j.pluginId, j.id);
      } catch (e) {
        this.logSafe('warn', `sendCancel falhou para ${j.pluginId}/${j.id}: ${e instanceof Error ? e.message : String(e)}`);
        if (!isTerminalJobState(j.state)) this.settle(j, 'cancelled', {});
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Cancela todos os jobs ativos de um suplemento. Devolve quantos foram cancelados. */
  cancelAllOfPlugin(pluginId: string): number {
    try {
      let n = 0;
      for (const j of [...this.jobs.values()]) {
        if (j.pluginId !== pluginId || !isActiveJobState(j.state)) continue;
        if (this.cancel(j.id)) n++;
      }
      return n;
    } catch {
      return 0;
    }
  }

  /** Marca como `failed` todos os jobs ativos de um suplemento (ex.: Worker encerrado/plugin desativado). */
  failAllOfPlugin(pluginId: string, error?: unknown): number {
    try {
      const started: InternalJob[] = [];
      let n = 0;
      const text = error === undefined ? 'suplemento encerrado' : sanitizeJobError(error);
      const t = this.now();
      for (const j of this.jobs.values()) {
        if (j.pluginId !== pluginId || !isActiveJobState(j.state)) continue;
        this.clearTimer(j);
        j.state = 'failed';
        j.endedAt = t;
        j.error = text;
        delete j.result;
        n++;
      }
      if (n > 0) {
        this.pump(started);
        this.publish();
        this.notifyStarted(started);
      }
      return n;
    } catch {
      return 0;
    }
  }

  /** Remove jobs concluídos (com falha/cancelados também), de um plugin ou de todos. Devolve quantos saíram. */
  clearCompleted(pluginId?: string): number {
    try {
      let removed = 0;
      for (const [id, j] of [...this.jobs]) {
        if (pluginId !== undefined && j.pluginId !== pluginId) continue;
        if (!isTerminalJobState(j.state)) continue;
        this.clearTimer(j);
        this.jobs.delete(id);
        removed++;
      }
      if (removed > 0) this.publish();
      return removed;
    } catch {
      return 0;
    }
  }

  /**
   * Limpeza de um suplemento (`pluginId`) ou de tudo (sem argumento): descarta registros e timers. Jobs ativos
   * somem (a integração deve encerrar o Worker antes/depois); vagas liberadas deixam a fila de outros plugins andar.
   */
  cleanup(pluginId?: string): number {
    try {
      if (pluginId !== undefined) {
        let removed = 0;
        for (const [id, j] of [...this.jobs]) {
          if (j.pluginId !== pluginId) continue;
          this.clearTimer(j);
          this.jobs.delete(id);
          removed++;
        }
        if (removed > 0) {
          const started: InternalJob[] = [];
          this.pump(started);
          this.publish();
          this.notifyStarted(started);
        }
        return removed;
      }
      let removed = 0;
      for (const [id, j] of [...this.jobs]) {
        this.clearTimer(j);
        this.jobs.delete(id);
        removed++;
      }
      this.clearProgressTimer();
      this.dirtyProgress = false;
      if (removed > 0) this.publish();
      return removed;
    } catch {
      return 0;
    }
  }

  // ---- interno ----

  private publish(): void {
    this.clearProgressTimer();
    this.dirtyProgress = false;
    const list: JobRecord[] = [];
    let active = 0;
    for (const j of this.jobs.values()) {
      list.push(snapshotRecord(j));
      if (isActiveJobState(j.state)) active++;
    }
    this.revision += 1;
    this.currentSnapshot = Object.freeze({ jobs: Object.freeze(list), active, revision: this.revision });
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch {
        /* um assinante com defeito não derruba os demais */
      }
    }
  }

  private runningCount(pluginId?: string): number {
    let n = 0;
    for (const j of this.jobs.values()) {
      if (j.state !== 'running' && j.state !== 'cancelling') continue;
      if (pluginId !== undefined && j.pluginId !== pluginId) continue;
      n++;
    }
    return n;
  }

  private pump(started: InternalJob[]): void {
    if (this.runningCount() >= this.maxConcurrent) return;
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const j of this.jobs.values()) {
        if (j.state !== 'queued') continue;
        if (this.runningCount() >= this.maxConcurrent) return;
        if (this.runningCount(j.pluginId) >= this.maxConcurrentPerPlugin) continue;
        j.state = 'running';
        j.startedAt = this.now();
        const timeout = Math.min(MAX_JOB_TIMEOUT_MS, Math.max(1, j.timeoutMs));
        try {
          j.timer = setTimeout(() => this.onTimeout(j.id), timeout);
        } catch {
          j.timer = null;
        }
        started.push(j);
        progressed = true;
      }
    }
  }

  private notifyStarted(started: InternalJob[]): void {
    if (started.length === 0) return;
    for (const j of started) {
      try {
        j.onStarted?.(j.id);
      } catch (e) {
        this.logSafe('warn', `onStarted falhou para ${j.pluginId}/${j.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (!this.sendStart) return;
    for (const j of started) {
      try {
        this.sendStart(j.pluginId, j.id, j.name);
      } catch (e) {
        this.logSafe('warn', `sendStart falhou para ${j.pluginId}/${j.id}: ${e instanceof Error ? e.message : String(e)}`);
        if (!isTerminalJobState(j.state)) this.settle(j, 'failed', { error: 'falha ao iniciar tarefa' });
      }
    }
  }

  private settle(j: InternalJob, state: JobTerminalState, extra: { result?: unknown; error?: unknown }): void {
    this.clearTimer(j);
    j.state = state;
    j.endedAt = this.now();
    if (state === 'succeeded') {
      if (extra.result !== undefined) j.result = extra.result;
      delete j.error;
    } else if (state === 'failed') {
      j.error = sanitizeJobError(extra.error);
      delete j.result;
    } else {
      delete j.error;
      delete j.result;
    }
    this.pruneCompleted(j.pluginId);
    const started: InternalJob[] = [];
    this.pump(started);
    this.publish();
    this.notifyStarted(started);
  }

  private onTimeout(jobId: string): void {
    try {
      const j = this.jobs.get(jobId);
      if (!j || isTerminalJobState(j.state)) return;
      j.timer = null;
      if (j.state === 'cancelling') {
        this.settle(j, 'cancelled', {});
        return;
      }
      const wasRunning = j.state === 'running';
      this.settle(j, 'failed', { error: 'tempo esgotado' });
      if (wasRunning) this.safeSendCancel(j);
    } catch {
      /* timeout nunca derruba o app */
    }
  }

  private safeSendCancel(j: InternalJob): void {
    if (!this.sendCancel) return;
    try {
      this.sendCancel(j.pluginId, j.id);
    } catch (e) {
      this.logSafe('warn', `sendCancel falhou para ${j.pluginId}/${j.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private pruneCompleted(pluginId: string): void {
    const done: InternalJob[] = [];
    for (const j of this.jobs.values()) {
      if (j.pluginId === pluginId && isTerminalJobState(j.state)) done.push(j);
    }
    while (done.length > MAX_COMPLETED_JOBS_PER_PLUGIN) {
      const old = done.shift();
      if (old) this.jobs.delete(old.id);
    }
  }

  private clearTimer(j: InternalJob): void {
    if (j.timer === null) return;
    try {
      clearTimeout(j.timer);
    } catch {
      /* ignora */
    }
    j.timer = null;
  }

  private clearProgressTimer(): void {
    if (this.progressTimer === null) return;
    try {
      clearTimeout(this.progressTimer);
    } catch {
      /* ignora */
    }
    this.progressTimer = null;
  }

  private logSafe(level: 'warn' | 'error', text: string): void {
    try {
      this.log?.(level, text.slice(0, 500));
    } catch {
      /* log com defeito não derruba o gerenciador */
    }
  }
}

// ---- registro global para a UI (StatusBar/PluginJobs) ----

let globalManager: JobManager | null = null;
const managerListeners = new Set<() => void>();

/** Gerente global do app (null quando a integração ainda não ligou os jobs). */
export function getPluginJobManager(): JobManager | null {
  return globalManager;
}

/** Registra/troca o gerente global (a UI acompanha; nunca lança). */
export function setPluginJobManager(manager: JobManager | null): void {
  const next = manager ?? null;
  if (globalManager === next) return;
  globalManager = next;
  for (const l of [...managerListeners]) {
    try {
      l();
    } catch {
      /* assinante com defeito não derruba os demais */
    }
  }
}

export function subscribePluginJobManager(listener: () => void): () => void {
  try {
    managerListeners.add(listener);
    return () => {
      try {
        managerListeners.delete(listener);
      } catch {
        /* ignora */
      }
    };
  } catch {
    return () => undefined;
  }
}

/** Snapshot do gerente global (ou vazio estável se não houver gerente). */
export function pluginJobSnapshot(): JobSnapshot {
  return globalManager ? globalManager.snapshot() : EMPTY_SNAPSHOT;
}

/** Snapshot vazio compartilhado (para SSR/ausência de gerente). */
export const EMPTY_JOB_SNAPSHOT: JobSnapshot = EMPTY_SNAPSHOT;

/** Timeout padrão para conveniência da integração (re-export do contrato). */
export const JOB_MANAGER_DEFAULT_TIMEOUT_MS = DEFAULT_JOB_TIMEOUT_MS;
