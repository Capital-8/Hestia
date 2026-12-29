/**
 * Eventos do modelo e updaters de plugins (docs/plugins/11-plataforma.md, capability `events.model`).
 * Aqui só há o contrato, a validação de payloads/reacões e o portão de permissões: nada de React, store nem
 * `@hestia/model`. O broker do host vive em `apps/web/src/plugins/modelEvents.ts` e implementa `EventsPort`;
 * a sessão do plugin (Worker/processo externo) expõe `PluginEventsApi` em `ctx.events`.
 */

import { PermissionDeniedError } from './modelPort.ts';
import { CAP_MODEL_READ, type CapabilityV2 } from './permissions.ts';

/** Eventos que o plugin pode assinar em `ctx.events.on(kind, fn)`. */
export type ModelEventKind =
  | 'model.change'
  | 'model.commit'
  | 'model.undo'
  | 'model.redo'
  | 'document.open'
  | 'document.save';

export const MODEL_EVENT_KINDS: readonly ModelEventKind[] = Object.freeze([
  'model.change',
  'model.commit',
  'model.undo',
  'model.redo',
  'document.open',
  'document.save',
]);

export function isModelEventKind(x: unknown): x is ModelEventKind {
  return typeof x === 'string' && (MODEL_EVENT_KINDS as readonly string[]).includes(x);
}

/** Quem originou a alteração/evento. */
export type ModelEventOrigin = 'user' | 'plugin' | 'remote' | 'undo' | 'redo' | 'load' | 'save';

export const MODEL_EVENT_ORIGINS: readonly ModelEventOrigin[] = Object.freeze([
  'user',
  'plugin',
  'remote',
  'undo',
  'redo',
  'load',
  'save',
]);

export function isModelEventOrigin(x: unknown): x is ModelEventOrigin {
  return typeof x === 'string' && (MODEL_EVENT_ORIGINS as readonly string[]).includes(x);
}

/** Evento completo entregue ao plugin: `kind` é o nome assinado em `ctx.events.on`. */
export interface ModelChange {
  kind: ModelEventKind;
  version: number;
  label?: string;
  touchedIds?: string[];
  origin: ModelEventOrigin;
  /** Preenchido quando `origin === 'plugin'` (plugin autor da alteração). */
  pluginId?: string;
  /** true em commit/save/open/undo/redo/remote; false em `model.change` incremental. */
  committed: boolean;
}

/** Parte do evento transportada separadamente do nome em `deliver(pluginId, event, payload)`. */
export type ModelEventPayload = Omit<ModelChange, 'kind'>;

/** Reação opcional devolvida por um ouvinte: o host valida e aplica como UM passo de desfazer. */
export interface ModelReaction {
  commands: unknown[];
  label?: string;
}

export type ModelReactionValidation =
  | { ok: true; reaction: ModelReaction | null }
  | { ok: false; error: string };

export const MODEL_EVENT_LIMITS = {
  maxLabelChars: 200,
  maxPluginIdChars: 100,
  maxTouchedIds: 10_000,
  maxListenersPerPlugin: 64,
} as const;

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** Valida o payload vindo do host (broker) antes de entregar ao plugin. Recusa formatos inesperados. */
export function isModelEventPayload(raw: unknown): raw is ModelEventPayload {
  if (!isPlainObject(raw)) return false;
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 0) return false;
  if (!isModelEventOrigin(raw.origin)) return false;
  if (typeof raw.committed !== 'boolean') return false;
  if (raw.label !== undefined && (typeof raw.label !== 'string' || raw.label.length > MODEL_EVENT_LIMITS.maxLabelChars)) return false;
  if (
    raw.pluginId !== undefined &&
    (typeof raw.pluginId !== 'string' || raw.pluginId.length === 0 || raw.pluginId.length > MODEL_EVENT_LIMITS.maxPluginIdChars)
  ) {
    return false;
  }
  if (raw.touchedIds !== undefined) {
    if (!Array.isArray(raw.touchedIds) || raw.touchedIds.length > MODEL_EVENT_LIMITS.maxTouchedIds) return false;
    if (!raw.touchedIds.every((id) => typeof id === 'string' && id.length <= 200)) return false;
  }
  return true;
}

