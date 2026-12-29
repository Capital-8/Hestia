import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeAgentToken } from './wsClient.ts';
import {
  ASSISTENTE_CONEXAO_KEY,
  apagarConexaoAssistente,
  comandoAssistente,
  comandoDesenvolvimentoAssistente,
  configuracaoAssistente,
  emAppInstaladoAssistente,
  enderecoLocalAssistente,
  gerarCodigoAssistente,
  hostLocalAssistente,
  lerConexaoAssistente,
  salvarConexaoAssistente,
  useAssistenteLocal,
  type AssistenteStorage,
} from './assistenteLocal.ts';

function memoria(): AssistenteStorage & { readonly dados: Map<string, string> } {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (k) => dados.get(k) ?? null,
    setItem: (k, v) => void dados.set(k, v),
    removeItem: (k) => void dados.delete(k),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('código e configuração gerados pelo app', () => {
  it('gera código aleatório válido (16..256, sem espaços) e diferente a cada chamada', () => {
    const a = gerarCodigoAssistente();
    const b = gerarCodigoAssistente();
    expect(a).toBe(normalizeAgentToken(a));
    expect(a).toHaveLength(48);
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(a).not.toBe(b);
  });

  it('a configuração pronta no navegador usa o comando do repositório, com o mesmo código, porta e só loopback', () => {
    const token = 'a'.repeat(48);
    const texto = configuracaoAssistente({ port: 8791, token });
    const json = JSON.parse(texto) as {
      mcpServers: {
        hestia: {
          command: string;
          args: string[];
          env: Record<string, string>;
        };
      };
    };
    expect(json.mcpServers.hestia.command).toBe('node');
    expect(json.mcpServers.hestia.args).toEqual([
      'node_modules/vite-node/vite-node.mjs',
      'tools/hestia-mcp/src/main.ts',
    ]);
    expect(json.mcpServers.hestia.command).not.toBe('hestia-mcp');
    expect(json.mcpServers.hestia.env).toEqual({
      HESTIA_TRANSPORT: 'ws',
      HESTIA_AGENT_BIND: '127.0.0.1',
      HESTIA_AGENT_PORT: '8791',
      HESTIA_AGENT_TOKEN: token,
    });
    expect(texto).not.toMatch(/wss:\/\/|\/\/[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+(?!\.1\b)/);
  });

  it('o app instalado usa o caminho absoluto do executável único, sem args', async () => {
    const caminho = '/aplicativos/hestia/usr/bin/hestia-mcp';
    const invoke = vi.fn(async (comando: string) => {
      expect(comando).toBe('assistente_caminho_mcp');
      return caminho;
    });
    vi.stubGlobal('__TAURI__', { core: { invoke } });
    expect(emAppInstaladoAssistente()).toBe(true);
    expect(await comandoAssistente()).toEqual({ comando: caminho, args: [] });
    const json = JSON.parse(configuracaoAssistente({ port: 8791, token: 'a'.repeat(48) }, await comandoAssistente())) as {
      mcpServers: { hestia: { command: string; args: string[] } };
    };
    expect(json.mcpServers.hestia.command).toBe(caminho);
    expect(json.mcpServers.hestia.args).toEqual([]);
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('sem app instalado o comando é o de desenvolvimento e a cópia usa o resolvedor', async () => {
    expect(emAppInstaladoAssistente()).toBe(false);
    expect(comandoDesenvolvimentoAssistente()).toEqual({
      comando: 'node',
      args: ['node_modules/vite-node/vite-node.mjs', 'tools/hestia-mcp/src/main.ts'],
    });
    expect(await comandoAssistente()).toEqual(comandoDesenvolvimentoAssistente());

    const escrito: string[] = [];
    vi.stubGlobal('navigator', {
      clipboard: { writeText: async (texto: string) => void escrito.push(texto) },
    });
    const anterior = useAssistenteLocal.getState();
    try {
      useAssistenteLocal.setState({
        ativo: true,
        conexao: { port: 8791, token: 'b'.repeat(48) },
        erro: null,
        copiado: false,
      });
      const { copiarConfiguracaoAssistente } = await import('./assistenteLocal.ts');
      expect(await copiarConfiguracaoAssistente()).toBe(true);
      const json = JSON.parse(escrito[0] ?? '{}') as { mcpServers: { hestia: { command: string } } };
      expect(json.mcpServers.hestia.command).toBe('node');
    } finally {
      useAssistenteLocal.setState(anterior);
    }
  });

  it('não escreve código em log', () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => logs.push(args.join(' ')));
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => logs.push(args.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => logs.push(args.join(' ')));
    vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => logs.push(args.join(' ')));
    const conexao = { port: 8791, token: gerarCodigoAssistente() };
    const storage = memoria();
    salvarConexaoAssistente(storage, conexao);
    configuracaoAssistente(conexao);
    configuracaoAssistente(conexao, { comando: '/caminho/absoluto/hestia-mcp' });
    lerConexaoAssistente(storage);
    expect(logs.join('\n')).not.toContain(conexao.token);
  });

  it('guarda e lê a conexão da sessão, apaga ao desligar e ignora lixo', () => {
    const storage = memoria();
    const conexao = { port: 9000, token: 'b'.repeat(32) };
    salvarConexaoAssistente(storage, conexao);
    expect(lerConexaoAssistente(storage)).toEqual(conexao);
    expect(storage.dados.has(ASSISTENTE_CONEXAO_KEY)).toBe(true);

    storage.setItem(ASSISTENTE_CONEXAO_KEY, '{quebrado');
    expect(lerConexaoAssistente(storage)).toBeNull();
    storage.setItem(ASSISTENTE_CONEXAO_KEY, JSON.stringify({ port: 80, token: 'b'.repeat(32) }));
    expect(lerConexaoAssistente(storage)).toBeNull();
    storage.setItem(ASSISTENTE_CONEXAO_KEY, JSON.stringify({ port: 8791, token: 'curto' }));
    expect(lerConexaoAssistente(storage)).toBeNull();

    salvarConexaoAssistente(storage, conexao);
    apagarConexaoAssistente(storage);
    expect(lerConexaoAssistente(storage)).toBeNull();
  });

  it('só aceita host local (loopback ou casca instalada)', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]', 'tauri.localhost']) {
      expect(hostLocalAssistente(host), host).toBe(true);
    }
    expect(hostLocalAssistente('exemplo.com')).toBe(false);
    expect(hostLocalAssistente('192.168.0.10')).toBe(false);
    expect(enderecoLocalAssistente({ hostname: 'localhost', protocol: 'http:', origin: 'http://localhost:5173' })).toBe(true);
    expect(enderecoLocalAssistente({ hostname: 'localhost', protocol: 'tauri:', origin: 'tauri://localhost' })).toBe(true);
    expect(enderecoLocalAssistente({ hostname: 'exemplo.com', protocol: 'https:', origin: 'https://exemplo.com' })).toBe(false);
    expect(enderecoLocalAssistente(undefined)).toBe(true);
  });
});
