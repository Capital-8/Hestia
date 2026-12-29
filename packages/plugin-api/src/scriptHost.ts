/* eslint-disable max-lines -- host do Worker de script + portas da plataforma (cena, fs, eventos, jobs, geometria, overlay). */
/**
 * Lado do host de um suplemento de script (docs/plugins/08 §7): cria o Worker, aplica os limites e isola a falha.
 *
 * Regras: (1) cada chamada tem `timeoutMs` (o tempo em que o host atende uma porta NÃO conta); estourou = Worker
 * encerrado e recriado na próxima chamada; (2) memória: o JavaScript não mede a memória de um Worker de forma portável,
 * então o teto vale pelo tamanho das mensagens recebidas (e pelo código); estourou = Worker encerrado; (3) três falhas em
 * 60000 ms = estado `failed` e desativação; (4) NENHUM erro do suplemento vira exceção para fora de `call`: quem chama
 * (o carregador) recebe uma rejeição tipada e o app segue. As portas (`ScriptPorts`) são STUBS entregues pela Fase B/C
 * (registro/ModelPort); o host só confere a permissão e os limites de lote antes de repassar.
 */
import { approxBytes, FAILURE_WINDOW_MS, MAX_BATCH_BYTES, MAX_FAILURES_IN_WINDOW, type ScriptLimits } from './limits.ts';
import { CAPABILITY_REQUIRES_V2, CAP_MODEL_READ, CAP_MODEL_WRITE, CAP_PLUGINDATA, CAP_SCENE_READ, CAP_SESSION_OWN, CAP_VIEW_CAPTURE, type CapabilityV2 } from './permissions.ts';
import {
  asFsBytes,
  CAP_IO_FILE,
  FS_MAX_CHUNK_BYTES,
  FS_MAX_FILE_BYTES,
  normalizeFsSaveOptions,
  requireFsId,
  sanitizeFsPickOptions,
  type FsPickOptions,
  type FsSaveBeginOptions,
} from './fsPort.ts';
import type { HostToWorker, PortMethod, WorkerToHost } from './workerRuntime.ts';
import {
  CAP_GEOMETRY_KERNEL,
  CAP_GEOMETRY_QUERY,
  normalizeGeometryBox,
  normalizeGeometryDelta,
  normalizeGeometryDirection,
  normalizeGeometryEps,
  normalizeGeometryFace,
  normalizeGeometryId,
  normalizeGeometryIds,
  normalizeGeometryLayer,
  normalizeGeometryMultiPolygon,
  normalizeGeometryOperands,
  normalizeGeometryVec3,
  normalizeRaycastOptions,
  type GeometryLayerTarget,
  type GeometryMultiPolygon,
  type GeometryRaycastOptions,
  type GeometryVec3,
} from './geometry.ts';
import { validateJobMessage } from './jobs.ts';
import { isModelEventKind, type ModelEventKind, type ModelEventPayload } from './modelEvents.ts';

const MIB = 1024 * 1024;

/** O mínimo de um Worker que o host usa (`Worker` real ou duplo de teste). */
export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

