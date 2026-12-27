/**
 * Fronteira JSON-RPC 2.0 do bridge MCP: `initialize`, `notifications/initialized`, `tools/list`, `tools/call`, `ping`.
 * Usada tanto pelo stdio (`main.ts`) quanto pelos testes em processo.
 */

import { CHAT_EVENT_METHOD, type ChatCriticReport, type ChatEvent, type ChatResultadoPedido } from '../../../packages/action-api/src/chat.ts';
import { normalizarRelatorioCritico } from '../../../packages/action-api/src/chatCore/criticoFiscal.ts';
import { validateParams } from '../../../packages/action-api/src/params.ts';
import type { JsonValue } from '../../../packages/action-api/src/types.ts';
import { ActionError } from '../../../packages/action-api/src/types.ts';
import { MCP_INSTRUCTIONS, getPrompt, listPrompts, listResources, mcpCapabilities, readResource } from './arquiteto.ts';
import { ChatService } from './chat.ts';
import { parseChatConfigureRequest } from './chatConfig.ts';
import { parseChatModelsRequest } from './chatModels.ts';
import { parseChatSendRequest, parseReferenceCard } from './chatRequest.ts';
import { executeChatTool, type ChatProposta, type ChatToolContext, type ChatToolPorts } from './chatTools.ts';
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

/** Sink do evento servidor→app (`chat.event`); no modo WS é o `sendEvent` do servidor. `false` = ninguém recebeu. */
export type EventSink = (name: string, data: unknown) => unknown;

export interface BridgeOptions {
  /** Serviço de chat injetável nos testes; padrão lê o ambiente do processo. */
  readonly chat?: ChatService;
  /** Quanto uma ferramenta espera o app parear antes de desistir (ms). */
  readonly esperaAppMs?: number;
}

interface Proposal {
  readonly id: string;
  readonly actionId: string;
  readonly label: string;
  readonly sessionId: string;
  readonly rev: number;
  readonly commands: readonly unknown[];
  /** Parâmetros da ação ensaiada: o cartão do `apply` diz o mesmo que o da ação direta. */
  readonly params?: Readonly<Record<string, JsonValue>>;
  readonly result?: JsonValue;
  /** Resumo curto do diff para o cartão e para o resultado. */
  readonly summary?: string;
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
  private readonly esperaAppMs: number;
  private eventSink: EventSink | undefined;
  /** initialize já negociou, mesmo sem app pareado (sessão abre na primeira ferramenta). */
  private negociado = false;
  /** O cliente MCP já negociou o protocolo (permanece mesmo se o app pareado cair depois). */
  private mcpNegociado = false;
  /** Pedido de escrita em curso (as tools são atendidas uma de cada vez). */
  private pedido: { proposalId: string; proposta: ChatProposta; vencido: boolean } | undefined;
  private readonly decididos = new Set<string>();
  /** Pedidos gravados, para o registro dizer qual foi desfeito. */
  private readonly aplicados: ChatProposta[] = [];
  private seqPedido = 0;
  /** Nome do cliente MCP (clientInfo.name) para a sessão deixar de aparecer como "opencode". */
  private nomeCliente: string | undefined;
  /** Confirmações abertas de escritas das tools MCP; canceladas se o app cair. */
  private readonly confirmacoes = new Set<AbortController>();

  constructor(
    private readonly transport: HostTransport,
    private readonly connectOptions: ConnectOptions = {},
    options: BridgeOptions = {},
  ) {
    this.esperaAppMs = options.esperaAppMs ?? 3000;
    this.chat =
      options.chat ??
      new ChatService({
        executeTool: (name, args, contexto) => this.executarFerramentaDoChat(name, args, contexto),
        criticar: () => this.criticarProjeto(),
        capturar: (request) => this.capturarProjeto(request),
        consultar: (kind, params) => this.consultarProjeto(kind, params),
        executarAcaoLeitura: (id, params) => this.executarAcaoLeituraProjeto(id, params),
        reverterFamilia: (snapshot, group) => this.reverterFamiliaProjeto(snapshot, group),
      });
  }

