/**
 * Lado de DENTRO do Worker do suplemento de script: sem DOM, sem rede, só o `ctx` com as portas concedidas.
 *
 * Esta função é pura em relação ao ambiente (recebe o `scope` e o carregador de módulo), por isso roda igual no Worker
 * real (`scriptWorker.ts`) e nos testes. Toda chamada ao host é assíncrona (mensagem + resposta); o host é quem confere
 * a permissão, aqui o `ctx` só esconde o que não foi concedido (conforto, não segurança).
 */

import { CAP_MODEL_READ, CAP_MODEL_WRITE, CAP_PLUGINDATA, CAP_SCENE_READ, CAP_SESSION_OWN, CAP_VIEW_CAPTURE } from './permissions.ts';
import { CAP_GEOMETRY_KERNEL, CAP_GEOMETRY_QUERY } from './geometry.ts';
import { CAP_IO_FILE, FS_SAVE_SLICE_BYTES, toFsSaveBytes } from './fsPort.ts';
import { CAP_JOBS_RUN, type JobHandle, type JobProgressReporter } from './jobs.ts';
import { isModelEventKind, type ModelChange, type ModelEventKind } from './modelEvents.ts';
import { createPluginAssetsApi } from './wasmAssets.ts';
import { preparePluginModuleSource } from './workerImportBlock.ts';

export { blockDynamicImports } from './workerImportBlock.ts';

/** Mensagens do host para o Worker. */
export type HostToWorker =
  | { t: 'load'; code: string; pluginId: string; grants: string[] }
  | { t: 'call'; id: number; handler: string; args: unknown[] }
  | { t: 'reply'; id: number; ok: boolean; value?: unknown; error?: string }
  | { t: 'event'; id: string; event: ModelEventKind; payload: unknown }
  | { t: 'job.started'; reqId: number; ok: boolean; id?: string; error?: string }
  | { t: 'job.cancel'; id: string };

/** Mensagens do Worker para o host. */
export type WorkerToHost =
  | { t: 'loaded'; ok: boolean; error?: string; exports: string[] }
  | { t: 'result'; id: number; ok: boolean; value?: unknown; error?: string }
  | { t: 'port'; id: number; method: PortMethod; args: unknown[] }
  | { t: 'log'; level: 'info' | 'warn' | 'error'; text: string }
  | { t: 'event.result'; id: string; ok: boolean; value?: unknown; error?: string }
  | { t: 'job.start'; reqId: number; name: string; timeoutMs?: number }
  | { t: 'job.progress'; id: string; progress: unknown }
  | { t: 'job.result'; id: string; ok: boolean; value?: unknown; error?: string };

/** Métodos de porta que o script pode pedir ao host. */
export type PortMethod =
  | 'scene.read' | 'scene.texture'
  | 'model.read' | 'model.apply' | 'model.newId'
  | 'data.get' | 'data.set' | 'data.delete'
  | 'data.element.get' | 'data.element.keys' | 'data.element.set' | 'data.element.delete'
  // PLATAFORMA (docs/plugins/11): arquivos escolhidos pelo usuário (`ctx.fs`, `io.file`).
  | 'fs.pick' | 'fs.saveBegin' | 'fs.saveChunk' | 'fs.saveEnd' | 'fs.saveAbort'
  // PLATAFORMA (docs/plugins/11/12): eventos do modelo, assets wasm do pacote, geometria e overlay.
  | 'events.subscribe' | 'events.unsubscribe'
  | 'assets.list' | 'assets.get'
  | 'overlay.set' | 'overlay.update' | 'overlay.clear'
  // PLATAFORMA (docs/plugins/11): geometria/consultas espaciais e kernel 2D (`ctx.geometry`).
  | 'geometry.bbox' | 'geometry.mesh' | 'geometry.inBox' | 'geometry.raycast' | 'geometry.faceList' | 'geometry.face'
  | 'geometry.kernel.union' | 'geometry.kernel.difference' | 'geometry.kernel.intersection'
  | 'geometry.kernel.offset' | 'geometry.kernel.closeGaps' | 'geometry.kernel.area'
  // AÇÕES COMO CAPACIDADE (ADR 0060): catálogo, sessões próprias e captura.
  | 'actions.list' | 'actions.describe' | 'actions.run'
  | 'session.open' | 'session.close' | 'session.list' | 'session.info' | 'session.cursor' | 'session.selection'
  | 'capture';

