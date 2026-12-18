/**
 * Broker de eventos do modelo para plugins (`events.model`, docs/plugins/11-plataforma.md, Onda 2).
 * Puro (sem React): recebe um `ProjectStore`, uma função de entrega (`deliver`) e limites; assina
 * `store.subscribeChanges`, mantém as assinaturas por plugin, suprime eco do próprio plugin, não reage a
 * undo/redo/load por padrão, coalesce mudanças e aplica reações `{ commands, label }` como UM passo de desfazer
 * via `applyPluginBatch` (origem plugin + `expectedVersion`). Erros/rejeições são logados e nunca lançados.
 *
 * Integração futura com o Worker (`ScriptHost`): o host chama `broker.subscribe(pluginId, kind, handler)` quando
 * o script registra `ctx.events.on(kind, fn)` e o `handler` (ou a função `deliver` global) conversa com o Worker e
 * devolve a reação. Ao desativar/desinstalar o plugin, chama `broker.clearPlugin(pluginId)`.
 */

import {
  PluginIdIssuer,
  applyPluginBatch,
  type ModelChange as StoreModelChange,
  type PluginBatchResult,
  type ProjectStore,
} from '@hestia/model';
import {
  MODEL_EVENT_LIMITS,
  isModelEventKind,
  isModelEventPayload,
  validateModelReaction,
  type EventsPort,
  type ModelEventKind,
  type ModelEventPayload,
  type ModelEventHandler,
} from '@hestia/plugin-api/src/modelEvents.ts';

export interface ModelEventBrokerLimits {
  /** Profundidade máxima da cadeia de reações (0 = evento original; reações além do limite são descartadas). */
  maxChainDepth: number;
  /** Reações aplicadas por plugin dentro da janela. */
  maxReactionsPerSecond: number;
  reactionRateWindowMs: number;
  maxPendingEvents: number;
  /** Por padrão reações não são aplicadas durante undo/redo/load (eventos ainda podem ser entregues). */
  reactOnUndoRedoLoad: boolean;
}

export const DEFAULT_MODEL_EVENT_LIMITS: Readonly<ModelEventBrokerLimits> = Object.freeze({
  maxChainDepth: 8,
  maxReactionsPerSecond: 20,
  reactionRateWindowMs: 1000,
  maxPendingEvents: 1000,
  reactOnUndoRedoLoad: false,
});

/** Entrega um evento ao plugin (ex.: `ScriptHost` chama o handler do Worker) e devolve a reação ou nada. */
export type ModelEventDeliver = (
  pluginId: string,
  event: ModelEventKind,
  payload: ModelEventPayload,
) => unknown | Promise<unknown>;

/** Aplica a reação do plugin; o padrão usa `applyPluginBatch` com origem plugin e `expectedVersion`. */
export type ModelEventApply = (
  pluginId: string,
  label: string,
  commands: unknown[],
  expectedVersion: number,
) => PluginBatchResult;

export interface ModelEventPluginInfo {
  name?: string;
  dataSchema?: number;
  version?: string;
}

export interface ModelEventBrokerOptions {
  store: ProjectStore;
  /** Callback global de entrega (usado quando a assinatura não trouxe handler próprio). */
  deliver: ModelEventDeliver;
  /** true se o plugin tem `model.write` concedido AGORA (conferido a cada reação). Padrão: false. */
  hasWrite?: (pluginId: string) => boolean;
  /** Aplicação da reação; padrão: `applyPluginBatch` (valida, ensaia, transação, rótulo "<nome>: <label>"). */
  apply?: ModelEventApply;
  /** Emissor de ids do host (para validar ids novos dos comandos da reação). */
  issuer?: { has(pluginId: string, id: string): boolean };
  /** Nome/schema/versão do manifesto instalado (rótulo e dados do plugin). */
  pluginInfo?: (pluginId: string) => ModelEventPluginInfo;
  log?: (level: 'info' | 'warn' | 'error', message: string) => void;
  /** Relógio em ms (injetável para teste do limite por segundo). */
  now?: () => number;
  /** Agendador do flush (padrão `queueMicrotask`; injetável em teste). */
  schedule?: (fn: () => void) => void;
  limits?: Partial<ModelEventBrokerLimits>;
}

interface Subscription {
  pluginId: string;
  kind: ModelEventKind;
  handler?: ModelEventHandler;
}

interface PendingEvent {
  event: ModelEventKind;
  payload: ModelEventPayload;
  depth: number;
}

