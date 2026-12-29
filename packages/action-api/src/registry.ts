/** Registro único de ações: a faixa, o diálogo, o suplemento e o agente executam a MESMA definição. */

import { validateParams } from './params.ts';
import {
  ActionError,
  ACTION_GROUPS,
  ACTION_PERMISSIONS,
  type ActionContext,
  type ActionDef,
  type ActionResult,
  type ActionGroup,
  type Bilingual,
  type DescribedAction,
  type JsonValue,
} from './types.ts';

/** Ação do host: `nivel.criar` (pelo menos um ponto). */
const ID_HOST = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/;
/** Id de suplemento do repositório: `dev.hestia.assistente-ia`, `com.minhaempresa.nome`. */
const ID_PLUGIN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const ID_ACAO = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/;

/**
 * Motivo pelo qual o id não serve, ou `null`.
 * Ação do host é `grupo.verbo`; ação contribuída é `<pluginId>:<id>` (namespace obrigatório).
 */
export function actionIdIssue(id: string): string | null {
  if (ID_HOST.test(id)) return null;
  const corte = id.indexOf(':');
  if (corte > 0) {
    const plugin = id.slice(0, corte);
    const acao = id.slice(corte + 1);
    if (ID_PLUGIN.test(plugin) && ID_ACAO.test(acao)) return null;
  }
  return `id inválido: "${id}" (host: "nivel.criar"; suplemento: "<pluginId>:<id>")`;
}

/** Permissão exigida por um grupo de ação. */
export function permissionOf(group: ActionGroup): string {
  return ACTION_PERMISSIONS[group];
}

/** Ação contribuída por suplemento (id com `:`), ou `null` se for do host. */
export function ownerOfAction(id: string): string | null {
  const corte = id.indexOf(':');
  return corte > 0 ? id.slice(0, corte) : null;
}

export interface ActionRegistry {
  register(def: ActionDef): void;
  registerAll(defs: readonly ActionDef[]): void;
  get(id: string): ActionDef | undefined;
  has(id: string): boolean;
  /** Catálogo público, ordenado por id. */
  list(): readonly DescribedAction[];
  describe(id: string): DescribedAction | undefined;
  /** Executa: id → parâmetros validados → `run`. Nunca aplica comandos (quem aplica é o host). */
  run(id: string, params: unknown, ctx: ActionContext): Promise<ActionResult>;
}

function notaPadrao(def: ActionDef): Bilingual {
  if (def.description?.pt?.trim() && def.description?.en?.trim()) return def.description;
  return {
    pt: `Use quando precisar desta ação (${def.title.pt}); confira o resultado no projeto.`,
    en: `Use when this action (${def.title.en}) is needed; check the result in the project.`,
  };
}

function descrever(def: ActionDef): DescribedAction {
  return {
    id: def.id,
    group: def.group,
    permission: permissionOf(def.group),
    title: def.title,
    ...(def.description ? { description: def.description } : {}),
    note: def.note ?? notaPadrao(def),
    ...(def.params ? { params: def.params } : {}),
    mutates: def.mutates,
  };
}

function conferirDefinicao(def: ActionDef): void {
  const problema = actionIdIssue(def.id);
  if (problema) throw new ActionError('bad_id', problema);
  if (def.headless !== true) throw new ActionError('not_headless', `"${def.id}" precisa ser headless para entrar no registro`);
  if (!ACTION_GROUPS.includes(def.group)) throw new ActionError('bad_id', `"${def.id}": grupo inválido "${String(def.group)}"`);
  if (!def.title?.pt?.trim() || !def.title?.en?.trim()) throw new ActionError('bad_id', `"${def.id}": título pt/en obrigatório`);
  if (def.group === 'query' && def.mutates) throw new ActionError('bad_id', `"${def.id}": consulta não pode mutar`);
}

function normalizar(saida: ActionResult | undefined): ActionResult {
  if (saida === undefined) return {};
  if (saida.commands !== undefined && !Array.isArray(saida.commands)) {
    throw new ActionError('internal', 'resultado inválido: `commands` não é lista');
  }
  return saida;
}

export function createActionRegistry(iniciais: readonly ActionDef[] = []): ActionRegistry {
  const acoes = new Map<string, ActionDef>();

  const register = (def: ActionDef): void => {
    conferirDefinicao(def);
    if (acoes.has(def.id)) throw new ActionError('duplicate', `ação duplicada: "${def.id}"`);
    acoes.set(def.id, def.note ? def : { ...def, note: notaPadrao(def) });
  };

  const registry: ActionRegistry = {
    register,
    registerAll(defs) {
      for (const def of defs) register(def);
    },
    get: (id) => acoes.get(id),
    has: (id) => acoes.has(id),
    list: () => [...acoes.values()].sort((a, b) => a.id.localeCompare(b.id)).map(descrever),
    describe: (id) => {
      const def = acoes.get(id);
      return def ? descrever(def) : undefined;
    },
    async run(id, params, ctx) {
      const def = acoes.get(id);
      if (!def) throw new ActionError('not_found', `ação desconhecida: "${id}"`);
      const entrada = params ?? {};
      const problemas = validateParams(def.params, entrada);
      if (problemas.length > 0) {
        throw new ActionError('invalid_params', problemas.map((p) => p.message).join('; '), {
          issues: problemas.map((p) => ({ path: p.path, message: p.message })),
        });
      }
      try {
        return normalizar(await def.run(ctx, entrada as Readonly<Record<string, JsonValue>>));
      } catch (erro) {
        if (erro instanceof ActionError) throw erro;
        throw new ActionError('internal', `"${id}" falhou: ${erro instanceof Error ? erro.message : String(erro)}`);
      }
    },
  };

  registry.registerAll(iniciais);
  return registry;
}