/** Portas que o host oferece ao script. Todas opcionais: a Fase B/C liga as reais; sem porta = `unavailable`. */
export interface ScriptPorts {
  /** `scene.read`: cópia da cena tesselada + id do projeto (plataforma, docs/plugins/11). */
  sceneRead?: () => unknown | Promise<unknown>;
  /** `scene.read`: bytes de uma textura referenciada (`{ mime, bytes }` ou null). */
  sceneTexture?: (id: string) => unknown | Promise<unknown>;
  /** `model.read`: cópia imutável do projeto (Fase C, `ModelPort.read`). */
  modelRead?: () => unknown | Promise<unknown>;
  /** `model.write`: aplica um lote como um passo de desfazer (Fase C, `ModelPort.apply`). Devolve `{ ok, ... }`. */
  modelApply?: (label: string, commands: unknown[]) => unknown | Promise<unknown>;
  /** `model.write`: id novo gerado pelo host (Fase C). */
  newId?: (prefix: string) => string;
  /** `plugindata.rw`: espaço de dados do próprio suplemento (Fase C). */
  dataGet?: (key: string) => unknown | Promise<unknown>;
  dataSet?: (key: string, value: unknown) => void | Promise<void>;
  dataDelete?: (key: string) => void | Promise<void>;
  /** `plugindata.rw`: dados do plugin ligados a um elemento do projeto. */
  dataElementGet?: (elementId: string, key: string) => unknown | Promise<unknown>;
  dataElementKeys?: (elementId: string) => unknown | Promise<unknown>;
  dataElementSet?: (elementId: string, key: string, value: unknown) => void | Promise<void>;
  dataElementDelete?: (elementId: string, key: string) => void | Promise<void>;
  // AÇÕES COMO CAPACIDADE (ADR 0060): catálogo, sessões próprias e captura. As portas do app já conferem grupo,
  // posse da sessão e profundidade; o host confere a permissão da porta e os limites de mensagem.
  actionsList?: () => unknown | Promise<unknown>;
  actionsDescribe?: (id: string) => unknown | Promise<unknown>;
  actionsRun?: (id: string, params: unknown) => unknown | Promise<unknown>;
  sessionOpen?: (options: unknown) => unknown | Promise<unknown>;
  sessionClose?: (id?: string | null) => unknown | Promise<unknown>;
  sessionList?: () => unknown | Promise<unknown>;
  sessionInfo?: (id: string) => unknown | Promise<unknown>;
  sessionCursor?: (id: string, patch?: unknown) => unknown | Promise<unknown>;
  sessionSelection?: (id: string, ids?: unknown) => unknown | Promise<unknown>;
  capture?: (request: unknown) => unknown | Promise<unknown>;
  /** `io.file`: arquivos mediados pelo usuário (`ctx.fs`). O host valida forma/limites de cada bloco. */
  fsPick?: (opts: FsPickOptions) => unknown | Promise<unknown>;
  fsSaveBegin?: (opts: FsSaveBeginOptions) => unknown | Promise<unknown>;
  fsSaveChunk?: (id: string, bytes: Uint8Array) => void | Promise<void>;
  fsSaveEnd?: (id: string) => unknown | Promise<unknown>;
  fsSaveAbort?: (id: string) => void | Promise<void>;
  /** Limpeza quando o Worker é encerrado (stop/timeout/falha): ex.: descartar sessões de gravação órfãs. */
  release?: () => void | Promise<void>;
  /** `events.model`: registra o interesse em um evento; devolve o cancelamento. */
  eventsSubscribe?: (kind: string) => unknown | Promise<unknown>;
  /** `wasm`: assets `.wasm` do pacote (`ctx.assets`). */
  assetsList?: () => unknown | Promise<unknown>;
  assetsGet?: (name: string) => unknown | Promise<unknown>;
  /** `view.overlay`: sobreposição efêmera de resultado (`ctx.overlay`); a validação é do portão do host. */
  overlaySet?: (overlay: unknown) => unknown | Promise<unknown>;
  overlayUpdate?: (patch: unknown) => unknown | Promise<unknown>;
  overlayClear?: () => void | Promise<void>;
  /** `geometry.query`: consultas espaciais/geométricas (`ctx.geometry`); argumentos já validados pelo host. */
  geometryBbox?: (ids: string[] | undefined) => unknown | Promise<unknown>;
  geometryMesh?: (id: string) => unknown | Promise<unknown>;
  geometryInBox?: (min: GeometryVec3, max: GeometryVec3) => unknown | Promise<unknown>;
  geometryRaycast?: (origin: GeometryVec3, direction: GeometryVec3, opts: GeometryRaycastOptions | undefined) => unknown | Promise<unknown>;
  geometryFaceList?: (id: string) => unknown | Promise<unknown>;
  geometryFace?: (id: string, face: string, layer: GeometryLayerTarget) => unknown | Promise<unknown>;
  /** `geometry.kernel`: operações 2D do kernel do host (`ctx.geometry.kernel`). */
  geometryKernelUnion?: (a: GeometryMultiPolygon, b: GeometryMultiPolygon) => unknown | Promise<unknown>;
  geometryKernelDifference?: (a: GeometryMultiPolygon, b: GeometryMultiPolygon) => unknown | Promise<unknown>;
  geometryKernelIntersection?: (a: GeometryMultiPolygon, b: GeometryMultiPolygon) => unknown | Promise<unknown>;
  geometryKernelOffset?: (m: GeometryMultiPolygon, delta: number) => unknown | Promise<unknown>;
  geometryKernelCloseGaps?: (m: GeometryMultiPolygon, eps: number | undefined) => unknown | Promise<unknown>;
  geometryKernelArea?: (m: GeometryMultiPolygon) => unknown | Promise<unknown>;
}

/** Ganchos de tarefas em segundo plano (`ctx.jobs`): o host cria/atualiza/conclui no gerenciador de jobs. */
export interface ScriptJobHooks {
  /** Cria o job; deve chamar `started(jobId)` quando ele ganhar vaga (pode ser síncrono). */
  start(name: string, timeoutMs: number | undefined, started: (jobId: string) => void): { ok: true } | { ok: false; error: string };
  progress(jobId: string, progress: unknown): void;
  finish(jobId: string, ok: boolean, value: unknown, error: string | undefined): void;
}

export type ScriptErrorCode = 'timeout' | 'memory' | 'script_error' | 'load_failed' | 'failed' | 'stopped' | 'worker_error' | 'cancelled';

/** Opções de UMA chamada: só o host as define, nunca o script nem o manifesto. */
export interface ScriptCallOptions {
  /** Tempo máximo desta chamada, em ms (padrão: `limits.timeoutMs`). */
  timeoutMs?: number;
  /** Cancelamento pelo usuário: rejeita com `cancelled` e encerra o Worker se a chamada já estiver rodando. */
  signal?: AbortSignal;
}

