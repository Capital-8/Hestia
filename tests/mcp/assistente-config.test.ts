/// <reference types="vite/client" />
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { configuracaoAssistente } from '../../apps/web/src/session/assistenteLocal.ts';
import { TOOL_NAMES } from '../../tools/hestia-mcp/src/tools.ts';

const RAIZ = fileURLToPath(new URL('../..', import.meta.url));

interface ConfigGerada {
  readonly mcpServers: {
    readonly hestia: {
      readonly command: string;
      readonly args: string[];
      readonly env: Record<string, string>;
    };
  };
}

async function falarMcp(
  command: string,
  args: readonly string[],
  env: Record<string, string | undefined>,
  cwd = RAIZ,
): Promise<{ respostas: Array<Record<string, unknown>>; stderr: string }> {
  const filho = spawn(command, [...args], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    env,
  });
  let stderr = '';
  filho.stderr.setEncoding('utf8');
  filho.stderr.on('data', (pedaco: string) => {
    stderr += pedaco;
  });

  const linhas: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pronto = new Promise<string[]>((resolve, reject) => {
    let buffer = '';
    filho.stdout.setEncoding('utf8');
    filho.stdout.on('data', (pedaco: string) => {
      buffer += pedaco;
      for (;;) {
        const quebra = buffer.indexOf('\n');
        if (quebra < 0) break;
        const linha = buffer.slice(0, quebra).trim();
        buffer = buffer.slice(quebra + 1);
        if (linha) linhas.push(linha);
      }
      if (linhas.length >= 2) resolve(linhas);
    });
    filho.on('error', reject);
    filho.on('exit', (codigo) => {
      if (linhas.length < 2) reject(new Error(`stdio saiu (${codigo}); stderr: ${stderr}`));
    });
    timer = setTimeout(() => reject(new Error(`stdio sem resposta; stderr: ${stderr}`)), 25_000);
  });

  filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })}\n`);
  filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);

  try {
    const recebidas = await pronto;
    return { respostas: recebidas.map((linha) => JSON.parse(linha) as Record<string, unknown>), stderr };
  } finally {
    if (timer) clearTimeout(timer);
    filho.kill('SIGKILL');
  }
}

describe('configuração gerada pelo app sobe a ponte de verdade', () => {
  it('executa exatamente o command+args do navegador e responde initialize e tools/list', async () => {
    const token = 'd'.repeat(48);
    const texto = configuracaoAssistente({ port: 8791, token });
    const config = (JSON.parse(texto) as ConfigGerada).mcpServers.hestia;
    expect(config.command).toBe('node');
    expect(config.args).toEqual(['node_modules/vite-node/vite-node.mjs', 'tools/hestia-mcp/src/main.ts']);
    expect(config.env).toEqual({
      HESTIA_TRANSPORT: 'ws',
      HESTIA_AGENT_BIND: '127.0.0.1',
      HESTIA_AGENT_PORT: '8791',
      HESTIA_AGENT_TOKEN: token,
    });

    const { respostas } = await falarMcp(config.command, config.args, {
      ...process.env,
      ...config.env,
      HESTIA_TRANSPORT: 'mock',
    });
    expect(respostas[0]).toMatchObject({
      id: 1,
      result: { protocolVersion: '2024-11-05', serverInfo: { name: 'hestia-mcp' } },
    });
    const lista = respostas[1] as { result?: { tools?: Array<{ name: string }> } };
    expect(lista.result?.tools?.map((tool) => tool.name)).toEqual(TOOL_NAMES);
  }, 30_000);

  it('o código de pareamento nunca aparece em stdout nem stderr do processo', async () => {
    const token = 'e'.repeat(48);
    const texto = configuracaoAssistente({ port: 8791, token });
    const config = (JSON.parse(texto) as ConfigGerada).mcpServers.hestia;
    const { respostas, stderr } = await falarMcp(config.command, config.args, {
      ...process.env,
      ...config.env,
      HESTIA_TRANSPORT: 'ws',
      HESTIA_AGENT_PORT: '0',
    });
    expect(respostas.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(respostas)).not.toContain(token);
    expect(stderr).not.toContain(token);
  }, 30_000);
});