  get kind(): HostKind {
    return this.transport.kind;
  }

  get initialized(): boolean {
    return this.negociado || this.conn !== undefined;
  }

  /** Encerra recursos (servidor WS) e a sessão em memória; idempotente. */
  async dispose(): Promise<void> {
    for (const c of this.confirmacoes) c.abort();
    this.confirmacoes.clear();
    const conn = this.conn ?? (await this.abrindo?.catch(() => undefined));
    this.conn = undefined;
    this.abrindo = undefined;
    this.negociado = false;
    this.mcpNegociado = false;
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
    this.negociado = false;
    for (const c of this.confirmacoes) c.abort();
    this.confirmacoes.clear();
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
    if (method === 'chat.movelPrefs') {
      const patch: Record<string, boolean | number> = {};
      if (typeof params.confirmStages === 'boolean') patch.confirmStages = params.confirmStages;
      if (typeof params.webSearchEnabled === 'boolean') patch.webSearchEnabled = params.webSearchEnabled;
      if (typeof params.webSearchConsentAccepted === 'boolean') patch.webSearchConsentAccepted = params.webSearchConsentAccepted;
      if (typeof params.separateReviewEnabled === 'boolean') patch.separateReviewEnabled = params.separateReviewEnabled;
      if (typeof params.maxRounds === 'number' && Number.isFinite(params.maxRounds)) patch.maxRounds = Math.max(1, Math.min(8, Math.floor(params.maxRounds)));
      if (typeof params.maxCostUsd === 'number' && Number.isFinite(params.maxCostUsd) && params.maxCostUsd >= 0.01) patch.maxCostUsd = params.maxCostUsd;
      return this.chat.definirMovelPrefs(patch);
    }
    if (method === 'chat.stageDecide') {
      const stageId = params.stageId;
      if (typeof stageId !== 'string' || !stageId.trim()) throw new ActionError('invalid_params', '"stageId" obrigatório');
      if (typeof params.confirmado !== 'boolean') throw new ActionError('invalid_params', '"confirmado" deve ser booleano');
      const correcao = typeof params.correcao === 'string' && params.correcao.trim() ? params.correcao.trim().slice(0, 500) : undefined;
      return { decided: this.chat.etapas.decidir(stageId, { confirmado: params.confirmado, ...(correcao ? { correcao } : {}) }) };
    }
    if (method === 'chat.searchConsentDecide') {
      const consentId = params.consentId;
      if (typeof consentId !== 'string' || !consentId.trim()) throw new ActionError('invalid_params', '"consentId" obrigatório');
      if (typeof params.aceitar !== 'boolean') throw new ActionError('invalid_params', '"aceitar" deve ser booleano');
      return { decided: this.chat.consentimentoBusca.decidir(consentId, params.aceitar) };
    }
    if (method === 'chat.refinoDecide') {
      const threadId = params.threadId;
      if (typeof threadId !== 'string' || !threadId.trim()) throw new ActionError('invalid_params', '"threadId" obrigatório');
      const acao = params.acao === 'aceitar' || params.acao === 'parar' ? params.acao : null;
      if (!acao) throw new ActionError('invalid_params', '"acao" deve ser "aceitar" ou "parar"');
      return { decided: this.chat.decidirRefino(threadId, acao) };
    }
    if (method === 'chat.referencias') {
      const threadId = params.threadId;
      if (typeof threadId !== 'string' || !threadId.trim()) throw new ActionError('invalid_params', '"threadId" obrigatório');
      const card = params.card === null ? null : parseReferenceCard(params.card);
      this.chat.definirReferencias(threadId, card);
      return { ok: true };
    }
    if (method === 'chat.decide') {
      const proposalId = params.proposalId;
      if (typeof proposalId !== 'string' || proposalId.length === 0 || proposalId.length > 64) {
        throw new ActionError('invalid_params', '"proposalId" deve ter 1..64 caracteres');
      }
      if (typeof params.apply !== 'boolean') throw new ActionError('invalid_params', '"apply" deve ser booleano');
      this.decididos.add(proposalId);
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

  private emitirChat(evento: ChatEvent): boolean {
    if (evento.type === 'error') {
      process.stderr.write(`[hestia-mcp] erro no chat (${evento.threadId}): ${evento.message}\n`);
    }
    if (!this.eventSink) return false;
    // Callbacks de teste podem devolver um número (push); só `false` explícito significa não entregue.
    return this.eventSink(CHAT_EVENT_METHOD, evento) !== false;
  }

  /**
   * Pede ao app a confirmação de uma escrita vinda das tools MCP (mesmo cartão do chat). Com a opção desligada, só
   * pergunta quando a proposta é destrutiva (`forcar`). Sem app no modo mock, preserva o comportamento headless dos
   * testes antigos; no modo WS sem app pareado, recusa em vez de aplicar.
   */
  async confirmarGravacao(sessionId: string, proposta: ChatProposta): Promise<boolean> {
    this.seqPedido += 1;
    const pedido = { proposalId: `direto_${this.seqPedido}`, proposta, vencido: false };
    this.pedido = pedido;
    if (!this.chat.politica.confirmarAntes && !proposta.forcar) return true;
    if (!this.eventSink && this.transport.kind !== 'ws') return proposta.forcar !== true;
    if (!this.eventSink) return false;
    const controller = new AbortController();
    this.confirmacoes.add(controller);
    try {
      const contexto = this.chat.politica.contexto(`mcp:${sessionId}`, (evento) => {
        if (evento.type === 'proposal') pedido.proposalId = evento.proposalId;
        if (!this.emitirChat(evento) && evento.type === 'proposal') controller.abort();
      }, controller.signal);
      const autorizado = await contexto.permitir(proposta);
      if (!autorizado) {
        pedido.vencido = !this.decididos.has(pedido.proposalId);
        this.encerrarPedido(pedido.vencido ? 'vencido' : 'recusado');
      }
      return autorizado;
    } finally {
      this.confirmacoes.delete(controller);
      this.decididos.delete(pedido.proposalId);
    }
  }

  /** Conta ao app como terminou o último pedido de escrita, para ficar registrado no painel. */
  encerrarPedido(resultado: ChatResultadoPedido): void {
    const pedido = this.pedido;
    if (!pedido) return;
    if (resultado === 'aplicado') this.aplicados.push(pedido.proposta);
    this.avisarFim(pedido.proposalId, resultado, pedido.proposta);
  }

  registrarDesfeito(): void {
    const proposta = this.aplicados.pop();
    this.seqPedido += 1;
    if (proposta) this.avisarFim(`desfeito_${this.seqPedido}`, 'desfeito', proposta);
  }

  private avisarFim(proposalId: string, resultado: ChatResultadoPedido, proposta: ChatProposta): void {
    const { title, summary, detalhe } = proposta;
    this.emitirChat({
      type: 'proposalEnd',
      threadId: 'mcp',
      proposalId,
      resultado,
      title,
      summary,
      ...(detalhe ? { detalhe } : {}),
    });
  }

  /** Por que a escrita não foi autorizada, dito ao assistente. */
  motivoDaRecusa(): string {
    return this.pedido?.vencido
      ? 'o pedido de confirmação venceu ou foi cancelado sem resposta do usuário; nada foi alterado. Avise o usuário e peça de novo'
      : 'o usuário não autorizou a gravação; nada foi alterado';
  }

  /** O assistente desistiu do pedido: o cartão não pode continuar valendo. */
  cancelarConfirmacoes(): void {
    for (const c of this.confirmacoes) c.abort();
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

  private async executarAcaoLeituraProjeto(id: string, params: Readonly<Record<string, JsonValue>>): Promise<unknown> {
    const conn = await this.garantirConexao();
    return (await conn.transport.runAction(conn.sessionId, id, params)).result;
  }

  private async reverterFamiliaProjeto(snapshot: unknown, group: string): Promise<void> {
    const conn = await this.garantirConexao();
    await conn.transport.apply(
      conn.sessionId,
      'criador.reverter',
      [{ type: 'upsertFamily', family: snapshot }],
      { group },
    );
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
    const base = this.connectOptions;
    const options: ConnectOptions = {
      ...base,
      ...(this.nomeCliente && base.name === undefined ? { name: this.nomeCliente } : {}),
      ...(this.nomeCliente && base.agent === undefined ? { agent: this.nomeCliente } : {}),
    };
    this.conn = await HostConnection.connect(this.transport, options);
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
        return jsonRpcSuccess(id, await this.initialize(mensagem.params));
      } catch (erro) {
        return failureFrom(id, erro);
      }
    }
    if (method === 'ping') return jsonRpcSuccess(id, {});
    if (method === 'tools/list') return jsonRpcSuccess(id, { tools: TOOLS.map(toTool) });
    if (method === 'tools/call') return this.callTool(id, mensagem.params);
    if (method === 'prompts/list') return jsonRpcSuccess(id, { prompts: listPrompts() });
    if (method === 'prompts/get') {
      try {
        return jsonRpcSuccess(id, getPrompt(mensagem.params));
      } catch (erro) {
        return failureFrom(id, erro);
      }
    }
    if (method === 'resources/list') return jsonRpcSuccess(id, { resources: listResources() });
    if (method === 'resources/read') {
      try {
        return jsonRpcSuccess(id, readResource(mensagem.params));
      } catch (erro) {
        return failureFrom(id, erro);
      }
    }
    return jsonRpcError(id, -32601, `método desconhecido: "${method}"`);
  }

  /** Negocia sem exigir app pareado: a sessão abre na primeira ferramenta (e o erro claro é "pareie o app"). */
  private async initialize(params: unknown): Promise<Record<string, unknown>> {
    if (isRecord(params) && isRecord(params.clientInfo) && typeof params.clientInfo.name === 'string') {
      const nome = params.clientInfo.name.trim().slice(0, 40);
      if (nome) this.nomeCliente = nome;
    }
    try {
      await this.garantirConexao();
    } catch (erro) {
      // Porta ocupada ou código diferente não derrubam a negociação: a primeira ferramenta explica o motivo.
      if (!ehAppNaoPareado(erro) && !this.transport.diagnostico?.()) throw erro;
    }
    this.negociado = true;
    this.mcpNegociado = true;
    return {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false }, ...mcpCapabilities() },
      serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      instructions: MCP_INSTRUCTIONS,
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
    if (!this.mcpNegociado) return jsonRpcError(id, -32002, 'servidor não inicializado: chame initialize');
    let conn = this.conn;
    if (!conn) {
      try {
        await this.transport.aguardarApp?.(this.esperaAppMs);
        conn = await this.garantirConexao();
      } catch (erro) {
        const motivo = this.transport.diagnostico?.();
        if (motivo) return jsonRpcError(id, -32002, motivo, { code: 'forbidden', pareado: false });
        if (ehAppNaoPareado(erro)) {
          return jsonRpcError(
            id,
            -32002,
            'app não está conectado (pareado): abra o Hestia, use "Conectar assistente" e chame a ferramenta de novo',
            { code: 'forbidden', pareado: false },
          );
        }
        return failureFrom(id, erro);
      }
    }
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

function ehAppNaoPareado(erro: unknown): boolean {
  if (!(erro instanceof ActionError)) return false;
  if (erro.code !== 'forbidden' && erro.code !== 'internal') return false;
  return erro.details?.pareado === false || /paread/i.test(erro.message);
}
