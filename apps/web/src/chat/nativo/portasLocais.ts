/**
 * Portas locais do registro de ações para o chat nativo no app (0.2.9 · E1).
 *
 * Chama `createRpcHandlers` diretamente em memória, numa sessão isolada (`createSessionService`),
 * preservando ensaio obrigatório, agrupamento por pedido em um único passo de Desfazer e guarda `undo_not_mine`.
 */

import {
  ActionError,
  normalizarRelatorioCritico,
  type ApplyOptions,
  type ApplyResult,
  type ChatToolPorts,
  type DescribedAction,
  type JsonValue,
  type UndoResult,
} from '@hestia/action-api';
import type { RehearsalDiff } from '../../actions/preview.ts';
import { createSessionService } from '../../session/host.ts';
import { createRpcHandlers, portasDoApp, type RpcPorts } from '../../session/rpcHandlers.ts';

function codigoDeApply(erro: ActionError): Extract<ApplyResult, { ok: false }>['code'] {
  if (erro.code === 'conflict' || erro.code === 'invalid_params' || erro.code === 'forbidden') return erro.code;
  return 'internal';
}

export function criarPortasLocais(criarRpc?: (sessoes: ReturnType<typeof createSessionService>) => RpcPorts): Omit<ChatToolPorts, 'contexto'> {
  const sessoes = createSessionService();
  const sessao = sessoes.open({ name: 'Arquiteto', agent: 'native' });
  const rpcPorts = criarRpc ? criarRpc(sessoes) : portasDoApp(sessoes);
  const handlers = createRpcHandlers(rpcPorts);
  const chamar = (metodo: string, params: Readonly<Record<string, unknown>> = {}): Promise<unknown> => {
    const handler = handlers[metodo];
    if (!handler) throw new ActionError('not_found', `handler ausente: ${metodo}`);
    return Promise.resolve(handler(params));
  };

  return {
    query: async (kind, params) => {
      const res = (await chamar('query', { sessionId: sessao.id, kind, params })) as { result?: JsonValue };
      return res.result;
    },
    listActions: async () => {
      const res = (await chamar('schema.list')) as { actions: readonly DescribedAction[] };
      return res.actions;
    },
    describeAction: async (id) => {
      try {
        return (await chamar('schema.describe', { id })) as DescribedAction;
      } catch (erro) {
        if (erro instanceof ActionError && erro.code === 'not_found') return undefined;
        throw erro;
      }
    },
    runAction: async (id, params) => {
      const rev = rpcPorts.rev();
      const res = (await chamar('action', { sessionId: sessao.id, id, params })) as {
        commands?: readonly unknown[];
        result?: JsonValue;
      };
      return {
        rev,
        commands: res.commands ?? [],
        ...(res.result !== undefined ? { result: res.result } : {}),
      };
    },
    apply: async (id, commands, options: ApplyOptions): Promise<ApplyResult> => {
      try {
        const res = (await chamar('apply', {
          sessionId: sessao.id,
          label: id,
          commands,
          rev: options.baseRev ?? rpcPorts.rev(),
          ...(options.dryRun !== undefined ? { dryRun: options.dryRun } : {}),
          ...(options.group !== undefined ? { group: options.group } : {}),
        })) as { ok: true; applied: number; rev: number; diff: RehearsalDiff };
        return {
          ok: true,
          applied: res.applied,
          rev: res.rev,
          rehearsal: {
            created: res.diff.created,
            changed: res.diff.changed,
            deleted: res.diff.deleted,
            errors: res.diff.errors,
          },
        };
      } catch (erro) {
        if (erro instanceof ActionError) {
          const rev = typeof erro.details?.rev === 'number' ? erro.details.rev : rpcPorts.rev();
          return { ok: false, code: codigoDeApply(erro), message: erro.message, rev };
        }
        return { ok: false, code: 'internal', message: erro instanceof Error ? erro.message : String(erro), rev: rpcPorts.rev() };
      }
    },
    capture: async (request) => (await chamar('capture', request as unknown as Record<string, unknown>)) as ReturnType<ChatToolPorts['capture']> extends Promise<infer R> ? R : never,
    undo: async (): Promise<UndoResult> => (await chamar('undo', { sessionId: sessao.id })) as UndoResult,
    criticar: async () => {
      try {
        const res = (await chamar('query', { sessionId: sessao.id, kind: 'projeto.criticar', params: {} })) as { result?: JsonValue };
        return normalizarRelatorioCritico(res.result);
      } catch {
        return null;
      }
    },
  };
}