/** Converte o evento interno do `ProjectStore` no par (evento do plugin, payload). */
export function modelEventFromStoreChange(
  change: StoreModelChange,
): { event: ModelEventKind; payload: ModelEventPayload } | null {
  let event: ModelEventKind;
  switch (change.kind) {
    case 'change':
      event = 'model.change';
      break;
    case 'commit':
      event = 'model.commit';
      break;
    case 'undo':
      event = 'model.undo';
      break;
    case 'redo':
      event = 'model.redo';
      break;
    case 'open':
      event = 'document.open';
      break;
    case 'save':
      event = 'document.save';
      break;
    case 'remote':
      // Alteração remota chega como mudança já confirmada.
      event = 'model.change';
      break;
    default:
      return null;
  }
  const payload: ModelEventPayload = {
    version: change.version,
    origin: change.origin.type,
    committed: change.committed,
    ...(change.label !== undefined ? { label: change.label } : {}),
    ...(change.touchedIds !== undefined ? { touchedIds: change.touchedIds } : {}),
    ...(change.origin.pluginId !== undefined ? { pluginId: change.origin.pluginId } : {}),
  };
  return { event, payload };
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 500);

const defaultLog: NonNullable<ModelEventBrokerOptions['log']> = (level, message) => {
  if (level === 'error') console.error(`[plugin-events] ${message}`);
  else if (level === 'warn') console.warn(`[plugin-events] ${message}`);
};

const clonePayload = (p: ModelEventPayload): ModelEventPayload => ({
  ...p,
  ...(p.touchedIds !== undefined ? { touchedIds: [...p.touchedIds] } : {}),
});

export class ModelEventBroker implements EventsPort {
  private readonly store: ProjectStore;
  private readonly deliverFn: ModelEventDeliver;
  private readonly hasWriteFn: (pluginId: string) => boolean;
  private readonly applyFn: ModelEventApply;
  private readonly logFn: NonNullable<ModelEventBrokerOptions['log']>;
  private readonly now: () => number;
  private readonly schedule: (fn: () => void) => void;
  private readonly limits: ModelEventBrokerLimits;
  private readonly unsubscribeStore: () => void;
  private readonly subscriptions = new Map<string, Set<Subscription>>();
  private readonly reactionTimes = new Map<string, number[]>();
  private readonly pending: PendingEvent[] = [];
  private applyingDepth: number | null = null;
  private flushScheduled = false;
  private flushing: Promise<void> | null = null;
  private disposed = false;

  constructor(o: ModelEventBrokerOptions) {
    this.store = o.store;
    this.deliverFn = o.deliver;
    this.hasWriteFn = o.hasWrite ?? (() => false);
    this.logFn = o.log ?? defaultLog;
    this.now = o.now ?? (() => Date.now());
    this.schedule = o.schedule ?? ((fn) => queueMicrotask(fn));
    this.limits = { ...DEFAULT_MODEL_EVENT_LIMITS, ...(o.limits ?? {}) };
    const issuer = o.issuer ?? new PluginIdIssuer();
    const infoOf: (pluginId: string) => ModelEventPluginInfo =
      o.pluginInfo ?? ((pluginId: string) => ({ name: pluginId }));
    this.applyFn =
      o.apply ??
      ((pluginId, label, commands, expectedVersion) => {
        const info = infoOf(pluginId);
        const name = info.name?.trim() || pluginId;
        return applyPluginBatch(this.store, {
          pluginId,
          label: `${name}: ${label}`,
          commands,
          isIssuedId: (id) => issuer.has(pluginId, id),
          dataSchema: info.dataSchema,
          version: info.version,
          expectedVersion,
        });
      });
    this.unsubscribeStore = this.store.subscribeChanges((change) => this.onStoreChange(change));
  }