/** Erro de chamada ao script. Nunca escapa do carregador. */
export class ScriptError extends Error {
  readonly code: ScriptErrorCode;
  constructor(code: ScriptErrorCode, message: string) {
    super(message);
    this.name = 'ScriptError';
    this.code = code;
  }
}

export type ScriptHostState = 'idle' | 'running' | 'failed' | 'stopped';

export interface ScriptHostOptions {
  pluginId: string;
  /** Código do `entry` (módulo ES). */
  code: string;
  limits: ScriptLimits;
  /** Permissões concedidas (o host confere a cada chamada de porta). */
  grants: readonly string[];
  ports: ScriptPorts;
  createWorker: () => WorkerLike;
  /** Log por suplemento (anel de 500 entradas na Fase D, `pluginLog.ts`). Nunca receber dados do modelo. */
  log: (level: 'info' | 'warn' | 'error', text: string) => void;
  /** Chamado uma vez quando o suplemento passa a `failed`. */
  onFailed: (reason: string) => void;
  /** Tarefas em segundo plano (`jobs.run`); sem estes ganchos `ctx.jobs` falha como indisponível. */
  jobs?: ScriptJobHooks;
  /** Relógio em ms (injetável para teste). */
  now?: () => number;
}

/** Permissão exigida por método de porta (`null` = porta do próprio pacote, sem capability extra). */
const PORT_PERMISSION: Record<PortMethod, CapabilityV2 | null> = {
  'scene.read': CAP_SCENE_READ,
  'scene.texture': CAP_SCENE_READ,
  'model.read': CAP_MODEL_READ,
  'model.apply': CAP_MODEL_WRITE,
  'model.newId': CAP_MODEL_WRITE,
  'data.get': CAP_PLUGINDATA,
  'data.set': CAP_PLUGINDATA,
  'data.delete': CAP_PLUGINDATA,
  'data.element.get': CAP_PLUGINDATA,
  'data.element.keys': CAP_PLUGINDATA,
  'data.element.set': CAP_PLUGINDATA,
  'data.element.delete': CAP_PLUGINDATA,
  // Ações: descobrir/executar é ler o modelo; a porta confere o GRUPO da ação a cada `run` (ADR 0060).
  'actions.list': CAP_MODEL_READ,
  'actions.describe': CAP_MODEL_READ,
  'actions.run': CAP_MODEL_READ,
  'session.open': CAP_SESSION_OWN,
  'session.close': CAP_SESSION_OWN,
  'session.list': CAP_SESSION_OWN,
  'session.info': CAP_SESSION_OWN,
  'session.cursor': CAP_SESSION_OWN,
  'session.selection': CAP_SESSION_OWN,
  capture: CAP_VIEW_CAPTURE,
  'fs.pick': CAP_IO_FILE,
  'fs.saveBegin': CAP_IO_FILE,
  'fs.saveChunk': CAP_IO_FILE,
  'fs.saveEnd': CAP_IO_FILE,
  'fs.saveAbort': CAP_IO_FILE,
  // Plataforma: eventos do modelo e assets do próprio pacote (wasm não pede capability extra).
  'events.subscribe': 'events.model' satisfies CapabilityV2,
  'events.unsubscribe': 'events.model' satisfies CapabilityV2,
  'assets.list': null,
  'assets.get': null,
  'overlay.set': 'view.overlay' satisfies CapabilityV2,
  'overlay.update': 'view.overlay' satisfies CapabilityV2,
  'overlay.clear': 'view.overlay' satisfies CapabilityV2,
  // Plataforma (docs/plugins/11): geometria (`geometry.query`) e kernel 2D (`geometry.kernel`, que exige query e model.read).
  'geometry.bbox': CAP_GEOMETRY_QUERY,
  'geometry.mesh': CAP_GEOMETRY_QUERY,
  'geometry.inBox': CAP_GEOMETRY_QUERY,
  'geometry.raycast': CAP_GEOMETRY_QUERY,
  'geometry.faceList': CAP_GEOMETRY_QUERY,
  'geometry.face': CAP_GEOMETRY_QUERY,
  'geometry.kernel.union': CAP_GEOMETRY_KERNEL,
  'geometry.kernel.difference': CAP_GEOMETRY_KERNEL,
  'geometry.kernel.intersection': CAP_GEOMETRY_KERNEL,
  'geometry.kernel.offset': CAP_GEOMETRY_KERNEL,
  'geometry.kernel.closeGaps': CAP_GEOMETRY_KERNEL,
  'geometry.kernel.area': CAP_GEOMETRY_KERNEL,
};

interface Active {
  id: number;
  resolve: (v: unknown) => void;
  reject: (e: ScriptError) => void;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Tempo máximo desta chamada, em ms. */
  limite: number;
  /** Início do trecho de tempo contado atual (ms) e saldo restante. */
  startedAt: number;
  remaining: number;
  portsInFlight: number;
}

