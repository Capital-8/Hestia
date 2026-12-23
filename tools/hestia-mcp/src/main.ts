/**
 * Servidor MCP do Hestia por stdio (docs/ia/PLANO.md §5.3, G5).
 *
 * Uma mensagem JSON-RPC 2.0 por linha: entra por stdin, sai por stdout. Nada além de JSON em stdout; log só em
 * stderr. O transporte vem de `host.ts`: mock (padrão) ou servidor WS em `HESTIA_TRANSPORT=ws`.
 */

import process from 'node:process';
import { McpBridge, jsonRpcError, type JsonRpcId, type JsonRpcResponse } from './bridge.ts';
import { WsTransport, transportFromEnv } from './host.ts';

function log(mensagem: string): void {
  const token = process.env.HESTIA_AGENT_TOKEN;
  const segura = token && token.length > 0 ? mensagem.split(token).join('[token removido]') : mensagem;
  process.stderr.write(`[hestia-mcp] ${segura}\n`);
}

function idOf(mensagem: unknown): JsonRpcId {
  if (typeof mensagem !== 'object' || mensagem === null) return null;
  const id = (mensagem as { readonly id?: unknown }).id;
  return typeof id === 'string' || typeof id === 'number' ? id : null;
}

let bridge: McpBridge;
try {
  const transport = transportFromEnv(process.env);
  bridge = new McpBridge(transport);
  // Pedidos do app (chat.*) e eventos chat.event só existem no modo WS; o mock não abre socket.
  if (transport instanceof WsTransport) {
    const servidor = transport.server;
    servidor.setRpcHandler((method, params) => bridge.handleRpc(method, params));
    servidor.setDisconnectHandler(() => bridge.appDesconectado());
    bridge.setEventSink((name, data) => {
      servidor.sendEvent(name, data);
    });
    // Sobe o WS já no boot: o chat e o app podem conectar sem um cliente MCP enviar `initialize`.
    void transport
      .start()
      .then((porta) => log(`WS do agente em ws://127.0.0.1:${porta}/agent (token: HESTIA_AGENT_TOKEN)`))
      .catch((erro: unknown) => log(`falha ao abrir o WS: ${erro instanceof Error ? erro.message : String(erro)}`));
  }
} catch (erro) {
  log(`configuração inválida: ${erro instanceof Error ? erro.message : String(erro)}`);
  process.exit(2);
}

function escrever(resposta: JsonRpcResponse): void {
  process.stdout.write(`${JSON.stringify(resposta)}\n`);
}

async function tratarLinha(linha: string): Promise<void> {
  let mensagem: unknown;
  try {
    mensagem = JSON.parse(linha);
  } catch {
    escrever(jsonRpcError(null, -32700, 'JSON inválido'));
    return;
  }
  try {
    const resposta = await bridge.handle(mensagem);
    if (resposta) escrever(resposta);
  } catch (erro) {
    const texto = erro instanceof Error ? erro.message : String(erro);
    log(texto);
    escrever(jsonRpcError(idOf(mensagem), -32603, texto));
  }
}

let buffer = '';
let fila: Promise<void> = Promise.resolve();

/** `ping` e desistências não esperam a fila: ela pode estar parada num cartão de confirmação. */
function urgente(linha: string): boolean {
  let m: { method?: unknown } | null;
  try {
    m = JSON.parse(linha) as { method?: unknown } | null;
  } catch {
    return false;
  }
  if (m?.method === 'notifications/cancelled') {
    bridge.cancelarConfirmacoes();
    return true;
  }
  if (m?.method !== 'ping') return false;
  void tratarLinha(linha);
  return true;
}

function agendar(linha: string): void {
  if (urgente(linha)) return;
  fila = fila.then(() => tratarLinha(linha));
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (pedaco: string | Uint8Array) => {
  buffer += String(pedaco);
  for (;;) {
    const quebra = buffer.indexOf('\n');
    if (quebra < 0) break;
    const linha = buffer.slice(0, quebra).trim();
    buffer = buffer.slice(quebra + 1);
    if (linha) agendar(linha);
  }
});
process.stdin.on('end', () => {
  const resto = buffer.trim();
  if (resto) agendar(resto);
  fila = fila.then(async () => {
    await bridge.dispose();
    log('stdin encerrado; servidor encerrado');
  });
});

log(`pronto: stdio JSON-RPC 2.0, transporte "${bridge.kind}"`);
log(
  bridge.kind === 'ws'
    ? 'WS em loopback: o app conecta como cliente e pareia com o token 1.1 antes do RPC 1.2'
    : 'mock: nenhum socket escutando (use HESTIA_TRANSPORT=ws para o app conectar)',
);