  /** Assina um plugin a um ou mais tipos de evento (handler opcional; sem ele usa o `deliver` global). */
  subscribe(pluginId: string, kind: ModelEventKind, handler?: ModelEventHandler): () => void;
  subscribe(pluginId: string, kinds: readonly ModelEventKind[], handler?: ModelEventHandler): () => void;
  subscribe(
    pluginId: string,
    kindOrKinds: ModelEventKind | readonly ModelEventKind[],
    handler?: ModelEventHandler,
  ): () => void {
    if (this.disposed) return () => undefined;
    if (handler !== undefined && typeof handler !== 'function') throw new Error('O handler do evento precisa ser uma função.');
    const kinds = Array.isArray(kindOrKinds) ? kindOrKinds : [kindOrKinds];
    const unsubs: Array<() => void> = [];
    for (const kind of kinds) {
      if (!isModelEventKind(kind)) {
        this.logFn('warn', `Evento de modelo desconhecido ignorado: ${String(kind).slice(0, 60)}.`);
        continue;
      }
      let subs = this.subscriptions.get(pluginId);
      if (!subs) {
        subs = new Set();
        this.subscriptions.set(pluginId, subs);
      }
      if (subs.size >= MODEL_EVENT_LIMITS.maxListenersPerPlugin) {
        this.logFn('warn', `Limite de assinaturas de eventos atingido (plugin ${pluginId}).`);
        continue;
      }
      const sub: Subscription = { pluginId, kind, ...(handler ? { handler } : {}) };
      subs.add(sub);
      unsubs.push(() => {
        const set = this.subscriptions.get(pluginId);
        if (!set) return;
        set.delete(sub);
        if (set.size === 0) this.subscriptions.delete(pluginId);
      });
    }
    return () => {
      for (const u of unsubs) u();
    };
  }

  /** Remove assinaturas e estado (limites) do plugin; eventos já enfileirados não serão entregues a ele. */
  clearPlugin(pluginId: string): void {
    this.subscriptions.delete(pluginId);
    this.reactionTimes.delete(pluginId);
  }

  /** Encerra o broker: cancela a assinatura do store e descarta pendências. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeStore();
    this.subscriptions.clear();
    this.reactionTimes.clear();
    this.pending.length = 0;
  }

  /** Aguarda o processamento das entregas/reactions pendentes (útil em testes e no encerramento). */
  async idle(): Promise<void> {
    for (let i = 0; i < 100_000; i++) {
      if (this.disposed) return;
      if (this.flushing) {
        await this.flushing;
        continue;
      }
      if (this.pending.length === 0) return;
      await this.startFlush();
    }
  }

