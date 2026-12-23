/**
 * RPC 1.2 do servidor WS: respostas do app aos pedidos do bridge e pedidos app→bridge (`chat.*`).
 *
 * Separado de `wsServer.ts` para o transporte continuar sob o teto de 420 linhas. Aqui não há socket: as funções
 * recebem o envelope já parseado e devolvem/entregam envelopes prontos para o `enviar` do servidor.
 */

import { ACTION_ERROR_CODES, ActionError, type ActionErrorCode } from '../../../packages/action-api/src/types.ts';
import { WS_CLOSE, WsFrameError } from './wsFrames.ts';

const RPC = '1.2' as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export interface Pending {
  readonly resolve: (value: unknown) => void;
  readonly reject: (erro: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Resposta do app a um pedido do bridge. Resposta órfã é ignorada; envelope inválido fecha a conexão. */
export function settlePending(valor: Record<string, unknown>, pendentes: Map<string, Pending>): void {
  const id = valor.id;
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) {
    throw new WsFrameError('resposta sem "id" válido', WS_CLOSE.protocol);
  }
  const pendente = pendentes.get(id);
  if (!pendente) return; // resposta órfã (timeout já venceu): não derruba a conexão
  pendentes.delete(id);
  clearTimeout(pendente.timer);
  if (valor.error !== undefined) {
    if (!isRecord(valor.error)) throw new WsFrameError('"error" precisa ser objeto', WS_CLOSE.protocol);
    const code = valor.error.code;
    const message = valor.error.message;
    if (typeof code !== 'string' || !code || typeof message !== 'string') {
      throw new WsFrameError('"error" precisa de code e message em texto', WS_CLOSE.protocol);
    }
    const conhecido = (ACTION_ERROR_CODES as readonly string[]).includes(code) ? (code as ActionErrorCode) : 'internal';
    pendente.reject(
      new ActionError(conhecido, `o app recusou a operação (${code}): ${message}`, {
        appCode: code,
        ...(valor.error.details === undefined ? {} : { appDetails: valor.error.details }),
      }),
    );
    return;
  }
  if (!('result' in valor)) {
    throw new WsFrameError('resposta sem "result" nem "error"', WS_CLOSE.protocol);
  }
  pendente.resolve(valor.result);
}

/** Atende um `request` iniciado pelo app (`chat.info`, `chat.send`, `chat.cancel`...). */
export type RpcHandler = (
  method: string,
  params: Readonly<Record<string, unknown>>,
) => Promise<unknown> | unknown;

/** Frame de evento servidor→app (`{rpc:"1.2", event, data}`). */
export function eventFrame(name: string, data: unknown): Record<string, unknown> {
  return { rpc: RPC, event: name, ...(data === undefined ? {} : { data }) };
}

function erroFrame(id: string, code: string, message: string): Record<string, unknown> {
  return { rpc: RPC, id, error: { code, message } };
}

/**
 * Pedidos app→bridge. O envelope inválido (sem `id`/`method`) fecha a conexão (`WsFrameError`); erro do handler
 * vira `{error}` na resposta, sem derrubar o pareamento.
 */
export class RpcInbound {
  private handler: RpcHandler | undefined;

  constructor(handler?: RpcHandler) {
    this.handler = handler;
  }

  setHandler(handler: RpcHandler | undefined): void {
    this.handler = handler;
  }

  dispatch(valor: Record<string, unknown>, enviar: (quadro: object) => void): void {
    const id = valor.id;
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) {
      throw new WsFrameError('pedido sem "id" válido', WS_CLOSE.protocol);
    }
    const method = valor.method;
    if (typeof method !== 'string' || method.length === 0 || method.length > 64) {
      enviar(erroFrame(id, 'invalid_params', '"method" deve ter 1..64 caracteres'));
      return;
    }
    const params = valor.params === undefined ? {} : valor.params;
    if (!isRecord(params)) {
      enviar(erroFrame(id, 'invalid_params', '"params" deve ser objeto'));
      return;
    }
    const handler = this.handler;
    if (!handler) {
      enviar(erroFrame(id, 'not_found', `método RPC desconhecido: "${method}"`));
      return;
    }
    void Promise.resolve()
      .then(() => handler(method, params))
      .then(
        (result) => {
          enviar({ rpc: RPC, id, result: result ?? null });
        },
        (erro: unknown) => {
          if (erro instanceof ActionError) enviar(erroFrame(id, erro.code, erro.message));
          else enviar(erroFrame(id, 'internal', erro instanceof Error ? erro.message : String(erro)));
        },
      );
  }
}
