/**
 * Transportes do bridge MCP (docs/ia/PLANO.md §5 e §8).
 *
 * O bridge é um suplemento externo `kind: 'agent'`: não fala com o modelo do app, fala com as portas do host.
 * O transporte padrão é o mock de `packages/action-api`; `HESTIA_TRANSPORT=ws` usa o servidor real.
 *
 * Direção do WS (correção de arquitetura): o Hestia roda no navegador e NÃO abre porta. Quem escuta é o BRIDGE
 * (servidor em 127.0.0.1); o app conecta como cliente, como já faz com o renderizador. O `WsServer` aceita UMA
 * conexão, confere `Host`/`Origin`, faz o pareamento por token 1.1 (HMAC dos nonces) e só então libera o RPC 1.2.
 * O app ainda precisa registrar os handlers (`registerRpc`); até lá, `WsTransport` propaga o erro do app e o mock
 * segue como padrão — nunca cai no mock em silêncio quando `HESTIA_TRANSPORT=ws`.
 *
 * A sessão do agente é aberta UMA vez, no `initialize` (ver `HostConnection`): todas as tools operam nela.
 */

import { createMockHost, type MockHost, type MockProject } from '../../../packages/action-api/src/mock.ts';
import type { CaptureRequest, CaptureResult } from '../../../packages/action-api/src/capture.ts';
import type { Cursor, OpenSessionOptions, SessionInfo, SessionView } from '../../../packages/action-api/src/session.ts';
import { ActionError, type DescribedAction, type JsonValue } from '../../../packages/action-api/src/types.ts';
import { AgentHostGate, PAIRING_MAX_TOKEN, PAIRING_MIN_TOKEN, PAIRING_PROTOCOL, WS_DEFAULT_BIND, WS_DEFAULT_PORT, hostnameOf, isLoopbackHost, pairingProof } from './pairing.ts';
import { WsServer, type WsServerOptions } from './wsServer.ts';

export { AgentHostGate, PAIRING_MAX_TOKEN, PAIRING_MIN_TOKEN, PAIRING_PROTOCOL, WS_DEFAULT_BIND, WS_DEFAULT_PORT, hostnameOf, isLoopbackHost, pairingProof };
export type { GateOptions, PairingChallenge, PairingGrant, PeerHeaders } from './pairing.ts';

export type HostKind = 'mock' | 'ws';

export interface HostLevel {
  readonly id: string;
  readonly name: string;
  readonly elevation: number;
}

/** O que `session.info` devolve: estado da sessão + revisão + catálogo. */
export interface HostInfo {
  readonly session: SessionInfo;
  readonly rev: number;
  readonly levels: readonly HostLevel[];
  readonly elements: number;
  readonly actions: number;
  readonly capture: { readonly kinds: readonly string[] };
}

/** Contagem do ensaio (mesma forma do mock e do lote real, reduzida). */
export interface Rehearsal {
  readonly created: number;
  readonly changed: number;
  readonly deleted: number;
  readonly errors: readonly string[];
}

export type ApplyResult =
  | { readonly ok: true; readonly applied: number; readonly rev: number; readonly rehearsal: Rehearsal }
  | {
      readonly ok: false;
      readonly code: 'conflict' | 'invalid_params' | 'unsupported' | 'forbidden' | 'internal';
      readonly message: string;
      readonly rev: number;
    };

export type UndoResult =
  | { readonly ok: true; readonly rev: number }
  | { readonly ok: false; readonly code: 'empty' | 'undo_not_mine'; readonly message: string };

export interface ActionRunOutput {
  /** Revisão no início da execução (base da concorrência otimista). */
  readonly rev: number;
  readonly commands: readonly unknown[];
  readonly result?: JsonValue;
}

export interface ApplyOptions {
  readonly dryRun?: boolean;
  readonly baseRev?: number;
  /** Lotes com o mesmo `group` (da mesma sessão) entram num único passo de desfazer, enquanto forem o topo. */
  readonly group?: string;
}