  private onStoreChange(change: StoreModelChange): void {
    if (this.disposed) return;
    const mapped = modelEventFromStoreChange(change);
    if (!mapped) return;
    if (!isModelEventPayload(mapped.payload)) {
      this.logFn('warn', 'Evento de modelo com payload inválido descartado.');
      return;
    }
    const depth = this.applyingDepth ?? 0;
    if (depth >= this.limits.maxChainDepth) {
      this.logFn('warn', `Cadeia de reações acima do limite (${this.limits.maxChainDepth}); evento descartado.`);
      return;
    }
    if (this.pending.length >= this.limits.maxPendingEvents) {
      this.logFn('warn', `Fila de eventos acima do limite (${this.limits.maxPendingEvents}); evento descartado.`);
      return;
    }
    this.pending.push({ event: mapped.event, payload: mapped.payload, depth });
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushScheduled || this.disposed) return;
    this.flushScheduled = true;
    this.schedule(() => {
      this.flushScheduled = false;
      if (this.disposed) return;
      void this.startFlush();
    });
  }

  private startFlush(): Promise<void> {
    if (this.flushing) return this.flushing;
    const run = async (): Promise<void> => {
      try {
        while (!this.disposed && this.pending.length > 0) {
          const batch = this.takeBatch();
          for (const ev of batch) {
            if (this.disposed) return;
            await this.dispatch(ev);
          }
        }
      } catch (e) {
        this.logFn('error', `Falha ao processar eventos do modelo: ${messageOf(e)}`);
      } finally {
        this.flushing = null;
        if (!this.disposed && this.pending.length > 0) this.scheduleFlush();
      }
    };
    this.flushing = run();
    return this.flushing;
  }

  /** Retira a fila atual, coalescendo `model.change` consecutivos da mesma origem/profundidade. */
  private takeBatch(): PendingEvent[] {
    const raw = this.pending.splice(0, this.pending.length);
    const out: PendingEvent[] = [];
    for (const ev of raw) {
      const last = out[out.length - 1];
      if (
        last &&
        last.event === 'model.change' &&
        ev.event === 'model.change' &&
        last.depth === ev.depth &&
        last.payload.origin === ev.payload.origin &&
        last.payload.pluginId === ev.payload.pluginId
      ) {
        const touched = new Set<string>([...(last.payload.touchedIds ?? []), ...(ev.payload.touchedIds ?? [])]);
        const label = ev.payload.label ?? last.payload.label;
        last.payload = {
          ...ev.payload,
          ...(label !== undefined ? { label } : {}),
          ...(touched.size > 0 ? { touchedIds: [...touched] } : {}),
        };
        // O payload coalescido herda a confirmação se algum dos parciais já estava confirmado.
        last.payload.committed = last.payload.committed || ev.payload.committed;
        continue;
      }
      out.push({ event: ev.event, payload: { ...ev.payload }, depth: ev.depth });
    }
    return out;
  }

  private async dispatch(ev: PendingEvent): Promise<void> {
    if (ev.depth >= this.limits.maxChainDepth) {
      this.logFn('warn', `Cadeia de reações acima do limite (${this.limits.maxChainDepth}); evento descartado.`);
      return;
    }
    const targetPlugins = new Set<string>();
    for (const [pluginId, subs] of this.subscriptions) {
      for (const sub of subs) {
        if (sub.kind === ev.event) {
          targetPlugins.add(pluginId);
          break;
        }
      }
    }
    for (const pluginId of targetPlugins) {
      if (this.disposed) return;
      // Supressão de eco: o plugin não recebe de volta a alteração que ele mesmo originou.
      if (ev.payload.origin === 'plugin' && ev.payload.pluginId === pluginId) continue;
      const subs = this.subscriptions.get(pluginId);
      if (!subs) continue;
      const handlers: ModelEventHandler[] = [];
      let needsGlobalDeliver = false;
      for (const sub of subs) {
        if (sub.kind !== ev.event) continue;
        if (sub.handler) {
          if (!handlers.includes(sub.handler)) handlers.push(sub.handler);
        } else {
          needsGlobalDeliver = true;
        }
      }
      const reactions: unknown[] = [];
      for (const handler of handlers) {
        try {
          reactions.push(await handler(ev.event, clonePayload(ev.payload)));
        } catch (e) {
          this.logFn('warn', `Ouvinte de ${pluginId} falhou em ${ev.event}: ${messageOf(e)}`);
        }
      }
      if (needsGlobalDeliver) {
        try {
          reactions.push(await this.deliverFn(pluginId, ev.event, clonePayload(ev.payload)));
        } catch (e) {
          this.logFn('warn', `Entrega de ${ev.event} a ${pluginId} falhou: ${messageOf(e)}`);
        }
      }
      for (const raw of reactions) {
        if (this.disposed) return;
        this.applyReaction(pluginId, ev, raw);
      }
    }
  }

  private applyReaction(pluginId: string, ev: PendingEvent, raw: unknown): void {
    const checked = validateModelReaction(raw);
    if (!checked.ok) {
      this.logFn('warn', `Reação inválida de ${pluginId} em ${ev.event}: ${checked.error}`);
      return;
    }
    const reaction = checked.reaction;
    if (!reaction || reaction.commands.length === 0) return;
    if (
      !this.limits.reactOnUndoRedoLoad &&
      (ev.payload.origin === 'undo' || ev.payload.origin === 'redo' || ev.payload.origin === 'load')
    ) {
      this.logFn('info', `Reação de ${pluginId} ignorada durante ${ev.event} (origem ${ev.payload.origin}).`);
      return;
    }
    let canWrite = false;
    try {
      canWrite = this.hasWriteFn(pluginId) === true;
    } catch (e) {
      this.logFn('warn', `Falha ao conferir model.write de ${pluginId}: ${messageOf(e)}`);
      return;
    }
    if (!canWrite) {
      this.logFn('warn', `Reação de ${pluginId} recusada em ${ev.event}: falta model.write.`);
      return;
    }
    if (!this.takeReactionSlot(pluginId)) {
      this.logFn('warn', `Reação de ${pluginId} recusada: limite de reações por segundo atingido.`);
      return;
    }
    const label = reaction.label?.trim() || 'reagir';
    const expectedVersion = ev.payload.version;
    this.applyingDepth = ev.depth + 1;
    try {
      const result = this.applyFn(pluginId, label, reaction.commands, expectedVersion);
      if (!result.ok) {
        this.logFn(
          'warn',
          `Reação de ${pluginId} em ${ev.event} recusada (${result.index}): ${result.error}`,
        );
      }
    } catch (e) {
      this.logFn('error', `Erro ao aplicar reação de ${pluginId} em ${ev.event}: ${messageOf(e)}`);
    } finally {
      this.applyingDepth = null;
    }
  }

  private takeReactionSlot(pluginId: string): boolean {
    const t = this.now();
    const window = Math.max(1, this.limits.reactionRateWindowMs);
    const times = (this.reactionTimes.get(pluginId) ?? []).filter((x) => t - x < window && x <= t);
    if (times.length >= this.limits.maxReactionsPerSecond) {
      this.reactionTimes.set(pluginId, times);
      return false;
    }
    times.push(t);
    this.reactionTimes.set(pluginId, times);
    return true;
  }
}