export class ScriptHost {
  private worker: WorkerLike | null = null;
  private loading: Promise<void> | null = null;
  private loadedWaiter: { ok: () => void; fail: (e: ScriptError) => void } | null = null;
  private active: Active | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private failures: number[] = [];
  private nextId = 1;
  private nextEventId = 1;
  private readonly eventDisposers = new Map<string, Array<() => void>>();
  private readonly pendingEvents = new Map<string, { resolve: (v: unknown) => void; timer: ReturnType<typeof setTimeout> }>();
  private _state: ScriptHostState = 'idle';
  private readonly now: () => number;

  constructor(private readonly o: ScriptHostOptions) {
    this.now = o.now ?? (() => Date.now());
  }

  get state(): ScriptHostState {
    return this._state;
  }

  /** Chama uma função exportada pelo script. Chamadas são serializadas (uma de cada vez). Rejeita com `ScriptError`. */
  call(handler: string, args: unknown[] = [], opts: ScriptCallOptions = {}): Promise<unknown> {
    const run = (): Promise<unknown> => this.callNow(handler, args, opts);
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    const { signal } = opts;
    if (!signal) return p;
    // O cancelamento responde na hora, mesmo com a chamada ainda esperando a vez na fila.
    return new Promise((resolve, reject) => {
      const abortar = (): void => reject(cancelado());
      if (signal.aborted) abortar();
      else signal.addEventListener('abort', abortar, { once: true });
      const soltar = (): void => signal.removeEventListener('abort', abortar);
      p.then((v) => { soltar(); resolve(v); }, (e: unknown) => { soltar(); reject(e); });
    });
  }

  /** Encerra o Worker e recusa novas chamadas (desativar/desinstalar). */
  stop(): void {
    this._state = this._state === 'failed' ? 'failed' : 'stopped';
    this.killWorker(new ScriptError('stopped', 'suplemento desativado'));
  }

