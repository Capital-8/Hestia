// Mensagens do bridge quando o app não consegue parear: porta ocupada e código diferente.
import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { McpBridge } from '../../tools/hestia-mcp/src/bridge.ts';
import { WsTransport } from '../../tools/hestia-mcp/src/host.ts';
import { MCP_SYSTEM_PROMPT } from '../../packages/action-api/src/chatCore/prompt.ts';
import { TOOLS } from '../../tools/hestia-mcp/src/tools.ts';

const TOKEN = 'token-de-teste-com-32-caracteres!!';

async function chamar(bridge: McpBridge): Promise<string> {
  await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  return JSON.stringify(await bridge.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'session.info', arguments: {} } }));
}

describe('guia publicado no MCP', () => {
  it('só cita parâmetros que hestia_action aceita', () => {
    const aceitos = Object.keys((TOOLS.find((t) => t.name === 'action')!.inputSchema as { properties: object }).properties);
    expect(aceitos).toContain('dryRun');
    expect(MCP_SYSTEM_PROMPT).not.toMatch(/apply:(true|false)/);
  });
});

describe('bridge: por que o app não conectou', () => {
  it('diz que a porta está ocupada e tenta de novo quando ela libera', async () => {
    const ocupante = createServer();
    const porta = await new Promise<number>((r) => ocupante.listen(0, '127.0.0.1', () => r((ocupante.address() as { port: number }).port)));
    const transport = new WsTransport({ port: porta, token: TOKEN });
    const bridge = new McpBridge(transport, {}, { esperaAppMs: 0 });
    expect(await chamar(bridge)).toContain(`a porta ${porta} deste computador já está em uso`);

    await new Promise<void>((r) => ocupante.close(() => r()));
    expect(await chamar(bridge)).toContain('app não está conectado');
    await transport.dispose();
  });

  it('diz quando o app veio com outro código', async () => {
    const transport = new WsTransport({ port: 0, token: TOKEN });
    const bridge = new McpBridge(transport, {}, { esperaAppMs: 0 });
    const porta = await transport.start();
    const app = new WebSocket(`ws://127.0.0.1:${porta}/agent`, { headers: { origin: 'http://tauri.localhost' } } as never);
    await new Promise<void>((resolve) => {
      app.onmessage = () => app.send(JSON.stringify({ rpc: '1.2', clientNonce: '0'.repeat(32), proof: 'codigo-errado' }));
      app.onclose = () => resolve();
    });
    expect(await chamar(bridge)).toContain('outro código');
    await transport.dispose();
  });
});
