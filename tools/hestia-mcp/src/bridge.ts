/**
 * Fronteira JSON-RPC 2.0 do bridge MCP: `initialize`, `notifications/initialized`, `tools/list`, `tools/call`, `ping`.
 * Usada tanto pelo stdio (`main.ts`) quanto pelos testes em processo.
 */

import { CHAT_EVENT_METHOD, type ChatCriticReport, type ChatEvent } from '../../../packages/action-api/src/chat.ts';
import { normalizarRelatorioCritico } from '../../../packages/action-api/src/chatCore/criticoFiscal.ts';
import { validateParams } from '../../../packages/action-api/src/params.ts';
import type { JsonValue } from '../../../packages/action-api/src/types.ts';
import { ActionError } from '../../../packages/action-api/src/types.ts';
import { ChatService } from './chat.ts';
import { parseChatConfigureRequest } from './chatConfig.ts';
import { parseChatModelsRequest } from './chatModels.ts';
import { parseChatSendRequest } from './chatRequest.ts';
import { executeChatTool, type ChatToolContext, type ChatToolPorts } from './chatTools.ts';
import { HostConnection, type ConnectOptions, type HostKind, type HostTransport } from './host.ts';
import { isRecord, toolError } from './support.ts';
import { TOOLS, toTool } from './tools.ts';

export const PROTOCOL_VERSION = '2024-11-05';
export const SERVER_NAME = 'hestia-mcp';
export const SERVER_VERSION = '0.1.0';
const MAX_PROPOSALS = 32;

export type JsonRpcId = string | number | null;

export interface JsonRpcSuccess {
  readonly jsonrpc: '2.0';
  readonly id: JsonRpcId;
  readonly result: unknown;
}
export interface JsonRpcFailure {
  readonly jsonrpc: '2.0';
  readonly id: JsonRpcId;
  readonly error: { readonly code: number; readonly message: string; readonly data?: unknown };
}
export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure;

export function jsonRpcSuccess(id: JsonRpcId, result: unknown): JsonRpcSuccess {
  return { jsonrpc: '2.0', id, result };
}