/** Porta mínima que o bridge consome. O host real implementa a mesma interface sobre RPC. */
export interface HostTransport {
  readonly kind: HostKind;
  /** Espera o app parear, até o limite (só no transporte WS). */
  aguardarApp?(limiteMs: number): Promise<void>;
  /** Motivo conhecido de o app não estar pareado (porta ocupada, código diferente). */
  diagnostico?(): string | undefined;
  openSession(options: OpenSessionOptions): Promise<SessionInfo>;
  closeSession(sessionId: string): Promise<void>;
  info(sessionId: string): Promise<HostInfo>;
  setCursor(sessionId: string, patch: Partial<Cursor>): Promise<SessionInfo>;
  setSelection(sessionId: string, ids: readonly string[]): Promise<SessionInfo>;
  setView(sessionId: string, patch: Partial<SessionView>): Promise<SessionInfo>;
  listActions(): Promise<readonly DescribedAction[]>;
  describeAction(id: string): Promise<DescribedAction | undefined>;
  /** Executa pelo registro único; NUNCA aplica comandos. */
  runAction(sessionId: string, id: string, params: unknown): Promise<ActionRunOutput>;
  apply(sessionId: string, label: string, commands: readonly unknown[], options?: ApplyOptions): Promise<ApplyResult>;
  undo(sessionId: string): Promise<UndoResult>;
  capture(request: CaptureRequest): Promise<CaptureResult>;
  /** Consulta dirigida (`query` no RPC 1.2). O mock não implementa: a tool cai em `runAction`. */
  query?(kind: string, params?: Readonly<Record<string, JsonValue>>): Promise<JsonValue | undefined>;
  /** Libera recursos do transporte (o servidor WS para de escutar). Opcional no mock. */
  dispose?(): Promise<void>;
}

export interface MockTransportOptions {
  /** Host já criado, para dois bridges compartilharem o mesmo projeto (teste de sessões). */
  readonly host?: MockHost;
  readonly projeto?: Partial<MockProject>;
}

export class MockTransport implements HostTransport {
  readonly kind = 'mock' as const;
  readonly host: MockHost;

  constructor(options: MockTransportOptions = {}) {
    this.host = options.host ?? createMockHost(options.projeto ? { projeto: options.projeto } : {});
  }

  async openSession(options: OpenSessionOptions): Promise<SessionInfo> {
    return this.host.sessions.open(options);
  }

  async closeSession(sessionId: string): Promise<void> {
    this.host.sessions.close(sessionId);
  }

  async info(sessionId: string): Promise<HostInfo> {
    return this.host.info(sessionId);
  }

  async setCursor(sessionId: string, patch: Partial<Cursor>): Promise<SessionInfo> {
    return this.host.sessions.setCursor(sessionId, patch);
  }

  async setSelection(sessionId: string, ids: readonly string[]): Promise<SessionInfo> {
    return this.host.sessions.setSelection(sessionId, ids);
  }

  async setView(sessionId: string, patch: Partial<SessionView>): Promise<SessionInfo> {
    return this.host.sessions.setView(sessionId, patch);
  }

  async listActions(): Promise<readonly DescribedAction[]> {
    return this.host.registry.list();
  }

  async describeAction(id: string): Promise<DescribedAction | undefined> {
    return this.host.registry.describe(id);
  }

  async runAction(sessionId: string, id: string, params: unknown): Promise<ActionRunOutput> {
    const ctx = this.host.context(sessionId);
    const rev = ctx.rev;
    const saida = await this.host.registry.run(id, params, ctx);
    return {
      rev,
      commands: saida.commands ?? [],
      ...(saida.result !== undefined ? { result: saida.result } : {}),
    };
  }

  async apply(
    sessionId: string,
    label: string,
    commands: readonly unknown[],
    options: ApplyOptions = {},
  ): Promise<ApplyResult> {
    return this.host.apply(sessionId, label, commands, options);
  }

  async undo(sessionId: string): Promise<UndoResult> {
    return this.host.undo(sessionId);
  }

