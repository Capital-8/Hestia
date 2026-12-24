/**
 * Servidor WebSocket real do agent host (RFC 6455 mínimo, sem dependências).
 *
 * Direção (D8): o Hestia roda no navegador e NÃO abre porta. O bridge escuta em `127.0.0.1` e o app conecta como
 * cliente em `ws://127.0.0.1:<porta>/agent`. Uma conexão por vez; `Host`/`Origin` de loopback, versão 13 e o
 * pareamento 1.1 (HMAC dos nonces, comparação em tempo constante) antes de qualquer RPC 1.2.
 *
 * O servidor transporta o RPC 1.2 do agente (quem atende `session.info`, `action.run` etc. é o app) e atende os
 * pedidos de chat iniciados pelo app (`chat.info`, `chat.send`, `chat.cancel`) via `RpcInbound`. Enquanto o app
 * não registrar os handlers das tools, `request` falha com mensagem clara (nunca simula estado).
 */

import { Buffer } from 'node:buffer';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { ActionError } from '../../../packages/action-api/src/types.ts';
import { AgentHostGate, WS_DEFAULT_BIND, WS_DEFAULT_PORT, type GateOptions } from './pairing.ts';
import { MAX_HTTP_HEAD, checkHandshake, httpResponse, parseHttpHead } from './wsHttp.ts';
import { FrameDecoder, WS_CLOSE, WS_OPCODES, WsFrameError, acceptKey, closePayload, controlFrame, encodeFrame, type RawFrame } from './wsFrames.ts';
import { RpcInbound, eventFrame, settlePending, type Pending, type RpcHandler } from './wsRpc.ts';

export type { RpcHandler };

/** Payload JSON máximo de uma mensagem (o app usa 256 KiB; o teto do quadro é 1 MiB). */
export const WS_MESSAGE_LIMIT = 4 * 1024 * 1024;
const DEFAULT_PAIRING_TIMEOUT_MS = 15_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const RPC = '1.2' as const;
export interface WsServerOptions extends GateOptions {
  /** Tempo para o app provar o token depois do desafio. */
  readonly pairingTimeoutMs?: number;
  /** Tempo padrão de uma resposta a `request`. */
  readonly requestTimeoutMs?: number;
  /** Chamado quando o app conclui o pareamento (log de stderr no main). */
  readonly onPaired?: (url: string) => void;
  /** Handler dos pedidos que o app inicia (RPC 1.2 no sentido app→bridge). Sem ele, responde `not_found`. */
  readonly rpcHandler?: RpcHandler;
}

export interface RequestOptions {
  readonly timeoutMs?: number;
}

interface Connection {
  readonly socket: Socket;
  readonly gate: AgentHostGate;
  readonly decoder: FrameDecoder;
  http: Buffer;
  handshake: boolean;
  paired: boolean;
  closing: boolean;
  fragment: { readonly opcode: number; readonly parts: Buffer[]; size: number } | undefined;
  readonly pairingTimer: ReturnType<typeof setTimeout> | undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const texto = (valor: unknown, limite: number): boolean =>
  typeof valor === 'string' && valor.length > 0 && valor.length <= limite;

/**
 * O app com o código errado tenta de novo a cada poucos segundos; uma recusa antiga veio de outra página de passagem
 * e não pode virar o diagnóstico de um app que só está fechado.
 */
const RECUSA_RECENTE_MS = 10_000;

/** Servidor WS do bridge: escuta em loopback, pareia uma vez e transporta pedidos `id`/resposta. */
export class WsServer {
  readonly options: WsServerOptions;
  private server: Server | undefined;
  private conn: Connection | undefined;
  /** Nova conexão aguardando pareamento 1.1 para substituir uma sessão pareada após recarga. */
  private candidate: Connection | undefined;
  private readonly sockets = new Set<Socket>();
  private startPromise: Promise<number> | null = null;
  private atualPort = 0;
  private seq = 0;
  private recusouCodigo = false;
  private recusouEm = 0;
  private readonly inbound: RpcInbound;
  private readonly pendentes = new Map<string, Pending>();
  private aoDesconectar: (() => void) | undefined;