/**
 * Valida a reação devolvida por um ouvinte. `null`/`undefined` = sem reação. Objeto sem `commands` ou com
 * `commands` que não é lista é recusado (e o host não aplica nada).
 */
export function validateModelReaction(raw: unknown): ModelReactionValidation {
  if (raw === null || raw === undefined) return { ok: true, reaction: null };
  if (!isPlainObject(raw)) return { ok: false, error: 'Reação precisa ser um objeto { commands, label }.' };
  const commands = raw.commands;
  if (!Array.isArray(commands)) return { ok: false, error: 'Reação sem "commands" (lista de comandos).' };
  let label: string | undefined;
  if (raw.label !== undefined) {
    if (typeof raw.label !== 'string') return { ok: false, error: 'O "label" da reação precisa ser texto.' };
    const trimmed = raw.label.trim();
    if (trimmed.length > MODEL_EVENT_LIMITS.maxLabelChars) {
      return { ok: false, error: `O "label" da reação passa de ${MODEL_EVENT_LIMITS.maxLabelChars} caracteres.` };
    }
    if (trimmed.length > 0) label = trimmed;
  }
  return { ok: true, reaction: label !== undefined ? { commands, label } : { commands } };
}

/** Função que o host chama para entregar um evento ao plugin e obter uma reação (ou nada). */
export type ModelEventHandler = (event: ModelEventKind, payload: ModelEventPayload) => unknown | Promise<unknown>;

/**
 * Porta do host para eventos de modelo. O broker (`ModelEventBroker`) implementa: mantém assinaturas por plugin,
 * suprime eco, aplica reações e limpa tudo em `clearPlugin`. O host (ScriptHost / runtime externo) se inscreve
 * por plugin e o handler devolve a reação do script.
 */
export interface EventsPort {
  /** Assina o plugin a um tipo de evento; o handler é chamado a cada entrega e pode devolver `{ commands, label }`. */
  subscribe(pluginId: string, kind: ModelEventKind, handler?: ModelEventHandler): () => void;
  /** Remove assinaturas e estado do plugin (desativar/desinstalar). */
  clearPlugin(pluginId: string): void;
}

/** Vista do plugin sobre os eventos (`ctx.events`). O handler recebe o evento completo (com `kind` e `version`). */
export interface PluginEventsApi {
  /** Assina um evento (`events.model` + `model.read`); devolve a função de cancelamento. */
  on(kind: ModelEventKind, handler: (change: ModelChange) => unknown | Promise<unknown>): () => void;
}

const CAP_EVENTS_MODEL = 'events.model' satisfies CapabilityV2;
const CAP_READ = CAP_MODEL_READ;

/**
 * Portão de permissões do `ctx.events`: confere `events.model` e `model.read` a cada assinatura (e de novo na
 * entrega, caso a concessão tenha sido revogada), fixa o `pluginId` e valida o nome do evento e o handler.
 */
export function pluginEventsApi(port: EventsPort, pluginId: string, granted: () => readonly string[]): PluginEventsApi {
  const has = (cap: CapabilityV2): boolean => granted().includes(cap);
  const need = (cap: CapabilityV2): void => {
    if (!has(cap)) throw new PermissionDeniedError(cap);
  };
  return {
    on(kind, handler) {
      need(CAP_EVENTS_MODEL);
      need(CAP_READ);
      if (!isModelEventKind(kind)) throw new Error(`Evento de modelo desconhecido: ${String(kind).slice(0, 60)}.`);
      if (typeof handler !== 'function') throw new Error('O tratador do evento precisa ser uma função.');
      return port.subscribe(pluginId, kind, (event, payload) => {
        if (!has(CAP_EVENTS_MODEL) || !has(CAP_READ)) return null;
        return handler({ ...payload, kind: event });
      });
    },
  };
}