/** O mínimo do escopo global de um Worker que este código usa. */
export interface WorkerScopeLike {
  postMessage(message: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
}

export interface WorkerRuntimeOptions {
  /** Carrega o código do suplemento como módulo ES e devolve suas exportações. */
  loadModule: (code: string) => Promise<Record<string, unknown>>;
  /** Remove do escopo o que dá acesso à rede/armazenamento (feito no Worker real; opcional nos testes). */
  harden?: () => void;
}

/** Carrega o módulo por URL de blob (Worker real) com o `import()` dinâmico do plugin neutralizado. */
export async function loadModuleFromBlob(code: string): Promise<Record<string, unknown>> {
  const source = preparePluginModuleSource(code);
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  try {
    return (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Nomes globais removidos do Worker: rede, armazenamento, fontes remotas e criação de outros Workers. */
const BLOCKED_GLOBALS = [
  'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'FontFace', 'sendBeacon',
  'indexedDB', 'caches', 'Worker', 'SharedWorker', 'BroadcastChannel', 'WebTransport', 'RTCPeerConnection',
  'localStorage', 'sessionStorage',
];

function neutralizeChain(chain: readonly object[], names: readonly string[], withSelf: boolean): void {
  for (const name of names) {
    for (const alvo of chain) {
      if (!withSelf && alvo === chain[0] && !Object.prototype.hasOwnProperty.call(alvo, name)) continue;
      try {
        Object.defineProperty(alvo, name, { value: undefined, configurable: false, writable: false });
      } catch {
        /* já inexistente ou não configurável: nada a fazer */
      }
    }
  }
}

/** Apaga/neutraliza os globais perigosos do escopo do Worker (cadeia de protótipos e navegador inclusos). */
export function hardenWorkerScope(scope: object): void {
  // Alguns desses nomes moram nos PROTÓTIPOS do escopo (ex.: `fetch` em WorkerGlobalScope.prototype): neutralizar só a
  // instância deixava `Object.getPrototypeOf(self).fetch` devolver a função original (rede sem permissão).
  const cadeia: object[] = [scope];
  for (let p = Object.getPrototypeOf(scope) as object | null; p && p !== Object.prototype; p = Object.getPrototypeOf(p) as object | null) cadeia.push(p);
  neutralizeChain(cadeia, BLOCKED_GLOBALS, true);
  try {
    const nav = (scope as { navigator?: object }).navigator;
    if (nav) {
      const navChain: object[] = [nav];
      for (let p = Object.getPrototypeOf(nav) as object | null; p && p !== Object.prototype; p = Object.getPrototypeOf(p) as object | null) navChain.push(p);
      neutralizeChain(navChain, ['sendBeacon'], true);
    }
  } catch {
    /* ignora */
  }
}

/** Instala o protocolo no escopo. O `postMessage` original é capturado e o do escopo deixa de funcionar para o script. */
export function installWorkerRuntime(scope: WorkerScopeLike, opts: WorkerRuntimeOptions): void {
  const rawPost = scope.postMessage.bind(scope);
  const post = (m: WorkerToHost): void => rawPost(m);
  let handlers: Record<string, unknown> = {};
  let pluginId = '';
  let grants = new Set<string>();
  let nextPort = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  // Plataforma: eventos do modelo, jobs em segundo plano e assets wasm.
  const eventSubs = new Map<ModelEventKind, Set<(change: ModelChange) => unknown | Promise<unknown>>>();
  const jobStarts = new Map<number, { resolve: (id: string) => void; reject: (e: Error) => void }>();
  const jobs = new Map<string, { controller: AbortController; cancelled: boolean }>();
  let nextJobReq = 1;
  const assetsApi = createPluginAssetsApi((method, args) => port(method as PortMethod, args));

  const port = (method: PortMethod, args: unknown[]): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = nextPort++;
      pending.set(id, { resolve, reject });
      post({ t: 'port', id, method, args });
    });
  const logger = (level: 'info' | 'warn' | 'error') => (text: unknown) => post({ t: 'log', level, text: String(text).slice(0, 500) });

  const buildCtx = (): Record<string, unknown> => {
    const ctx: Record<string, unknown> = { pluginId, log: { info: logger('info'), warn: logger('warn'), error: logger('error') } };
    // Plataforma: cena tesselada (`scene.read`). O host confere de novo a permissão a cada chamada de porta.
    if (grants.has(CAP_SCENE_READ)) {
      ctx.scene = Object.freeze({
        read: () => port('scene.read', []),
        texture: (id: string) => port('scene.texture', [id]),
      });
    }
    if (grants.has(CAP_MODEL_READ) || grants.has(CAP_MODEL_WRITE)) {
      const model: Record<string, unknown> = {};
      if (grants.has(CAP_MODEL_READ)) model.read = () => port('model.read', []);
      if (grants.has(CAP_MODEL_WRITE)) {
        model.apply = (label: string, commands: unknown[]) => port('model.apply', [label, commands]);
        model.newId = (prefix: string) => port('model.newId', [prefix]);
      }
      ctx.model = model;
    }
    if (grants.has(CAP_PLUGINDATA)) {
      ctx.data = {
        get: (key: string) => port('data.get', [key]),
        set: (key: string, value: unknown) => port('data.set', [key, value]),
        delete: (key: string) => port('data.delete', [key]),
        element: {
          get: (elementId: string, key: string) => port('data.element.get', [elementId, key]),
          keys: (elementId: string) => port('data.element.keys', [elementId]),
          set: (elementId: string, key: string, value: unknown) => port('data.element.set', [elementId, key, value]),
          delete: (elementId: string, key: string) => port('data.element.delete', [elementId, key]),
        },
      };
    }
    // Plataforma: arquivos mediados pelo usuário (`io.file`). O atalho `save` fatia os bytes aqui no Worker para
    // nenhum postMessage carregar o arquivo inteiro (e para não esbarrar no teto de 64 MiB do retorno de handler).
    if (grants.has(CAP_IO_FILE)) {
      const fs: Record<string, unknown> = {
        pick: (opts?: unknown) => port('fs.pick', [opts ?? null]),
        saveBegin: (opts: unknown) => port('fs.saveBegin', [opts]),
        saveChunk: (id: string, bytes: Uint8Array) => port('fs.saveChunk', [id, bytes]),
        saveEnd: (id: string) => port('fs.saveEnd', [id]),
        saveAbort: (id: string) => port('fs.saveAbort', [id]),
        save: async (name: string, bytes: Uint8Array | string, mime?: string) => {
          const data = toFsSaveBytes(bytes);
          const begin = (await port('fs.saveBegin', [mime ? { name, mime } : { name }])) as { id: string } | null;
          if (!begin) throw new Error('cancelled: gravação cancelada pelo usuário');
          try {
            for (let offset = 0; offset < data.byteLength; offset += FS_SAVE_SLICE_BYTES) {
              // `slice` copia o bloco: postMessage clonaria o ArrayBuffer inteiro se enviássemos uma subview.
              const chunk = data.slice(offset, Math.min(offset + FS_SAVE_SLICE_BYTES, data.byteLength));
              await port('fs.saveChunk', [begin.id, chunk]);
            }
            return await port('fs.saveEnd', [begin.id]);
          } catch (e) {
            try {
              await port('fs.saveAbort', [begin.id]);
            } catch {
              /* o erro original prevalece */
            }
            throw e;
          }
        },
      };
      ctx.fs = Object.freeze(fs);
    }
    // Plataforma: geometria/consultas espaciais (`geometry.query`) e kernel 2D (`geometry.kernel`, que exige a primeira).
    // O host confere a permissão e valida os argumentos a cada chamada de porta.
    if (grants.has(CAP_GEOMETRY_QUERY)) {
      const geometry: Record<string, unknown> = {
        bbox: (ids?: unknown) => port('geometry.bbox', [ids ?? null]),
        mesh: (id: string) => port('geometry.mesh', [id]),
        inBox: (min: unknown, max: unknown) => port('geometry.inBox', [min, max]),
        raycast: (origin: unknown, direction: unknown, opts?: unknown) => port('geometry.raycast', [origin, direction, opts ?? null]),
        faceList: (id: string) => port('geometry.faceList', [id]),
        face: (id: string, face: string, layer?: unknown) => port('geometry.face', [id, face, layer ?? null]),
      };
      if (grants.has(CAP_GEOMETRY_KERNEL)) {
        geometry.kernel = Object.freeze({
          union: (a: unknown, b: unknown) => port('geometry.kernel.union', [a, b]),
          difference: (a: unknown, b: unknown) => port('geometry.kernel.difference', [a, b]),
          intersection: (a: unknown, b: unknown) => port('geometry.kernel.intersection', [a, b]),
          offset: (m: unknown, delta: unknown) => port('geometry.kernel.offset', [m, delta]),
          closeGaps: (m: unknown, eps?: unknown) => port('geometry.kernel.closeGaps', [m, eps ?? null]),
          area: (m: unknown) => port('geometry.kernel.area', [m]),
        });
      }
      ctx.geometry = Object.freeze(geometry);
    }
    // Plataforma: eventos do modelo (`events.model`). O host entrega eventos por mensagem lateral `event`; a resposta
    // é a reação `{ commands, label }` (ou nada) aplicada pelo broker como um passo de desfazer.
    if (grants.has('events.model')) {
      ctx.events = Object.freeze({
        on: (kind: unknown, handler: unknown) => {
          if (!isModelEventKind(kind)) throw new Error(`Evento de modelo desconhecido: ${String(kind).slice(0, 60)}`);
          if (typeof handler !== 'function') throw new Error('O tratador do evento precisa ser uma função.');
          let set = eventSubs.get(kind);
          if (!set) {
            set = new Set();
            eventSubs.set(kind, set);
          }
          set.add(handler as (change: ModelChange) => unknown | Promise<unknown>);
          void port('events.subscribe', [kind]).catch((e: unknown) => logger('warn')(`events.subscribe: ${errText(e)}`));
          return () => {
            const cur = eventSubs.get(kind);
            if (!cur) return;
            cur.delete(handler as (change: ModelChange) => unknown | Promise<unknown>);
            if (cur.size === 0) eventSubs.delete(kind);
            void port('events.unsubscribe', [kind]).catch((e: unknown) => logger('warn')(`events.unsubscribe: ${errText(e)}`));
          };
        },
      });
    }
    // Plataforma: tarefas em segundo plano (`jobs.run`). `run` retorna o handle na hora (o trabalho roda solto);
    // progresso/cancelamento/resultado viajam como mensagens laterais, fora da fila serial de `call`.
    if (grants.has(CAP_JOBS_RUN)) {
      ctx.jobs = Object.freeze({
        run: (spec: { name?: unknown; run?: unknown }) => {
          if (!spec || typeof spec !== 'object') throw new Error('jobs.run espera { name, run }');
          if (typeof spec.name !== 'string' || spec.name.trim() === '' || spec.name.length > 80) throw new Error('nome do job inválido');
          if (typeof spec.run !== 'function') throw new Error('jobs.run espera uma função run(signal, progress)');
          const runFn = spec.run as (signal: AbortSignal, progress: JobProgressReporter) => unknown;
          const name = spec.name.trim();
          return new Promise<JobHandle>((resolve, reject) => {
            const reqId = nextJobReq++;
            jobStarts.set(reqId, {
              reject,
              resolve: (jobId) => {
                const controller = new AbortController();
                const rec = { controller, cancelled: false };
                jobs.set(jobId, rec);
                const progress: JobProgressReporter = (p, message) => {
                  const payload = message === undefined ? p : typeof p === 'number' ? { fraction: p, message } : { ...p, message };
                  post({ t: 'job.progress', id: jobId, progress: payload });
                };
                let settled = false;
                const finish = (ok: boolean, value: unknown, error: string | undefined) => {
                  if (settled) return;
                  settled = true;
                  jobs.delete(jobId);
                  post(ok ? { t: 'job.result', id: jobId, ok: true, value } : { t: 'job.result', id: jobId, ok: false, error: error ?? 'falha' });
                };
                const done = (async () => {
                  try {
                    const value = await runFn(controller.signal, progress);
                    if (rec.cancelled) {
                      finish(false, undefined, 'cancelado');
                      throw new Error('cancelado');
                    }
                    finish(true, value, undefined);
                    return value;
                  } catch (e) {
                    finish(false, undefined, rec.cancelled ? 'cancelado' : errText(e));
                    throw e;
                  }
                })();
                void done.catch(() => undefined); // o plugin pode não observar `done`; não deixar rejeição sem dono
                resolve({ id: jobId, done });
              },
            });
            post({ t: 'job.start', reqId, name });
          });
        },
      });
    }
    ctx.assets = assetsApi;
    // Plataforma: sobreposição efêmera de resultado no viewport (`view.overlay` + `model.read`). Async no Worker;
    // a validação estrita/limites ficam no portão do host (`pluginOverlayApi`).
    if (grants.has('view.overlay')) {
      ctx.overlay = Object.freeze({
        set: (overlay: unknown) => port('overlay.set', [overlay]),
        update: (patch: unknown) => port('overlay.update', [patch]),
        clear: () => port('overlay.clear', []),
      });
    }
    // AÇÕES COMO CAPACIDADE (ADR 0060): o `ctx` só esconde o que não foi concedido (conforto, não segurança); o host
    // confere de novo a cada chamada. Dentro do Worker, toda porta é ASSÍNCRONA (mensagem + resposta).
    if (grants.has(CAP_MODEL_READ)) {
      ctx.actions = {
        list: () => port('actions.list', []),
        describe: (id: string) => port('actions.describe', [id]),
        run: (id: string, params?: unknown) => port('actions.run', [id, params ?? {}]),
      };
    }
    if (grants.has(CAP_SESSION_OWN)) {
      ctx.session = {
        open: (options: unknown) => port('session.open', [options]),
        close: (id?: unknown) => port('session.close', [id ?? null]),
        list: () => port('session.list', []),
        info: (id: string) => port('session.info', [id]),
        cursor: (id: string, patch?: unknown) => port('session.cursor', [id, patch ?? null]),
        selection: (id: string, ids?: unknown) => port('session.selection', [id, ids ?? null]),
      };
    }
    if (grants.has(CAP_VIEW_CAPTURE)) ctx.capture = (request: unknown) => port('capture', [request]);
    return Object.freeze(ctx);
  };

  const onLoad = async (m: Extract<HostToWorker, { t: 'load' }>): Promise<void> => {
    pluginId = m.pluginId;
    grants = new Set(m.grants);
    try {
      handlers = await opts.loadModule(m.code);
      const names = Object.keys(handlers).filter((k) => typeof handlers[k] === 'function');
      post({ t: 'loaded', ok: true, exports: names });
    } catch (e) {
      post({ t: 'loaded', ok: false, error: errText(e), exports: [] });
    }
  };

  const onCall = async (m: Extract<HostToWorker, { t: 'call' }>): Promise<void> => {
    const fn = handlers[m.handler];
    if (typeof fn !== 'function') {
      // `activate` é opcional: o host o chama sempre ao ativar, e a falta dele não é erro.
      if (m.handler === 'activate') {
        post({ t: 'result', id: m.id, ok: true, value: null });
        return;
      }
      post({ t: 'result', id: m.id, ok: false, error: `handler inexistente: ${m.handler}` });
      return;
    }
    try {
      const value = await (fn as (...a: unknown[]) => unknown)(buildCtx(), ...m.args);
      post({ t: 'result', id: m.id, ok: true, value: value === undefined ? null : value });
    } catch (e) {
      post({ t: 'result', id: m.id, ok: false, error: errText(e) });
    }
  };

  const handleEvent = async (m: Extract<HostToWorker, { t: 'event' }>): Promise<void> => {
    try {
      const set = eventSubs.get(m.event);
      const commands: unknown[] = [];
      let label: string | undefined;
      if (set) {
        const base = (m.payload && typeof m.payload === 'object' ? m.payload : {}) as Record<string, unknown>;
        const change = { ...base, kind: m.event } as unknown as ModelChange;
        for (const handler of [...set]) {
          try {
            const raw = await handler(change);
            if (raw && typeof raw === 'object' && Array.isArray((raw as { commands?: unknown }).commands)) {
              const r = raw as { commands: unknown[]; label?: unknown };
              for (const c of r.commands) commands.push(c);
              if (typeof r.label === 'string' && r.label.trim()) label = r.label.trim();
            }
          } catch (e) {
            post({ t: 'log', level: 'warn', text: `ouvinte de ${m.event} falhou: ${errText(e)}` });
          }
        }
      }
      const value = commands.length > 0 ? { commands, ...(label ? { label } : {}) } : null;
      post({ t: 'event.result', id: m.id, ok: true, value });
    } catch (e) {
      post({ t: 'event.result', id: m.id, ok: false, error: errText(e) });
    }
  };

  const handle = (m: HostToWorker): void => {
    if (m.t === 'load') void onLoad(m);
    else if (m.t === 'call') void onCall(m);
    else if (m.t === 'event') void handleEvent(m);
    else if (m.t === 'job.started') {
      const p = jobStarts.get(m.reqId);
      if (!p) return;
      jobStarts.delete(m.reqId);
      if (m.ok && typeof m.id === 'string') p.resolve(m.id);
      else p.reject(new Error(String(m.error ?? 'tarefa recusada pelo host')));
    } else if (m.t === 'job.cancel') {
      const rec = jobs.get(m.id);
      if (rec) {
        rec.cancelled = true;
        rec.controller.abort(new Error('cancelado'));
      }
    } else if (m.t === 'reply') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m.value);
      else p.reject(new Error(m.error ?? 'erro do host'));
    }
  };

  opts.harden?.();
  scope.onmessage = (e) => handle(e.data as HostToWorker);
  // O script não deve forjar mensagens ao host: o canal fica só com a função capturada acima.
  try {
    Object.defineProperty(scope, 'postMessage', { value: () => undefined, configurable: false, writable: false });
  } catch {
    /* escopo de teste pode não permitir */
  }
}

function errText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 500);
}