  constructor(options: WsServerOptions = {}) {
    // Valida bind/token já na construção (falha cedo, antes de abrir porta).
    void new AgentHostGate(options);
    this.options = options;
    this.inbound = new RpcInbound(options.rpcHandler);
    this.atualPort = options.port ?? WS_DEFAULT_PORT;
  }

  /** Chamado quando o app PAREADO se desconecta (queda, recarga, fechamento); as sessões dele morreram junto. */
  setDisconnectHandler(handler: (() => void) | undefined): void {
    this.aoDesconectar = handler;
  }

  /** Define (ou limpa) o handler dos pedidos app→bridge. Pode ser chamado antes do `start`. */
  setRpcHandler(handler: RpcHandler | undefined): void {
    this.inbound.setHandler(handler);
  }

  get bind(): string {
    return this.options.host ?? WS_DEFAULT_BIND;
  }

  /** Porta efetiva (depois do listen; útil quando a configuração pede porta 0). */
  get port(): number {
    return this.atualPort;
  }

  get url(): string {
    return `ws://${this.bind}:${this.atualPort}/agent`;
  }

  get paired(): boolean {
    return this.conn?.paired === true;
  }

  /** A última tentativa de pareamento veio com outro código (e nenhuma deu certo depois). */
  get codigoRecusado(): boolean {
    return this.recusouCodigo && Date.now() - this.recusouEm < RECUSA_RECENTE_MS;
  }

  get listening(): boolean {
    return this.server !== undefined;
  }

  /** Sobe o servidor uma única vez e devolve a porta efetiva. */
  start(): Promise<number> {
    if (this.startPromise) return this.startPromise;
    this.startPromise = new Promise<number>((resolve, reject) => {
      const server = createServer((socket) => this.onConnection(socket));
      this.server = server;
      const falhou = (erro: Error): void => {
        // Porta ocupada pode liberar depois: a próxima chamada tenta de novo.
        this.server = undefined;
        this.startPromise = null;
        reject(erro);
      };
      server.once('error', falhou);
      server.listen(this.atualPort, this.bind, () => {
        server.off('error', falhou);
        const endereco = server.address();
        this.atualPort = typeof endereco === 'object' && endereco !== null ? (endereco as AddressInfo).port : this.atualPort;
        resolve(this.atualPort);
      });
    });
    return this.startPromise;
  }