  async capture(request: CaptureRequest): Promise<CaptureResult> {
    return this.host.capture.capture(request);
  }
}

/**
 * Transporte WS de verdade: sobe o `WsServer` sob demanda (loopback, porta/token do ambiente) e traduz cada porta do
 * contrato num pedido RPC 1.2 ao app. Sem app pareado/handler, o erro do app é propagado com mensagem clara — não há
 * queda silenciosa para o mock.
 *
 * Métodos RPC congelados com o app (`registerRpc`): `session.open|close|info|view`, `cursor`, `selection`, `undo`,
 * `schema.list`, `schema.describe`, `action`, `apply`, `query` e `capture`. `action` NUNCA aplica: o bridge guarda a
 * proposta e `apply` aplica o lote atômico com `rev`.
 */
export class WsTransport implements HostTransport {
  readonly kind = 'ws' as const;
  readonly server: WsServer;
  private iniciando: Promise<number> | null = null;
  private falhaAoAbrir: string | undefined;
  /** Sessão aberta por este transporte (o `query` do app exige `sessionId`). */
  private sessaoAberta: string | null = null;

  constructor(options: WsServerOptions = {}) {
    this.server = new WsServer(options);
  }

  get url(): string { return this.server.url; }
  get port(): number { return this.server.port; }
  get paired(): boolean { return this.server.paired; }

  /** Sobe o servidor (idempotente) e devolve a porta efetiva; chamado no primeiro `openSession`. */
  async start(): Promise<number> {
    this.iniciando ??= this.server.start().then(
      (porta) => {
        this.falhaAoAbrir = undefined;
        return porta;
      },
      (erro: unknown) => {
        this.iniciando = null;
        this.falhaAoAbrir =
          (erro as { code?: string }).code === 'EADDRINUSE'
            ? `a porta ${this.server.port} deste computador já está em uso (outro assistente já está ligado ao Hestia, ` +
              'ou outro programa usa a porta): feche o outro e chame a ferramenta de novo'
            : `não foi possível abrir a porta ${this.server.port}: ${erro instanceof Error ? erro.message : String(erro)}`;
        throw erro;
      },
    );
    return this.iniciando;
  }

  diagnostico(): string | undefined {
    if (this.falhaAoAbrir) return this.falhaAoAbrir;
    if (this.server.paired || !this.server.codigoRecusado) return undefined;
    return (
      'o Hestia tentou conectar com outro código: copie de novo o bloco de configuração em "Conectar assistente", ' +
      'atualize o assistente e reinicie-o'
    );
  }

  /** O app tenta conectar sozinho a cada poucos segundos: logo após o assistente abrir, vale esperar um pouco. */
  async aguardarApp(limiteMs: number): Promise<void> {
    await this.start();
    const fim = Date.now() + limiteMs;
    while (!this.server.paired && Date.now() < fim) await new Promise((r) => setTimeout(r, 100));
  }

  /** Fecha o servidor e a conexão do app. */
  async dispose(): Promise<void> {
    await this.server.stop();
    this.iniciando = null;
  }

  private async rpc(method: string, params: Readonly<Record<string, unknown>> = {}): Promise<unknown> {
    await this.start();
    return this.server.request(method, params);
  }

  async openSession(options: OpenSessionOptions): Promise<SessionInfo> {
    const sessao = (await this.rpc('session.open', {
      name: options.name,
      ...(options.color === undefined ? {} : { color: options.color }),
      ...(options.agent === undefined ? {} : { agent: options.agent }),
      ...(options.view === undefined ? {} : { view: options.view }),
      ...(options.cursor === undefined ? {} : { cursor: options.cursor }),
    })) as SessionInfo;
    this.sessaoAberta = sessao.id;
    return sessao;
  }

  async closeSession(sessionId: string): Promise<void> {
    await this.rpc('session.close', { sessionId });
    if (this.sessaoAberta === sessionId) this.sessaoAberta = null;
  }