  /** Pede ao Worker que cancele um job em segundo plano (`job.cancel`). */
  cancelJob(jobId: string): boolean {
    try {
      if (!this.worker) return false;
      this.worker.postMessage({ t: 'job.cancel', id: String(jobId).slice(0, 64) } satisfies HostToWorker);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Entrega um evento de modelo ao Worker (`ctx.events.on`) e devolve a reação `{ commands, label }` (ou null).
   * Não passa pela fila serial de `call`; tem timeout próprio e nunca lança.
   */
  dispatchEvent(event: ModelEventKind, payload: ModelEventPayload): Promise<unknown> {
    try {
      if (!this.worker || !isModelEventKind(event)) return Promise.resolve(null);
      const id = `ev${this.nextEventId++}`;
      const timeoutMs = Math.min(Math.max(1000, this.o.limits.timeoutMs), 10000);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          const p = this.pendingEvents.get(id);
          if (!p) return;
          this.pendingEvents.delete(id);
          p.resolve(null);
        }, timeoutMs);
        this.pendingEvents.set(id, { resolve, timer });
        this.worker!.postMessage({ t: 'event', id, event, payload } satisfies HostToWorker);
      });
    } catch {
      return Promise.resolve(null);
    }
  }

  private async callNow(handler: string, args: unknown[], opts: ScriptCallOptions = {}): Promise<unknown> {
    if (opts.signal?.aborted) throw cancelado();
    if (this._state === 'failed') throw new ScriptError('failed', 'suplemento em estado falhou');
    if (this._state === 'stopped') throw new ScriptError('stopped', 'suplemento desativado');
    if (approxBytes(args) > this.o.limits.memoryMiB * MIB) throw this.fail(new ScriptError('memory', 'argumentos acima do limite de memória'));
    try {
      await this.ensureLoaded();
    } catch (e) {
      throw this.fail(e instanceof ScriptError ? e : new ScriptError('load_failed', String(e)));
    }
    const w = this.worker;
    if (!w) throw new ScriptError('stopped', 'suplemento desativado');
    if (opts.signal?.aborted) throw cancelado();
    const limite = opts.timeoutMs ?? this.o.limits.timeoutMs;
    let soltar = (): void => undefined;
    this._state = 'running';
    return new Promise<unknown>((resolve, reject) => {
      const id = this.nextId++;
      const act: Active = {
        id,
        resolve,
        reject: (e) => reject(e),
        timer: undefined,
        startedAt: this.now(),
        limite,
        remaining: limite,
        portsInFlight: 0,
      };
      this.active = act;
      if (opts.signal) {
        const { signal } = opts;
        const abortar = (): void => { if (this.active === act) this.killWorker(cancelado()); };
        signal.addEventListener('abort', abortar, { once: true });
        soltar = () => signal.removeEventListener('abort', abortar);
      }
      this.armTimer(act);
      w.postMessage({ t: 'call', id, handler, args } satisfies HostToWorker);
    }).then(
      (v) => {
        soltar();
        this.active = null;
        if (this._state === 'running') this._state = 'idle';
        return v;
      },
      (e: unknown) => {
        soltar();
        this.active = null;
        // Cancelar é escolha do usuário: não conta como falha do suplemento.
        if (e instanceof ScriptError && e.code === 'cancelled') {
          if (this._state === 'running') this._state = 'idle';
          throw e;
        }
        throw e instanceof ScriptError && (e.code === 'stopped' || e.code === 'failed') ? e : this.fail(e as ScriptError);
      },
    );
  }

  private armTimer(act: Active): void {
    act.startedAt = this.now();
    act.timer = setTimeout(() => {
      this.killWorker(new ScriptError('timeout', `tempo esgotado (${act.limite} ms)`));
    }, Math.max(1, act.remaining));
  }

  private pauseTimer(act: Active): void {
    if (act.timer === undefined) return;
    clearTimeout(act.timer);
    act.timer = undefined;
    act.remaining -= this.now() - act.startedAt;
  }

  private ensureLoaded(): Promise<void> {
    if (this.worker && this.loading) return this.loading;
    const w = this.o.createWorker();
    this.worker = w;
    w.onmessage = (e) => this.onMessage(w, e.data as WorkerToHost);
    w.onerror = (e) => this.killWorker(new ScriptError('worker_error', `erro no Worker: ${errMsg(e)}`), w);
    this.loading = new Promise<void>((ok, fail) => {
      // O carregamento do módulo também respeita o tempo máximo.
      const t = setTimeout(() => this.killWorker(new ScriptError('timeout', 'tempo esgotado ao carregar o script'), w), this.o.limits.timeoutMs);
      this.loadedWaiter = {
        ok: () => {
          clearTimeout(t);
          ok();
        },
        fail: (e) => {
          clearTimeout(t);
          fail(e);
        },
      };
    });
    this.loading.catch(() => undefined);
    w.postMessage({ t: 'load', code: this.o.code, pluginId: this.o.pluginId, grants: [...this.o.grants] } satisfies HostToWorker);
    return this.loading;
  }

  private onMessage(from: WorkerLike, m: WorkerToHost): void {
    if (from !== this.worker || typeof m !== 'object' || m === null) return;
    if (approxBytes(m) > this.o.limits.memoryMiB * MIB) {
      this.killWorker(new ScriptError('memory', `mensagem acima de ${this.o.limits.memoryMiB} MiB`), from);
      return;
    }
    switch (m.t) {
      case 'loaded': {
        const w = this.loadedWaiter;
        this.loadedWaiter = null;
        if (m.ok) w?.ok();
        else w?.fail(new ScriptError('load_failed', `falha ao carregar o script: ${m.error ?? ''}`));
        return;
      }
      case 'log':
        if (m.level === 'info' || m.level === 'warn' || m.level === 'error') this.o.log(m.level, String(m.text).slice(0, 500));
        return;
      case 'result': {
        const a = this.active;
        if (!a || a.id !== m.id) return;
        if (a.timer !== undefined) clearTimeout(a.timer);
        a.timer = undefined;
        if (m.ok) a.resolve(m.value);
        else a.reject(new ScriptError('script_error', String(m.error ?? 'erro do script').slice(0, 500)));
        return;
      }
      case 'port':
        void this.onPort(from, m);
        return;
      case 'event.result': {
        const p = this.pendingEvents.get(m.id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pendingEvents.delete(m.id);
        p.resolve(m.ok ? m.value ?? null : null);
        return;
      }
      case 'job.start': {
        if (!this.o.grants.includes('jobs.run')) {
          from.postMessage({ t: 'job.started', reqId: m.reqId, ok: false, error: 'permission_denied: jobs.run' } satisfies HostToWorker);
          return;
        }
        const invalid = validateJobMessage(m);
        const jobs = this.o.jobs;
        if (invalid) {
          from.postMessage({ t: 'job.started', reqId: m.reqId, ok: false, error: invalid.slice(0, 300) } satisfies HostToWorker);
          return;
        }
        if (!jobs) {
          from.postMessage({ t: 'job.started', reqId: m.reqId, ok: false, error: 'unavailable: jobs' } satisfies HostToWorker);
          return;
        }
        let replied = false;
        const replyStarted = (jobId: string): void => {
          if (replied) return;
          replied = true;
          try {
            from.postMessage({ t: 'job.started', reqId: m.reqId, ok: true, id: jobId } satisfies HostToWorker);
          } catch { /* Worker já encerrado */ }
        };
        try {
          const r = jobs.start(m.name, m.timeoutMs, replyStarted);
          if (!r.ok) {
            replied = true;
            from.postMessage({ t: 'job.started', reqId: m.reqId, ok: false, error: String(r.error).slice(0, 300) } satisfies HostToWorker);
          }
        } catch (e) {
          replied = true;
          from.postMessage({ t: 'job.started', reqId: m.reqId, ok: false, error: errMsg(e).slice(0, 300) } satisfies HostToWorker);
        }
        return;
      }
      case 'job.progress': {
        if (validateJobMessage(m)) return;
        this.o.jobs?.progress(m.id, m.progress);
        return;
      }
      case 'job.result': {
        if (validateJobMessage(m)) return;
        this.o.jobs?.finish(m.id, m.ok, m.value, m.error);
        return;
      }
      default:
        return;
    }
  }

  /** Atende uma porta: confere permissão e limites, repassa ao stub e responde. O tempo daqui não conta no timeout. */
  private async onPort(from: WorkerLike, m: Extract<WorkerToHost, { t: 'port' }>): Promise<void> {
    const act = this.active;
    if (act) {
      this.pauseTimer(act);
      act.portsInFlight += 1;
    }
    let reply: HostToWorker;
    try {
      reply = { t: 'reply', id: m.id, ok: true, value: await this.runPort(m.method, Array.isArray(m.args) ? m.args : []) };
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      this.o.log('warn', `porta ${String(m.method)} recusada: ${text}`.slice(0, 500));
      reply = { t: 'reply', id: m.id, ok: false, error: text.slice(0, 500) };
    }
    if (act) {
      act.portsInFlight -= 1;
      if (act.portsInFlight === 0 && this.active === act && from === this.worker) this.armTimer(act);
    }
    if (from === this.worker) from.postMessage(reply);
  }

  private async runPort(method: PortMethod, a: unknown[]): Promise<unknown> {
    if (!(method in PORT_PERMISSION)) throw new Error('permission_denied: método desconhecido');
    const need = PORT_PERMISSION[method];
    // A permissão e as que ela exige (ex.: `model.write` exige `model.read`) valem a CADA chamada de porta.
    for (const cap of need ? [need, ...(CAPABILITY_REQUIRES_V2[need] ?? [])] : []) {
      if (!this.o.grants.includes(cap)) throw new Error(`permission_denied: ${cap}`);
    }
    const p = this.o.ports;
    const unavailable = (): never => {
      throw new Error(`unavailable: ${method}`);
    };
    switch (method) {
      case 'scene.read':
        // O app entrega conteúdo fresco (`hostPorts.scene.read()`) e o Worker clona a resposta no `postMessage`.
        return p.sceneRead ? await p.sceneRead() : unavailable();
      case 'scene.texture':
        return p.sceneTexture ? await p.sceneTexture(String(a[0] ?? '').slice(0, 200)) : unavailable();
      case 'model.read':
        return p.modelRead ? await p.modelRead() : unavailable();
      case 'model.newId':
        return p.newId ? p.newId(String(a[0] ?? 'id').slice(0, 40)) : unavailable();
      case 'model.apply': {
        const commands = a[1];
        if (!Array.isArray(commands)) throw new Error('commands deve ser lista');
        if (commands.length > this.o.limits.maxCommandsPerAction) throw new Error(`lote com mais de ${this.o.limits.maxCommandsPerAction} comandos`);
        if (approxBytes(commands) / 2 > MAX_BATCH_BYTES) throw new Error('lote acima de 8 MiB');
        return p.modelApply ? await p.modelApply(String(a[0] ?? '').slice(0, 200), commands) : unavailable();
      }
      case 'data.get':
        return p.dataGet ? await p.dataGet(String(a[0])) : unavailable();
      case 'data.set':
        return p.dataSet ? await p.dataSet(String(a[0]), a[1]) : unavailable();
      case 'data.delete':
        return p.dataDelete ? await p.dataDelete(String(a[0])) : unavailable();
      case 'data.element.get':
        return p.dataElementGet ? await p.dataElementGet(String(a[0]), String(a[1])) : unavailable();
      case 'data.element.keys':
        return p.dataElementKeys ? await p.dataElementKeys(String(a[0])) : unavailable();
      case 'data.element.set':
        return p.dataElementSet ? await p.dataElementSet(String(a[0]), String(a[1]), a[2]) : unavailable();
      case 'data.element.delete':
        return p.dataElementDelete ? await p.dataElementDelete(String(a[0]), String(a[1])) : unavailable();
      // AÇÕES COMO CAPACIDADE (ADR 0060): o host só repassa; o portão fino (grupo, posse, profundidade) é da porta.
      case 'actions.list':
        return p.actionsList ? await p.actionsList() : unavailable();
      case 'actions.describe':
        return p.actionsDescribe ? await p.actionsDescribe(String(a[0]).slice(0, 200)) : unavailable();
      case 'actions.run':
        return p.actionsRun ? await p.actionsRun(String(a[0]).slice(0, 200), a[1] ?? {}) : unavailable();
      case 'session.open':
        return p.sessionOpen ? await p.sessionOpen(a[0]) : unavailable();
      case 'session.close':
        return p.sessionClose ? await p.sessionClose(a[0] === null || a[0] === undefined ? null : String(a[0])) : unavailable();
      case 'session.list':
        return p.sessionList ? await p.sessionList() : unavailable();
      case 'session.info':
        return p.sessionInfo ? await p.sessionInfo(String(a[0]).slice(0, 64)) : unavailable();
      case 'session.cursor':
        return p.sessionCursor ? await p.sessionCursor(String(a[0]).slice(0, 64), a[1] ?? null) : unavailable();
      case 'session.selection':
        return p.sessionSelection ? await p.sessionSelection(String(a[0]).slice(0, 64), a[1] ?? null) : unavailable();
      case 'capture':
        return p.capture ? await p.capture(a[0]) : unavailable();
      // Plataforma (docs/plugins/11): arquivos mediados pelo usuário. Forma e tetos são validados aqui A CADA chamada.
      case 'fs.pick': {
        const opts = sanitizeFsPickOptions(a[0]);
        const r = p.fsPick ? await p.fsPick(opts) : unavailable();
        if (r === null || r === undefined) return null;
        if (typeof r !== 'object' || Array.isArray(r)) throw new Error('resposta inválida de fs.pick');
        const rr = r as { name?: unknown; bytes?: unknown };
        if (typeof rr.name !== 'string' || !rr.name) throw new Error('resposta inválida de fs.pick');
        const bytes = asFsBytes(rr.bytes);
        if (bytes.byteLength > FS_MAX_FILE_BYTES) throw new Error(`arquivo acima de ${FS_MAX_FILE_BYTES / (1024 * 1024)} MiB`);
        return { name: rr.name.slice(0, 200), bytes };
      }
      case 'fs.saveBegin': {
        const opts = normalizeFsSaveOptions(a[0]);
        const r = p.fsSaveBegin ? await p.fsSaveBegin(opts) : unavailable();
        if (r === null || r === undefined) return null;
        if (typeof r !== 'object' || Array.isArray(r)) throw new Error('resposta inválida de fs.saveBegin');
        return { id: requireFsId((r as { id?: unknown }).id) };
      }
      case 'fs.saveChunk': {
        const id = requireFsId(a[0]);
        const bytes = asFsBytes(a[1]);
        if (bytes.byteLength > FS_MAX_CHUNK_BYTES) throw new Error(`bloco acima de ${FS_MAX_CHUNK_BYTES / (1024 * 1024)} MiB`);
        if (!p.fsSaveChunk) return unavailable();
        await p.fsSaveChunk(id, bytes);
        return null;
      }
      case 'fs.saveEnd': {
        const id = requireFsId(a[0]);
        const r = p.fsSaveEnd ? await p.fsSaveEnd(id) : unavailable();
        if (r === null || typeof r !== 'object' || Array.isArray(r)) throw new Error('resposta inválida de fs.saveEnd');
        const name = (r as { name?: unknown }).name;
        if (typeof name !== 'string' || !name) throw new Error('resposta inválida de fs.saveEnd');
        return { name: name.slice(0, 200) };
      }
      case 'fs.saveAbort': {
        const id = requireFsId(a[0]);
        if (!p.fsSaveAbort) return unavailable();
        await p.fsSaveAbort(id);
        return null;
      }
      case 'events.subscribe': {
        const kind = String(a[0] ?? '');
        if (!isModelEventKind(kind)) throw new Error('evento de modelo inválido');
        if (!p.eventsSubscribe) return unavailable();
        const d = await p.eventsSubscribe(kind);
        if (typeof d === 'function') {
          const list = this.eventDisposers.get(kind) ?? [];
          list.push(d as () => void);
          this.eventDisposers.set(kind, list);
        }
        return null;
      }
      case 'events.unsubscribe': {
        const kind = String(a[0] ?? '');
        const list = this.eventDisposers.get(kind);
        const d = list?.pop();
        if (list && list.length === 0) this.eventDisposers.delete(kind);
        if (d) {
          try { d(); } catch { /* cancelamento não derruba o host */ }
        }
        return null;
      }
      case 'assets.list':
        return p.assetsList ? await p.assetsList() : unavailable();
      case 'assets.get':
        return p.assetsGet ? await p.assetsGet(String(a[0] ?? '')) : unavailable();
      case 'overlay.set':
        return p.overlaySet ? await p.overlaySet(a[0]) : unavailable();
      case 'overlay.update':
        return p.overlayUpdate ? await p.overlayUpdate(a[0]) : unavailable();
      case 'overlay.clear':
        if (!p.overlayClear) return unavailable();
        await p.overlayClear();
        return null;
      // Plataforma (docs/plugins/11): geometria/consultas espaciais. Forma e tetos são validados aqui A CADA chamada.
      case 'geometry.bbox': {
        const ids = a[0] === null || a[0] === undefined ? undefined : normalizeGeometryIds(a[0]);
        return p.geometryBbox ? await p.geometryBbox(ids) : unavailable();
      }
      case 'geometry.mesh':
        return p.geometryMesh ? await p.geometryMesh(normalizeGeometryId(a[0])) : unavailable();
      case 'geometry.inBox': {
        const [min, max] = normalizeGeometryBox(a[0], a[1]);
        return p.geometryInBox ? await p.geometryInBox(min, max) : unavailable();
      }
      case 'geometry.raycast': {
        const origin = normalizeGeometryVec3(a[0], 'origem');
        const direction = normalizeGeometryDirection(a[1]);
        const opts = normalizeRaycastOptions(a[2]);
        return p.geometryRaycast ? await p.geometryRaycast(origin, direction, opts) : unavailable();
      }
      case 'geometry.faceList':
        return p.geometryFaceList ? await p.geometryFaceList(normalizeGeometryId(a[0])) : unavailable();
      case 'geometry.face': {
        const id = normalizeGeometryId(a[0]);
        const face = normalizeGeometryFace(a[1]);
        const layer = normalizeGeometryLayer(a[2]);
        return p.geometryFace ? await p.geometryFace(id, face, layer) : unavailable();
      }
      // Plataforma: kernel 2D. MultiPolygon 2D em JSON, com teto de pontos e coordenadas finitas.
      case 'geometry.kernel.union': {
        const [x, y] = normalizeGeometryOperands(a[0], a[1]);
        return p.geometryKernelUnion ? await p.geometryKernelUnion(x, y) : unavailable();
      }
      case 'geometry.kernel.difference': {
        const [x, y] = normalizeGeometryOperands(a[0], a[1]);
        return p.geometryKernelDifference ? await p.geometryKernelDifference(x, y) : unavailable();
      }
      case 'geometry.kernel.intersection': {
        const [x, y] = normalizeGeometryOperands(a[0], a[1]);
        return p.geometryKernelIntersection ? await p.geometryKernelIntersection(x, y) : unavailable();
      }
      case 'geometry.kernel.offset': {
        const m = normalizeGeometryMultiPolygon(a[0], 'polígono');
        const delta = normalizeGeometryDelta(a[1]);
        return p.geometryKernelOffset ? await p.geometryKernelOffset(m, delta) : unavailable();
      }
      case 'geometry.kernel.closeGaps': {
        const m = normalizeGeometryMultiPolygon(a[0], 'polígono');
        const eps = normalizeGeometryEps(a[1]);
        return p.geometryKernelCloseGaps ? await p.geometryKernelCloseGaps(m, eps) : unavailable();
      }
      case 'geometry.kernel.area': {
        const m = normalizeGeometryMultiPolygon(a[0], 'polígono');
        return p.geometryKernelArea ? await p.geometryKernelArea(m) : unavailable();
      }
      default:
        return unavailable();
    }
  }

  /** Encerra o Worker; a chamada em curso (ou o carregamento) rejeita com `err`. Um próximo `call` recria o Worker. */
  private killWorker(err: ScriptError, only?: WorkerLike): void {
    const w = this.worker;
    if (!w || (only && only !== w)) return;
    this.worker = null;
    this.loading = null;
    w.onmessage = null;
    w.onerror = null;
    try {
      w.terminate();
    } catch {
      /* já encerrado */
    }
    // Limpeza das portas (ex.: sessões de arquivo abertas pelo Worker que morreu) nunca pode derrubar o host.
    try {
      const r = this.o.ports.release?.();
      if (r && typeof (r as Promise<unknown>).then === 'function') void Promise.resolve(r).catch(() => undefined);
    } catch {
      /* ignora falha de limpeza */
    }
    // Assinaturas de eventos e entregas pendentes do Worker que morreu.
    for (const list of [...this.eventDisposers.values()]) {
      for (const d of list) {
        try { d(); } catch { /* ignora */ }
      }
    }
    this.eventDisposers.clear();
    for (const [id, p] of [...this.pendingEvents]) {
      clearTimeout(p.timer);
      this.pendingEvents.delete(id);
      p.resolve(null);
    }
    const act = this.active;
    if (act) {
      if (act.timer !== undefined) clearTimeout(act.timer);
      act.timer = undefined;
      act.reject(err);
    }
    const lw = this.loadedWaiter;
    this.loadedWaiter = null;
    lw?.fail(err);
  }

  /** Registra a falha; na terceira dentro da janela o suplemento vira `failed`. Devolve o erro para ser lançado. */
  private fail(err: ScriptError): ScriptError {
    const t = this.now();
    this.failures = this.failures.filter((x) => t - x < FAILURE_WINDOW_MS);
    this.failures.push(t);
    this.o.log('error', `${err.code}: ${err.message}`.slice(0, 500));
    if (this._state !== 'failed' && this.failures.length >= MAX_FAILURES_IN_WINDOW) {
      this._state = 'failed';
      this.killWorker(err);
      try {
        this.o.onFailed(`${MAX_FAILURES_IN_WINDOW} falhas em ${FAILURE_WINDOW_MS} ms; última: ${err.message}`);
      } catch {
        /* o aviso não pode derrubar o host */
      }
    } else if (this._state === 'running') {
      this._state = 'idle';
    }
    return err;
  }
}

const cancelado = (): ScriptError => new ScriptError('cancelled', 'cancelado pelo usuário');

function errMsg(e: unknown): string {
  if (typeof e === 'object' && e !== null && 'message' in e) return String((e as { message: unknown }).message).slice(0, 200);
  return String(e).slice(0, 200);
}