export function jsonRpcError(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcFailure {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

function idOf(value: unknown): JsonRpcId {
  return typeof value === 'string' || typeof value === 'number' ? value : null;
}

/** Sink do evento servidor→app (`chat.event`); no modo WS é o `sendEvent` do servidor. */
export type EventSink = (name: string, data: unknown) => void;

export interface BridgeOptions {
  /** Serviço de chat injetável nos testes; padrão lê o ambiente do processo. */
  readonly chat?: ChatService;
}

interface Proposal {
  readonly id: string;
  readonly actionId: string;
  readonly label: string;
  readonly sessionId: string;
  readonly rev: number;
  readonly commands: readonly unknown[];
  readonly result?: JsonValue;
}

function failureFrom(id: JsonRpcId, erro: unknown): JsonRpcFailure {
  if (erro instanceof ActionError) {
    return jsonRpcError(id, -32603, erro.message, { code: erro.code, ...(erro.details ?? {}) });
  }
  return jsonRpcError(id, -32603, erro instanceof Error ? erro.message : String(erro));
}

/** Estado do bridge: sessão única (aberta no initialize), propostas em memória, catálogo e chat. */
export class McpBridge {
  private conn: HostConnection | undefined;
  /** Abertura em andamento: chamadas concorrentes esperam a mesma sessão em vez de abrir outra. */
  private abrindo: Promise<HostConnection> | undefined;
  private proposals: Proposal[] = [];
  private seq = 0;
  private readonly chat: ChatService;
  private eventSink: EventSink | undefined;

  constructor(
    private readonly transport: HostTransport,
    private readonly connectOptions: ConnectOptions = {},
    options: BridgeOptions = {},
  ) {
    this.chat =
      options.chat ??
      new ChatService({
        executeTool: (name, args, contexto) => this.executarFerramentaDoChat(name, args, contexto),
        criticar: () => this.criticarProjeto(),
        capturar: (request) => this.capturarProjeto(request),
        consultar: (kind, params) => this.consultarProjeto(kind, params),
      });
  }

  get kind(): HostKind {
    return this.transport.kind;
  }

  get initialized(): boolean {
    return this.conn !== undefined;
  }

  /** Encerra recursos (servidor WS) e a sessão em memória; idempotente. */
  async dispose(): Promise<void> {
    const conn = this.conn ?? (await this.abrindo?.catch(() => undefined));
    this.conn = undefined;
    this.abrindo = undefined;
    this.chat.dispose();
    // A sessão do agente não pode sobreviver ao bridge: sem isto ela fica aberta no host a cada reconexão.
    if (conn) await conn.transport.closeSession(conn.sessionId).catch(() => undefined);
    await this.transport.dispose?.();
  }

  /**
   * O app pareado caiu: as sessões dele morreram junto e ninguém mais recebe `chat.event`. Para as respostas em
   * andamento (não há quem as veja) e esquece a sessão, para a próxima ferramenta abrir uma nova no app que voltar.
   */
  appDesconectado(): void {
    this.conn = undefined;
    this.chat.dispose();
  }

  /** Registra o destino dos eventos servidor→app (chamado pelo `main` no modo WS). */
  setEventSink(sink: EventSink | undefined): void {
    this.eventSink = sink;
  }

  /**
   * RPC 1.2 iniciado pelo app (`{rpc:"1.2", id, method, params}`). Só o chat vive aqui: as tools do agente são
   * servidas pelo app ao bridge, não o contrário. `chat.send` responde `{threadId}` e segue streamando em
   * `chat.event`; erro de validação vira erro RPC (a stream só começa depois de responder).
   */
  async handleRpc(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<unknown> {
    if (method === 'chat.info') return this.chat.info();
    if (method === 'chat.models') return this.chat.listModels(parseChatModelsRequest(params));
    if (method === 'chat.configure') {
      return this.chat.configure(parseChatConfigureRequest(params));
    }
    if (method === 'chat.send') {
      const pedido = parseChatSendRequest(params);
      // O stream só começa no próximo tick: a resposta `{threadId}` sai antes de qualquer `chat.event`
      // (inclusive o erro síncrono de configuração).
      setTimeout(() => {
        void this.chat.send(pedido, (evento) => this.emitirChat(evento)).catch((erro: unknown) => {
          const msg = erro instanceof Error ? erro.message : String(erro);
          this.emitirChat({ type: 'error', threadId: pedido.threadId, message: msg });
        });
      }, 0);
      return { threadId: pedido.threadId };
    }
    if (method === 'chat.policy') {
      const valor = params.confirmBeforeApply;
      if (typeof valor !== 'boolean') throw new ActionError('invalid_params', '"confirmBeforeApply" deve ser booleano');
      this.chat.politica.definirConfirmarAntes(valor);
      return this.chat.info();
    }
    if (method === 'chat.visual') {
      const valor = params.conferirVisualmente;
      if (typeof valor !== 'boolean') throw new ActionError('invalid_params', '"conferirVisualmente" deve ser booleano');
      this.chat.definirConferirVisual(valor);
      return { conferirVisualmente: this.chat.conferirVisualmenteAtivo };
    }
    if (method === 'chat.decide') {
      const proposalId = params.proposalId;
      if (typeof proposalId !== 'string' || proposalId.length === 0 || proposalId.length > 64) {
        throw new ActionError('invalid_params', '"proposalId" deve ter 1..64 caracteres');
      }
      if (typeof params.apply !== 'boolean') throw new ActionError('invalid_params', '"apply" deve ser booleano');
      return { decided: this.chat.politica.decidir(proposalId, params.apply) };
    }
    if (method === 'chat.undo') {
      const conn = await this.garantirConexao();
      return conn.transport.undo(conn.sessionId);
    }
    if (method === 'chat.cancel') {
      const threadId = params.threadId;
      if (typeof threadId !== 'string' || threadId.length === 0 || threadId.length > 128) {
        throw new ActionError('invalid_params', '"threadId" deve ter 1..128 caracteres');
      }
      this.chat.cancel(threadId);
      return { threadId, cancelled: true };
    }
    throw new ActionError('not_found', `método RPC desconhecido: "${method}"`);
  }

  private emitirChat(evento: ChatEvent): void {
    if (evento.type === 'error') {
      process.stderr.write(`[hestia-mcp] erro no chat (${evento.threadId}): ${evento.message}\n`);
    }
    this.eventSink?.(CHAT_EVENT_METHOD, evento);
  }

  /** Executor do chat: abre a sessão do app sob demanda (o chat pode rodar antes de um cliente MCP inicializar). */
  private async executarFerramentaDoChat(name: string, args: unknown, contexto?: ChatToolContext): Promise<unknown> {
    const conn = await this.garantirConexao();
    return executeChatTool(name, args, this.portasDoChat(conn, contexto));
  }

  private async capturarProjeto(request: Parameters<HostTransport['capture']>[0]) {
    const conn = await this.garantirConexao();
    return conn.transport.capture(request);
  }

  private async consultarProjeto(kind: string, params: Readonly<Record<string, JsonValue>>) {
    const conn = await this.garantirConexao();
    const transport = conn.transport;
    return transport.query
      ? transport.query(kind, params)
      : (await transport.runAction(conn.sessionId, kind, params)).result;
  }

  private async criticarProjeto(): Promise<ChatCriticReport | null> {
    try {
      const conn = await this.garantirConexao();
      const transport = conn.transport;
      const bruto = transport.query
        ? await transport.query('projeto.criticar', {})
        : (await transport.runAction(conn.sessionId, 'projeto.criticar', {})).result;
      return normalizarRelatorioCritico(bruto);
    } catch {
      return null;
    }
  }

  /** Sessão única do bridge (idempotente e serializada); sem app pareado, o transporte lança erro com instrução clara. */
  private garantirConexao(): Promise<HostConnection> {
    this.abrindo ??= this.abrirConexao().finally(() => {
      this.abrindo = undefined;
    });
    return this.abrindo;
  }

  private async abrirConexao(): Promise<HostConnection> {
    const atual = this.conn;
    if (atual) {
      try {
        // A aba pode ter recarregado e perdido as sessões do app: confere antes de reusar `ses_N`.
        await atual.transport.info(atual.sessionId);
        return atual;
      } catch {
        this.conn = undefined;
        // Se a sessão ainda existir (falha só de rede), fecha para não deixar fantasma; se sumiu, o erro é ignorado.
        await atual.transport.closeSession(atual.sessionId).catch(() => undefined);
      }
    }
    this.conn = await HostConnection.connect(this.transport, this.connectOptions);
    return this.conn;
  }

  /** Portas das ferramentas do chat sobre a sessão única do bridge (mesmo caminho de escrita das tools MCP). */
  private portasDoChat(conn: HostConnection, contexto?: ChatToolContext): ChatToolPorts {
    const transport = conn.transport;
    return {
      query: (kind, params) =>
        transport.query
          ? transport.query(kind, params)
          : transport.runAction(conn.sessionId, kind, params).then((saida) => saida.result),
      listActions: () => transport.listActions(),
      describeAction: (id) => transport.describeAction(id),
      runAction: (id, params) => transport.runAction(conn.sessionId, id, params),
      apply: (id, commands, options) =>
        transport.apply(conn.sessionId, options.dryRun ? `${id} (ensaio)` : id, commands, options),
      capture: (request) => transport.capture(request),
      undo: () => transport.undo(conn.sessionId),
      ...(contexto ? { contexto } : {}),
    };
  }

  async handle(mensagem: unknown): Promise<JsonRpcResponse | null> {
    if (!isRecord(mensagem)) return jsonRpcError(null, -32600, 'requisição inválida');
    const id = idOf(mensagem.id);
    const method = mensagem.method;
    if (typeof method !== 'string') return jsonRpcError(id, -32600, 'método ausente');
    if (method.startsWith('notifications/')) return null;
    if (mensagem.id === undefined) return null;
    if (method === 'initialize') {
      try {
        return jsonRpcSuccess(id, await this.initialize());
      } catch (erro) {
        return failureFrom(id, erro);
      }
    }
    if (method === 'ping') return jsonRpcSuccess(id, {});
    if (method === 'tools/list') return jsonRpcSuccess(id, { tools: TOOLS.map(toTool) });
    if (method === 'tools/call') return this.callTool(id, mensagem.params);
    return jsonRpcError(id, -32601, `método desconhecido: "${method}"`);
  }

  /** Abre a sessão UMA vez (idempotente) e devolve a negociação MCP. */
  private async initialize(): Promise<Record<string, unknown>> {
    await this.garantirConexao();
    return {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      instructions:
        'Bridge de ações do Hestia. Descubra com `schema`, leia com `query`/`capture`, ensaie com `action` ' +
        '(dryRun) e grave com `apply`. Toda escrita é um lote atômico que `undo` desfaz.',
    };
  }

  private async callTool(id: JsonRpcId, params: unknown): Promise<JsonRpcResponse> {
    if (!isRecord(params)) return jsonRpcError(id, -32602, 'params de tools/call ausente');
    const nome = params.name;
    if (typeof nome !== 'string') return jsonRpcError(id, -32602, '"name" da tool ausente');
    const def = TOOLS.find((tool) => tool.name === nome);
    if (!def) return jsonRpcError(id, -32602, `ferramenta desconhecida: "${nome}"`);
    const bruto = params.arguments === undefined ? {} : params.arguments;
    const problemas = validateParams(def.inputSchema, bruto);
    if (problemas.length > 0) return jsonRpcError(id, -32602, 'argumentos inválidos', { issues: problemas });
    const conn = this.conn;
    if (!conn) return jsonRpcError(id, -32002, 'servidor não inicializado: chame initialize');
    try {
      const resultado = await def.run({
        bridge: this,
        conn,
        args: bruto as Readonly<Record<string, JsonValue>>,
      });
      return jsonRpcSuccess(id, resultado);
    } catch (erro) {
      if (erro instanceof ActionError) return jsonRpcSuccess(id, toolError(erro));
      const interno = new ActionError('internal', erro instanceof Error ? erro.message : String(erro));
      return jsonRpcSuccess(id, toolError(interno));
    }
  }

  addProposal(input: Omit<Proposal, 'id'>): Proposal {
    this.seq += 1;
    // Id inclui a sessão: propostas de bridges/sessões diferentes nunca colidem num lote errado.
    const proposta: Proposal = { id: `prop_${this.seq}_${input.sessionId}`, ...input };
    this.proposals.push(proposta);
    if (this.proposals.length > MAX_PROPOSALS) this.proposals.shift();
    return proposta;
  }

  findProposal(id: string): Proposal | undefined {
    return this.proposals.find((proposta) => proposta.id === id);
  }

  dropProposal(id: string): void {
    this.proposals = this.proposals.filter((proposta) => proposta.id !== id);
  }
}