  async info(sessionId: string): Promise<HostInfo> {
    const bruto = await this.rpc('session.info', { sessionId });
    const dados = isRegistro(bruto) ? bruto : {};
    const sessao = isRegistro(dados.session) ? dados.session : dados;
    const captura = isRegistro(dados.capture) && Array.isArray(dados.capture.kinds) ? dados.capture.kinds : [];
    return {
      session: sessao as unknown as SessionInfo,
      rev: numeroOu(dados.rev, 0),
      levels: Array.isArray(dados.levels) ? (dados.levels as readonly HostLevel[]) : [],
      elements: numeroOu(dados.elements, 0),
      actions: Array.isArray(dados.actions) ? dados.actions.length : numeroOu(dados.actions, 0),
      capture: { kinds: captura.filter((k): k is string => typeof k === 'string') },
    };
  }

  /** Cursor da sessão do bridge; o app exige `sessionId` assim que há mais de uma sessão aberta. */
  async setCursor(sessionId: string, patch: Partial<Cursor>): Promise<SessionInfo> {
    return (await this.rpc('cursor', { ...patch, sessionId })) as SessionInfo;
  }

  /** Seleção da sessão do bridge; `mode` fica reservado para `set`/`add`/`remove` no app. */
  async setSelection(sessionId: string, ids: readonly string[]): Promise<SessionInfo> {
    return (await this.rpc('selection', { ids, sessionId })) as SessionInfo;
  }

  async setView(sessionId: string, patch: Partial<SessionView>): Promise<SessionInfo> {
    return (await this.rpc('session.view', { sessionId, ...patch })) as SessionInfo;
  }

  async listActions(): Promise<readonly DescribedAction[]> {
    const resultado = await this.rpc('schema.list');
    if (Array.isArray(resultado)) return resultado as readonly DescribedAction[];
    const lista = isRegistro(resultado) ? resultado.actions : undefined;
    return Array.isArray(lista) ? (lista as readonly DescribedAction[]) : [];
  }

  async describeAction(id: string): Promise<DescribedAction | undefined> {
    try {
      const resultado = await this.rpc('schema.describe', { id });
      return resultado === null || resultado === undefined ? undefined : (resultado as DescribedAction);
    } catch (erro) {
      if (erro instanceof ActionError && (erro.code === 'not_found' || erro.details?.appCode === 'not_found')) return undefined;
      throw erro;
    }
  }

  /** `action` só calcula: devolve comandos/resultado e a revisão de partida (nada é aplicado). */
  async runAction(sessionId: string, id: string, params: unknown): Promise<ActionRunOutput> {
    const antes = await this.info(sessionId);
    const saida = await this.rpc('action', { id, params, sessionId });
    const dados = isRegistro(saida) ? saida : {};
    return {
      rev: antes.rev,
      commands: Array.isArray(dados.commands) ? dados.commands : [],
      ...(dados.result === undefined ? {} : { result: dados.result as JsonValue }),
    };
  }

  /**
   * `apply` atômico no app com `rev`. Com `dryRun`, o app ensaia (`preview`) e devolve o diff sem gravar;
   * sem `dryRun`, aplica de verdade e sobe a revisão.
   */
  async apply(
    sessionId: string,
    label: string,
    commands: readonly unknown[],
    options: ApplyOptions = {},
  ): Promise<ApplyResult> {
    const rev = options.baseRev ?? 0;
    const bruto = await this.rpc('apply', {
      commands,
      label,
      rev,
      sessionId,
      ...(options.dryRun ? { dryRun: true } : {}),
      ...(options.group ? { group: options.group } : {}),
    });
    const dados = isRegistro(bruto) ? bruto : {};
    if (dados.ok === false) {
      return {
        ok: false,
        code: codigoDeApply(dados.code),
        message: typeof dados.message === 'string' ? dados.message : 'o app recusou o lote',
        rev: numeroOu(dados.rev, rev),
      };
    }
    const diff = isRegistro(dados.diff) ? dados.diff : {};
    return {
      ok: true,
      applied: options.dryRun ? 0 : numeroOu(dados.applied, commands.length),
      rev: numeroOu(dados.rev, rev),
      rehearsal: {
        created: numeroOu(diff.created, 0),
        changed: numeroOu(diff.changed, 0),
        deleted: numeroOu(diff.deleted, 0),
        errors: [],
      },
    };
  }

