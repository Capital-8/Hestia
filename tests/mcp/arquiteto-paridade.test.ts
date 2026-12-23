/**
 * Frente MCP 2 de 3: publica pelo MCP o mesmo guia do Arquiteto do chat (fonte única) e mantém a tabela de paridade
 * do README da ponte ligada às ferramentas do chat (`CHAT_TOOLS`).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHAT_SYSTEM_PROMPT, CHAT_TOOLS } from '../../packages/action-api/src/chatCore/prompt.ts';
import { McpBridge } from '../../tools/hestia-mcp/src/bridge.ts';
import { MockTransport } from '../../tools/hestia-mcp/src/host.ts';
import { TOOL_NAMES } from '../../tools/hestia-mcp/src/tools.ts';

const README = fileURLToPath(new URL('../../tools/hestia-mcp/README.md', import.meta.url));

function respostaDe<T>(resposta: unknown): T {
  if (typeof resposta !== 'object' || resposta === null || !('result' in resposta)) {
    throw new Error(`falha JSON-RPC: ${JSON.stringify(resposta)}`);
  }
  return (resposta as { result: T }).result;
}

async function bridgeIniciada(): Promise<McpBridge> {
  const bridge = new McpBridge(new MockTransport());
  await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  return bridge;
}

describe('guia do Arquiteto pelo MCP (fonte única)', () => {
  it('initialize publica o mesmo CHAT_SYSTEM_PROMPT e declara prompts e resources', async () => {
    const bridge = await bridgeIniciada();
    const init = respostaDe<{
      instructions: string;
      capabilities: Record<string, unknown>;
    }>(
      await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    );
    expect(init.instructions).toContain(CHAT_SYSTEM_PROMPT);
    expect(init.instructions).toMatch(/fluxo\.propor/);
    expect(init.instructions).toMatch(/Aprovar e construir/);
    expect(init.instructions).toMatch(/CONFERÊNCIA VISUAL/i);
    expect(init.instructions).toMatch(/crítico/i);
    expect(init.capabilities).toMatchObject({
      tools: { listChanged: false },
      prompts: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
    });
    await bridge.dispose();
  });

  it('prompts/list e prompts/get publicam o guia exato do chat, com fluxograma, crítico e conferência visual', async () => {
    const bridge = await bridgeIniciada();
    const lista = respostaDe<{ prompts: Array<{ name: string }> }>(
      await bridge.handle({ jsonrpc: '2.0', id: 2, method: 'prompts/list', params: {} }),
    );
    expect(lista.prompts.map((p) => p.name)).toEqual(['arquiteto']);
    const obtido = respostaDe<{
      messages: Array<{ content: { type: string; text: string } }>;
    }>(
      await bridge.handle({
        jsonrpc: '2.0',
        id: 3,
        method: 'prompts/get',
        params: { name: 'arquiteto' },
      }),
    );
    const texto = obtido.messages[0]?.content.text ?? '';
    expect(texto).toBe(CHAT_SYSTEM_PROMPT);
    expect(texto).toContain('fluxo.propor');
    expect(texto).toMatch(/Aprovar e construir/);
    expect(texto).toMatch(/CONFERÊNCIA VISUAL/i);
    expect(texto).toMatch(/crítico arquitetônico/i);
    const desconhecido = await bridge.handle({
      jsonrpc: '2.0',
      id: 4,
      method: 'prompts/get',
      params: { name: 'nao-existe' },
    });
    expect(desconhecido).toMatchObject({ error: { message: /prompt desconhecido/ } });
    await bridge.dispose();
  });

  it('resources/list e resources/read publicam o mesmo texto em hestia://arquiteto', async () => {
    const bridge = await bridgeIniciada();
    const lista = respostaDe<{ resources: Array<{ uri: string; mimeType: string }> }>(
      await bridge.handle({ jsonrpc: '2.0', id: 5, method: 'resources/list', params: {} }),
    );
    expect(lista.resources).toEqual([
      expect.objectContaining({ uri: 'hestia://arquiteto', mimeType: 'text/plain' }),
    ]);
    const lido = respostaDe<{ contents: Array<{ uri: string; text: string }> }>(
      await bridge.handle({
        jsonrpc: '2.0',
        id: 6,
        method: 'resources/read',
        params: { uri: 'hestia://arquiteto' },
      }),
    );
    expect(lido.contents).toEqual([
      { uri: 'hestia://arquiteto', mimeType: 'text/plain', text: CHAT_SYSTEM_PROMPT },
    ]);
    expect(await bridge.handle({
      jsonrpc: '2.0',
      id: 7,
      method: 'resources/read',
      params: { uri: 'hestia://outro' },
    })).toMatchObject({ error: { message: /recurso desconhecido/ } });
    await bridge.dispose();
  });
});

describe('tabela de paridade do README da ponte', () => {
  it('cobre todas as ferramentas do chat e só cita ferramentas MCP que existem', () => {
    const markdown = readFileSync(README, 'utf8');
    const secao = markdown.split(/^## /m).find((bloco) => bloco.startsWith('Paridade com o chat interno'));
    expect(secao, 'seção "## Paridade com o chat interno" ausente no README').toBeTruthy();

    const nomesChat = CHAT_TOOLS.map((tool) => tool.function.name).sort();
    const linhas = (secao ?? '')
      .split('\n')
      .map((linha) => linha.trim())
      .filter((linha) => linha.startsWith('|') && !/^\|\s*-/.test(linha));

    const mapa = new Map<string, string[]>();
    for (const linha of linhas) {
      const celulas = linha.split('|').slice(1, -1).map((c) => c.trim());
      const primeiro = celulas[0] ?? '';
      const tokensChat = [...primeiro.matchAll(/`(hestia_[a-z_]+)`/g)].map((m) => m[1] ?? '');
      if (tokensChat.length === 0) continue;
      const tokensMcp = [...(celulas[1] ?? '').matchAll(/`([a-z_.]+)`/g)].map((m) => m[1] ?? '');
      for (const nome of tokensChat) {
        if (!nomesChat.includes(nome)) continue;
        mapa.set(nome, tokensMcp);
      }
    }

    // Se o chat ganhar uma ferramenta nova, falta a linha dela aqui e o teste falha.
    expect([...mapa.keys()].sort()).toEqual(nomesChat);
    for (const [nomeChat, ferramentasMcp] of mapa) {
      expect(ferramentasMcp.length, `linha sem ferramenta MCP para ${nomeChat}`).toBeGreaterThan(0);
      for (const nomeMcp of ferramentasMcp) {
        expect(TOOL_NAMES, `${nomeChat} aponta para ferramenta MCP inexistente: ${nomeMcp}`).toContain(nomeMcp);
      }
    }
  });
});