  /** Derruba a conexão e para de escutar (idempotente). */
  async stop(): Promise<void> {
    const conn = this.conn;
    const cand = this.candidate;
    if (conn) this.encerrar(conn, WS_CLOSE.goingAway, 'bridge encerrando');
    if (cand) this.encerrar(cand, WS_CLOSE.goingAway, 'bridge encerrando');
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    const server = this.server;
    this.server = undefined;
    this.startPromise = null;
    this.rejeitarPendentes('bridge WS encerrado');
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  /**
   * Envia `{rpc:"1.2", id, method, params}` ao app e resolve pelo `result` da resposta com o mesmo `id`.
   * Sem app pareado, falha fechado (nada é simulado); o erro do app vira `ActionError('internal')` com detalhes.
   */
  request(method: string, params: Readonly<Record<string, unknown>> = {}, options: RequestOptions = {}): Promise<unknown> {
    if (!texto(method, 64)) {
      return Promise.reject(new ActionError('invalid_params', 'method deve ter 1..64 caracteres'));
    }
    const conn = this.conn;
    if (!conn || !conn.paired || conn.closing || !conn.socket.writable) {
      return Promise.reject(
        new ActionError(
          'forbidden',
          `o app não está pareado em ${this.url}: o Hestia precisa conectar como cliente e concluir o pareamento ` +
            '1.1 antes de qualquer RPC 1.2. Nada foi simulado.',
          { papel: 'servidor', url: this.url, pareado: false },
        ),
      );
    }
    const id = `b${++this.seq}`;
    const timeoutMs = options.timeoutMs ?? this.options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendentes.delete(id);
        reject(new ActionError('internal', `o app não respondeu "${method}" em ${timeoutMs} ms`, { id, method }));
      }, timeoutMs);
      this.pendentes.set(id, { resolve, reject, timer });
      this.enviar(conn, { rpc: RPC, id, method, params });
    });
  }

  /** Empurra um evento servidor→app (`{rpc:"1.2", event, data}`); `false` sem app pareado. Nunca lança. */
  sendEvent(name: string, data?: unknown): boolean {
    if (!texto(name, 64)) return false;
    const conn = this.conn;
    if (!conn || !conn.paired || conn.closing || !conn.socket.writable) return false;
    this.enviar(conn, eventFrame(name, data));
    return true;
  }

  private ativaOuObsoleta(c: Connection | undefined): Connection | undefined {
    if (!c) return undefined;
    if (c.closing || c.socket.destroyed || !c.socket.writable) {
      this.liberar(c, 'conexão obsoleta');
      return undefined;
    }
    return c;
  }

  private onConnection(socket: Socket): void {
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    const principal = this.ativaOuObsoleta(this.conn);
    const candidata = this.ativaOuObsoleta(this.candidate);
    let comoCandidata = false;
    if (principal) {
      if (!principal.paired || candidata) {
        socket.end(httpResponse(503, 'já existe uma conexão com o app'));
        return;
      }
      comoCandidata = true;
    }
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 10_000);
    const pairingTimer =
      (this.options.pairingTimeoutMs ?? DEFAULT_PAIRING_TIMEOUT_MS) > 0
        ? setTimeout(() => this.semPareamento(socket), this.options.pairingTimeoutMs ?? DEFAULT_PAIRING_TIMEOUT_MS)
        : undefined;
    const conn: Connection = {
      socket,
      gate: new AgentHostGate(this.options),
      decoder: new FrameDecoder(),
      http: Buffer.alloc(0),
      handshake: false,
      paired: false,
      closing: false,
      fragment: undefined,
      pairingTimer,
    };
    if (comoCandidata) this.candidate = conn;
    else this.conn = conn;
    socket.on('data', (pedaco: Buffer) => this.onData(conn, pedaco));
    socket.on('end', () => this.liberar(conn, 'fim do stream'));
    socket.on('error', () => this.liberar(conn, 'erro de socket'));
    socket.on('close', () => this.liberar(conn, 'conexão encerrada'));
  }

  private onData(conn: Connection, pedaco: Buffer): void {
    if (conn.closing) return;
    if (!conn.handshake) {
      conn.http = Buffer.concat([conn.http, pedaco]);
      const fim = conn.http.indexOf('\r\n\r\n');
      if (fim < 0) {
        if (conn.http.length > MAX_HTTP_HEAD) this.responderErro(conn, 431, 'cabeçalho grande demais');
        return;
      }
      const cabecalho = conn.http.subarray(0, fim).toString('latin1');
      const resto = Buffer.from(conn.http.subarray(fim + 4));
      conn.http = Buffer.alloc(0);
      if (!this.handshake(conn, cabecalho)) return;
      conn.handshake = true;
      if (resto.length > 0) this.onFrames(conn, resto);
      return;
    }
    this.onFrames(conn, pedaco);
  }

  /** Handshake HTTP → 101; devolve `false` quando a conexão foi recusada. */
  private handshake(conn: Connection, cabecalho: string): boolean {
    const head = parseHttpHead(cabecalho);
    const check = checkHandshake(head);
    if (!check.ok) {
      this.responderErro(conn, check.status, check.message);
      return false;
    }
    let desafio: ReturnType<AgentHostGate['acceptPeer']>;
    try {
      desafio = conn.gate.acceptPeer({
        host: head.headers.get('host') ?? '',
        origin: head.headers.get('origin') ?? '',
      });
    } catch (erro) {
      this.responderErro(conn, 403, erro instanceof Error ? erro.message : String(erro));
      return false;
    }
    conn.socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${acceptKey(check.key)}\r\n\r\n`,
    );
    this.enviar(conn, desafio);
    return true;
  }

  private onFrames(conn: Connection, pedaco: Buffer): void {
    let quadros: RawFrame[];
    try {
      quadros = conn.decoder.push(pedaco);
    } catch (erro) {
      this.falhar(conn, erro);
      return;
    }
    for (const quadro of quadros) {
      if (conn.closing) return;
      try {
        this.onFrame(conn, quadro.fin, quadro.opcode, quadro.payload);
      } catch (erro) {
        this.falhar(conn, erro);
        return;
      }
    }
  }

  private onFrame(conn: Connection, fin: boolean, opcode: number, payload: Buffer): void {
    if (opcode === WS_OPCODES.ping) {
      conn.socket.write(controlFrame(WS_OPCODES.pong, payload));
      return;
    }
    if (opcode === WS_OPCODES.pong) return;
    if (opcode === WS_OPCODES.close) {
      conn.closing = true;
      try {
        conn.socket.end(controlFrame(WS_OPCODES.close, payload));
      } catch {
        conn.socket.destroy();
      }
      this.liberar(conn, 'close do cliente');
      setTimeout(() => {
        if (!conn.socket.destroyed) conn.socket.destroy();
      }, 200).unref();
      return;
    }
    if (opcode === WS_OPCODES.binary) {
      throw new WsFrameError('binário não faz parte do protocolo (só texto JSON)', WS_CLOSE.unsupported);
    }
    if (opcode === WS_OPCODES.continuation) {
      if (!conn.fragment) throw new WsFrameError('continuação sem mensagem aberta');
      this.acumular(conn, payload, fin);
      return;
    }
    if (opcode !== WS_OPCODES.text) throw new WsFrameError(`opcode não suportado: ${opcode}`);
    if (conn.fragment) throw new WsFrameError('nova mensagem antes de terminar a fragmentada');
    conn.fragment = { opcode, parts: [], size: 0 };
    this.acumular(conn, payload, fin);
  }

  private acumular(conn: Connection, payload: Buffer, fin: boolean): void {
    const atual = conn.fragment;
    if (!atual) throw new WsFrameError('fragmento sem mensagem aberta');
    atual.size += payload.length;
    if (atual.size > WS_MESSAGE_LIMIT) {
      throw new WsFrameError(`mensagem grande demais: ${atual.size} bytes`, WS_CLOSE.tooLarge);
    }
    atual.parts.push(payload);
    if (!fin) return;
    const mensagem = Buffer.concat(atual.parts).toString('utf8');
    conn.fragment = undefined;
    this.onMensagem(conn, mensagem);
  }

  private onMensagem(conn: Connection, mensagem: string): void {
    let valor: unknown;
    try {
      valor = JSON.parse(mensagem);
    } catch {
      throw new WsFrameError('JSON inválido', WS_CLOSE.protocol);
    }
    if (!isRecord(valor)) throw new WsFrameError('envelope não é objeto', WS_CLOSE.protocol);
    if (valor.rpc !== undefined && valor.rpc !== RPC) {
      throw new WsFrameError(`RPC não suportado: "${String(valor.rpc).slice(0, 16)}"`, WS_CLOSE.protocol);
    }
    if (!conn.paired) {
      this.concluirPareamento(conn, valor);
      return;
    }
    if (typeof valor.event === 'string') return; // evento app→bridge: reservado, ignorado de propósito
    if (typeof valor.method === 'string') {
      this.inbound.dispatch(valor, (quadro) => this.enviar(conn, quadro));
      return;
    }
    settlePending(valor, this.pendentes);
  }

  private concluirPareamento(conn: Connection, valor: Record<string, unknown>): void {
    const clientNonce = valor.clientNonce;
    const proof = valor.proof;
    if (typeof clientNonce !== 'string' || typeof proof !== 'string' || !proof) {
      throw new WsFrameError('pareamento ausente: envie clientNonce e proof', WS_CLOSE.policy);
    }
    try {
      conn.gate.prove(clientNonce, proof);
    } catch (erro) {
      this.recusouCodigo = true;
      this.recusouEm = Date.now();
      throw new WsFrameError(erro instanceof Error ? erro.message : String(erro), WS_CLOSE.policy);
    }
    this.recusouCodigo = false;
    if (this.candidate === conn) {
      this.candidate = undefined;
      const anterior = this.conn;
      if (anterior && anterior !== conn) {
        this.encerrar(anterior, WS_CLOSE.goingAway, 'substituída por nova conexão');
      }
      this.conn = conn;
    }
    conn.paired = true;
    if (conn.pairingTimer) clearTimeout(conn.pairingTimer);
    this.enviar(conn, { rpc: RPC, connected: true });
    this.options.onPaired?.(this.url);
  }

  /** Encerra com close code e libera o slot; qualquer pendência é rejeitada com o motivo. */
  private falhar(conn: Connection, erro: unknown): void {
    if (conn.closing) return;
    const code = erro instanceof WsFrameError ? erro.closeCode : WS_CLOSE.policy;
    const motivo = erro instanceof Error ? erro.message : String(erro);
    this.encerrar(conn, code, motivo);
  }

  private encerrar(conn: Connection, code: number, motivo: string): void {
    if (conn.closing) return;
    conn.closing = true;
    if (conn.pairingTimer) clearTimeout(conn.pairingTimer);
    this.liberar(conn, motivo);
    try {
      conn.socket.end(controlFrame(WS_OPCODES.close, closePayload(code, motivo)));
    } catch {
      conn.socket.destroy();
    }
    setTimeout(() => {
      if (!conn.socket.destroyed) conn.socket.destroy();
    }, 200).unref();
  }

  private semPareamento(socket: Socket): void {
    const conn =
      this.conn?.socket === socket
        ? this.conn
        : this.candidate?.socket === socket
          ? this.candidate
          : undefined;
    if (!conn || conn.paired) return;
    this.encerrar(conn, WS_CLOSE.policy, 'o app não concluiu o pareamento 1.1 a tempo');
  }

  private liberar(conn: Connection, motivo: string): void {
    if (this.candidate === conn) {
      this.candidate = undefined;
      if (conn.pairingTimer) clearTimeout(conn.pairingTimer);
      conn.gate.reset();
      return;
    }
    if (this.conn !== conn) return;
    this.conn = undefined;
    if (conn.pairingTimer) clearTimeout(conn.pairingTimer);
    conn.gate.reset();
    this.rejeitarPendentes(`conexão com o app encerrada (${motivo})`);
    if (conn.paired) {
      try {
        this.aoDesconectar?.();
      } catch {
        // O aviso é só limpeza do bridge; nunca derruba o servidor.
      }
    }
  }

  private rejeitarPendentes(motivo: string): void {
    for (const [id, pendente] of this.pendentes) {
      clearTimeout(pendente.timer);
      pendente.reject(new ActionError('internal', motivo, { id }));
      this.pendentes.delete(id);
    }
  }

  private enviar(conn: Connection, quadro: object): void {
    if (!conn.socket.writable) return;
    conn.socket.write(encodeFrame(JSON.stringify(quadro)));
  }

  private responderErro(conn: Connection, status: number, motivo: string): void {
    conn.closing = true;
    if (conn.pairingTimer) clearTimeout(conn.pairingTimer);
    this.liberar(conn, motivo);
    conn.socket.end(httpResponse(status, motivo));
  }
}