  async undo(sessionId: string): Promise<UndoResult> {
    const bruto = await this.rpc('undo', { sessionId });
    const dados = isRegistro(bruto) ? bruto : {};
    if (dados.ok === false) {
      return {
        ok: false,
        code: dados.code === 'undo_not_mine' ? 'undo_not_mine' : 'empty',
        message: typeof dados.message === 'string' ? dados.message : 'nada para desfazer',
      };
    }
    return { ok: true, rev: numeroOu(dados.rev, 0) };
  }

  async capture(request: CaptureRequest): Promise<CaptureResult> {
    return (await this.rpc('capture', { ...request })) as CaptureResult;
  }

  /** `query` {kind, params?} → {result}; devolve só o resultado da consulta. */
  async query(kind: string, params: Readonly<Record<string, unknown>> = {}): Promise<JsonValue | undefined> {
    const bruto = await this.rpc('query', {
      kind,
      params,
      ...(this.sessaoAberta ? { sessionId: this.sessaoAberta } : {}),
    });
    if (isRegistro(bruto) && 'result' in bruto) return bruto.result as JsonValue;
    return bruto as JsonValue;
  }
}

function isRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function numeroOu(valor: unknown, padrao: number): number {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : padrao;
}

function codigoDeApply(valor: unknown): 'conflict' | 'invalid_params' | 'unsupported' | 'forbidden' | 'internal' {
  if (valor === 'conflict' || valor === 'invalid_params' || valor === 'unsupported' || valor === 'forbidden') {
    return valor;
  }
  return 'internal';
}

/** Modo do transporte: `HESTIA_TRANSPORT` (novo) com fallback ao antigo `HESTIA_MCP_TRANSPORT`; padrão mock. */
export function transportMode(env: Readonly<Record<string, string | undefined>>): 'mock' | 'ws' {
  const modo = (env.HESTIA_TRANSPORT ?? env.HESTIA_MCP_TRANSPORT ?? 'mock').trim().toLowerCase();
  if (modo === 'mock' || modo === 'ws') return modo;
  throw new ActionError(
    'invalid_params',
    `HESTIA_TRANSPORT inválido: "${modo}" (use "mock" ou "ws")`,
  );
}

/** Escolhe o transporte por ambiente. `ws` sobe o servidor em `HESTIA_AGENT_PORT` (padrão 8791) sob demanda. */
export function transportFromEnv(env: Readonly<Record<string, string | undefined>>): HostTransport {
  const modo = transportMode(env);
  if (modo === 'ws') {
    return new WsTransport({
      host: env.HESTIA_AGENT_BIND,
      port: env.HESTIA_AGENT_PORT ? Number(env.HESTIA_AGENT_PORT) : undefined,
      token: env.HESTIA_AGENT_TOKEN,
    });
  }
  return new MockTransport();
}

/** Opções da sessão única do agente. */
export interface ConnectOptions {
  readonly name?: string;
  readonly color?: string;
  readonly agent?: string | null;
}

/**
 * Sessão única do bridge: aberta no `initialize` e devolvida por `session.info` (§5.3, D4).
 * O construtor é privado; a única forma de existir é `connect`, que abre uma sessão e só uma.
 */
export class HostConnection {
  private constructor(
    readonly transport: HostTransport,
    readonly session: SessionInfo,
  ) {}

  static async connect(transport: HostTransport, options: ConnectOptions = {}): Promise<HostConnection> {
    const session = await transport.openSession({
      name: options.name ?? 'opencode',
      agent: options.agent === undefined ? 'opencode' : options.agent,
      ...(options.color ? { color: options.color } : {}),
    });
    return new HostConnection(transport, session);
  }

  get sessionId(): string {
    return this.session.id;
  }
}
