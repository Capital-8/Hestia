import { Buffer } from 'node:buffer';
import { createServer, type ServerResponse } from 'node:http';
import { connect, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { CHAT_LIMITS, type ChatEvent, type ChatMessage } from '../../packages/action-api/src/chat.ts';
import { ActionError } from '../../packages/action-api/src/types.ts';
import { McpBridge } from '../../tools/hestia-mcp/src/bridge.ts';
import { ChatService, CHAT_MAX_TOOL_ROUNDS } from '../../tools/hestia-mcp/src/chat.ts';
import { MockTransport } from '../../tools/hestia-mcp/src/host.ts';
import { pairingProof } from '../../tools/hestia-mcp/src/pairing.ts';
import { WsServer } from '../../tools/hestia-mcp/src/wsServer.ts';
import { FrameDecoder, WS_OPCODES, encodeFrame } from '../../tools/hestia-mcp/src/wsFrames.ts';

interface Pedido {
  readonly method: string;
  readonly url: string;
  readonly accept: string;
  readonly authorization: string;
  readonly body: Record<string, unknown>;
}

interface Provedor {
  readonly baseUrl: string;
  readonly pedidos: Pedido[];
  fechar(): Promise<void>;
}

type Responder = (pedido: Pedido, res: ServerResponse) => void;

const servicos: ChatService[] = [];
const provedores: Provedor[] = [];

afterEach(async () => {
  for (const servico of servicos.splice(0)) servico.dispose();
  for (const provedor of provedores.splice(0)) await provedor.fechar();
});

/** Provedor HTTP local: guarda corpo/headers e deixa o teste escrever SSE. */
async function provedor(responder: Responder): Promise<Provedor> {
  const pedidos: Pedido[] = [];
  const server = createServer((req, res) => {
    const partes: Buffer[] = [];
    req.on('data', (pedaco: Buffer) => partes.push(pedaco));
    req.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8');
      const corpo = texto ? (JSON.parse(texto) as Record<string, unknown>) : {};
      const pedido: Pedido = {
        method: req.method ?? '',
        url: req.url ?? '',
        accept: req.headers.accept ?? '',
        authorization: req.headers.authorization ?? '',
        body: corpo,
      };
      pedidos.push(pedido);
      responder(pedido, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const endereco = server.address();
  const porta = typeof endereco === 'object' && endereco !== null ? endereco.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${porta}`,
    pedidos,
    fechar: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function novoChat(env: Readonly<Record<string, string | undefined>>): ChatService {
  const chat = new ChatService({ env });
  servicos.push(chat);
  return chat;
}

function codigoDoErro(fn: () => void): string {
  try {
    fn();
  } catch (erro) {
    if (erro instanceof ActionError) return erro.code;
    throw erro;
  }
  throw new Error('esperava que a chamada falhasse');
}

async function codigoDoErroAsync(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (erro) {
    if (erro instanceof ActionError) return erro.code;
    throw erro;
  }
  throw new Error('esperava que a chamada falhasse');
}

function abrirSse(res: ServerResponse): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
}

function delta(texto: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: texto } }] })}\n\n`;
}

/** Tool call SSE em duas fatias (id/nome na primeira, argumentos partidos) para exercitar o acumulador. */
function chamadaDeFerramenta(id: string, nome: string, argumentos: string): string {
  const corte = Math.max(1, Math.floor(argumentos.length / 2));
  const primeiro = {
    choices: [
      {
        delta: {
          tool_calls: [
            { index: 0, id, type: 'function', function: { name: nome, arguments: argumentos.slice(0, corte) } },
          ],
        },
      },
    ],
  };
  const segundo = {
    choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: argumentos.slice(corte) } }] } }],
  };
  return `data: ${JSON.stringify(primeiro)}\n\ndata: ${JSON.stringify(segundo)}\n\ndata: [DONE]\n\n`;
}

function envDo(prov: Provedor): Record<string, string> {
  return {
    HESTIA_CHAT_API_KEY: 'chave-teste',
    HESTIA_CHAT_MODEL: 'modelo-teste',
    HESTIA_CHAT_BASE_URL: prov.baseUrl,
  };
}

function mensagem(id: string, texto: string): ChatMessage {
  return { id, role: 'user', text: texto, at: 1 };
}

const MENSAGEM = mensagem('m1', 'oi');

describe('chat.info', () => {
  it('sem chave fica não configurado e nunca expõe a chave', () => {
    const semChave = novoChat({
      HESTIA_CHAT_MODEL: 'gpt-teste',
      HESTIA_CHAT_BASE_URL: 'https://api.exemplo.com/v1/',
    });
    expect(semChave.info()).toMatchObject({ configured: false, model: 'gpt-teste', host: 'api.exemplo.com' });

    const completo = novoChat({
      HESTIA_CHAT_MODEL: 'gpt-teste',
      HESTIA_CHAT_API_KEY: 'chave-secreta',
      HESTIA_CHAT_BASE_URL: 'https://api.exemplo.com/v1/',
    });
    expect(completo.info()).toMatchObject({ configured: true, model: 'gpt-teste', host: 'api.exemplo.com' });
    expect(JSON.stringify(completo.info())).not.toContain('chave-secreta');
  });

  it('é servido pelo RPC do bridge mesmo no transporte mock', async () => {
    const chat = novoChat({});
    const bridge = new McpBridge(new MockTransport(), {}, { chat });
    await expect(bridge.handleRpc('chat.info')).resolves.toMatchObject({
      configured: false,
      model: '',
      host: 'api.openai.com',
    });
    await expect(bridge.handleRpc('metodo.desconhecido')).rejects.toThrow(/desconhecido/);
  });
});

describe('chat.configure', () => {
  it('configura em memória e o próximo send usa base/model/chave novas', async () => {
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      res.end(`${delta('pronto')}data: [DONE]\n\n`);
    });
    provedores.push(prov);
    const chat = novoChat({});
    expect(chat.info()).toMatchObject({ configured: false, model: '', host: 'api.openai.com' });

    const resultado = chat.configure({
      baseUrl: `${prov.baseUrl}/`,
      model: 'modelo-novo',
      apiKey: 'chave-nova',
    });
    expect(resultado).toMatchObject({ configured: true, model: 'modelo-novo', host: new URL(prov.baseUrl).host });
    expect(chat.info()).toEqual(resultado);
    expect(JSON.stringify(chat.info())).not.toContain('chave-nova');

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) => eventos.push(evento));
    expect(eventos.at(-1)).toEqual({ type: 'done', threadId: 't1' });

    const pedido = prov.pedidos[0];
    expect(pedido?.url).toBe('/chat/completions');
    expect(pedido?.authorization).toBe('Bearer chave-nova');
    expect(pedido?.body).toMatchObject({
      model: 'modelo-novo',
      stream: true,
      messages: [expect.objectContaining({ role: 'system' }), { role: 'user', content: 'oi' }],
    });

    // Sem apiKey, a chave já colada no painel continua valendo ao trocar só o modelo.
    chat.configure({ baseUrl: prov.baseUrl, model: 'modelo-2' });
    await chat.send({ threadId: 't2', projectId: 'p1', messages: [MENSAGEM] }, () => undefined);
    expect(prov.pedidos[1]?.authorization).toBe('Bearer chave-nova');
    expect(prov.pedidos[1]?.body.model).toBe('modelo-2');
  });

  it('aceita chave vazia para provedor local e omite Authorization', async () => {
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      res.end(`${delta('local')}data: [DONE]\n\n`);
    });
    provedores.push(prov);
    const chat = novoChat({});

    expect(chat.configure({ baseUrl: prov.baseUrl, model: 'modelo-local' })).toMatchObject({
      configured: true,
      model: 'modelo-local',
      host: new URL(prov.baseUrl).host,
    });
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, () => undefined);
    expect(prov.pedidos[0]?.authorization).toBe('');
    expect(prov.pedidos[0]?.body.model).toBe('modelo-local');
  });

  it('recusa baseUrl/modelo/chave inválidos com invalid_params sem ecoar a chave', () => {
    const chat = novoChat({});
    const casos: ReadonlyArray<Record<string, unknown>> = [
      { baseUrl: 'ftp://exemplo.com/v1', model: 'm' },
      { baseUrl: 'https://usuario:segredo@exemplo.com/v1', model: 'm' },
      { baseUrl: 'nao-e-url', model: 'm' },
      { baseUrl: '', model: 'm' },
      { baseUrl: 'https://exemplo.com/v1', model: '' },
      { baseUrl: 'https://exemplo.com/v1', model: 'x'.repeat(121) },
      { baseUrl: 'https://exemplo.com/v1', model: 'm', apiKey: 42 },
    ];
    for (const caso of casos) {
      expect(codigoDoErro(() => chat.configure(caso as unknown as Parameters<ChatService['configure']>[0]))).toBe(
        'invalid_params',
      );
    }

    const chave = 'chave-super-secreta';
    expect(
      codigoDoErro(() => chat.configure({ baseUrl: 'ftp://exemplo.com/v1', model: 'm', apiKey: chave })),
    ).toBe('invalid_params');
    try {
      chat.configure({ baseUrl: 'ftp://exemplo.com/v1', model: 'm', apiKey: chave });
    } catch (erro) {
      expect(erro).toBeInstanceOf(ActionError);
      expect((erro as ActionError).message).not.toContain(chave);
    }
  });

  it('é servido pelo RPC chat.configure e devolve invalid_params claro', async () => {
    const chat = novoChat({});
    const bridge = new McpBridge(new MockTransport(), {}, { chat });
    await expect(
      bridge.handleRpc('chat.configure', {
        baseUrl: 'https://api.exemplo.com/v1/',
        model: 'gpt-painel',
        apiKey: 'chave-painel',
      }),
    ).resolves.toMatchObject({ configured: true, model: 'gpt-painel', host: 'api.exemplo.com' });
    await expect(
      bridge.handleRpc('chat.configure', { baseUrl: 'file:///tmp/v1', model: 'gpt-painel' }),
    ).rejects.toMatchObject({ code: 'invalid_params' });
  });

  it('não vaza a chave configurada em erro do provedor', async () => {
    const prov = await provedor((_pedido, res) => {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'recusada: chave-nova' } }));
    });
    provedores.push(prov);
    const chat = novoChat({});
    chat.configure({ baseUrl: prov.baseUrl, model: 'm', apiKey: 'chave-nova' });

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) => eventos.push(evento));
    expect(eventos).toHaveLength(1);
    expect(JSON.stringify(eventos)).not.toContain('chave-nova');
  });

  it('trocar base/model cancela a stream em andamento', async () => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      res.write(delta('a'));
      timer = setInterval(() => res.write(delta('b')), 25);
    });
    provedores.push(prov);
    const chat = novoChat({});
    chat.configure({ baseUrl: prov.baseUrl, model: 'm1', apiKey: 'chave' });

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) => {
      eventos.push(evento);
      if (evento.type === 'delta') chat.configure({ baseUrl: prov.baseUrl, model: 'm2', apiKey: 'chave' });
    });
    if (timer) clearInterval(timer);

    expect(eventos).toEqual([{ type: 'delta', threadId: 't1', text: 'a' }]);
    expect(chat.info().model).toBe('m2');
  });
});

describe('chat.models', () => {
  it('lista o formato OpenAI ordenado/deduplicado, sem chave no resultado e sem tocar na config', async () => {
    const prov = await provedor((_pedido, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          data: [
            { id: 'gpt-4o', owned_by: 'openai' },
            { id: 'gpt-3.5-turbo', owned_by: 'openai' },
            { id: 'gpt-4o', owned_by: 'openai' },
            { id: '   ' },
            { id: 42 },
            { owned_by: 'sem-id' },
          ],
        }),
      );
    });
    provedores.push(prov);
    const chat = novoChat({ HESTIA_CHAT_MODEL: 'gpt-teste', HESTIA_CHAT_API_KEY: 'chave-boot' });
    const antes = chat.info();

    const resultado = await chat.listModels({ baseUrl: `${prov.baseUrl}/`, apiKey: 'chave-modelos' });
    expect(resultado).toEqual({
      models: [
        { id: 'gpt-3.5-turbo', ownedBy: 'openai' },
        { id: 'gpt-4o', ownedBy: 'openai' },
      ],
    });
    expect(JSON.stringify(resultado)).not.toContain('chave-modelos');
    expect(chat.info()).toEqual(antes);

    const pedido = prov.pedidos[0];
    expect(pedido?.method).toBe('GET');
    expect(pedido?.url).toBe('/models');
    expect(pedido?.accept).toBe('application/json');
    expect(pedido?.authorization).toBe('Bearer chave-modelos');
  });

  it('aceita o formato do Ollama ({models:[{name}]}) e omite Authorization sem chave', async () => {
    const prov = await provedor((_pedido, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          models: [{ name: 'mistral' }, { name: 'llama3:8b' }, { name: 'mistral' }, { name: '' }],
        }),
      );
    });
    provedores.push(prov);
    const chat = novoChat({});

    await expect(chat.listModels({ baseUrl: `${prov.baseUrl}/v1/` })).resolves.toEqual({
      models: [{ id: 'llama3:8b' }, { id: 'mistral' }],
    });
    expect(prov.pedidos[0]?.url).toBe('/v1/models');
    expect(prov.pedidos[0]?.authorization).toBe('');
  });

  it('limita o catálogo a 500 modelos, em ordem de id', async () => {
    const prov = await provedor((_pedido, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      const data = Array.from({ length: 700 }, (_, indice) => ({
        id: `modelo-${String(699 - indice).padStart(3, '0')}`,
      }));
      res.end(JSON.stringify({ data }));
    });
    provedores.push(prov);
    const chat = novoChat({});

    const { models } = await chat.listModels({ baseUrl: prov.baseUrl, apiKey: '' });
    expect(models).toHaveLength(500);
    expect(models[0]?.id).toBe('modelo-000');
    expect(models.at(-1)?.id).toBe('modelo-499');
  });

  it('HTTP 401 vira invalid_params sem ecoar a chave', async () => {
    const prov = await provedor((_pedido, res) => {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'chave inválida: chave-modelos' } }));
    });
    provedores.push(prov);
    const chat = novoChat({});

    const erro = await chat.listModels({ baseUrl: prov.baseUrl, apiKey: 'chave-modelos' }).then(
      () => undefined,
      (motivo: unknown) => motivo,
    );
    expect(erro).toBeInstanceOf(ActionError);
    expect((erro as ActionError).code).toBe('invalid_params');
    expect((erro as ActionError).message).toContain('HTTP 401');
    expect((erro as ActionError).message).not.toContain('chave-modelos');
  });

  it('base inválida, JSON malformado e envelope desconhecido falham com erro claro', async () => {
    const chat = novoChat({});
    const invalidas: unknown[] = [
      { baseUrl: 'ftp://exemplo.com/v1' },
      { baseUrl: 'https://usuario:segredo@exemplo.com/v1' },
      { baseUrl: '' },
      { baseUrl: 'https://exemplo.com/v1', apiKey: 42 },
      { baseUrl: 'https://exemplo.com/v1', apiKey: 'x'.repeat(4097) },
    ];
    for (const caso of invalidas) {
      expect(await codigoDoErroAsync(() => chat.listModels(caso as { baseUrl: string }))).toBe('invalid_params');
    }
    await expect(chat.listModels({ baseUrl: 'nao-e-url' })).rejects.toMatchObject({ code: 'invalid_params' });

    const malformado = await provedor((_pedido, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('não é json');
    });
    provedores.push(malformado);
    await expect(chat.listModels({ baseUrl: malformado.baseUrl })).rejects.toMatchObject({
      code: 'internal',
      message: expect.stringContaining('JSON malformado'),
    });

    const semLista = await provedor((_pedido, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list' }));
    });
    provedores.push(semLista);
    await expect(chat.listModels({ baseUrl: semLista.baseUrl })).rejects.toMatchObject({
      code: 'internal',
      message: expect.stringContaining('sem lista de modelos'),
    });
  });

  it('é servido pelo RPC chat.models do bridge', async () => {
    const prov = await provedor((_pedido, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4o' }] }));
    });
    provedores.push(prov);
    const chat = novoChat({});
    const bridge = new McpBridge(new MockTransport(), {}, { chat });

    await expect(bridge.handleRpc('chat.models', { baseUrl: prov.baseUrl, apiKey: 'chave-rpc' })).resolves.toEqual({
      models: [{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }],
    });
    expect(prov.pedidos[0]?.authorization).toBe('Bearer chave-rpc');
    await expect(bridge.handleRpc('chat.models', { baseUrl: 'file:///tmp/v1' })).rejects.toMatchObject({
      code: 'invalid_params',
    });
  });
});

describe('chat.send', () => {
  it('converte SSE em deltas na ordem, termina com done e envia o corpo OpenAI', async () => {
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      res.write('data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n');
      res.write(delta('Olá'));
      const quebrada = delta(' mundo');
      res.write(quebrada.slice(0, 12));
      setTimeout(() => res.end(`${quebrada.slice(12)}data: [DONE]\n\n`), 5);
    });
    provedores.push(prov);
    const chat = novoChat({
      HESTIA_CHAT_API_KEY: 'chave-secreta',
      HESTIA_CHAT_MODEL: 'gpt-teste',
      HESTIA_CHAT_BASE_URL: prov.baseUrl,
    });

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) =>
      eventos.push(evento),
    );

    const deltas = eventos.filter((evento): evento is Extract<ChatEvent, { type: 'delta' }> => evento.type === 'delta');
    expect(deltas.map((evento) => evento.text)).toEqual(['Olá', ' mundo']);
    expect(eventos.at(-1)).toEqual({ type: 'done', threadId: 't1' });

    const pedido = prov.pedidos[0];
    expect(pedido?.url).toBe('/chat/completions');
    expect(pedido?.authorization).toBe('Bearer chave-secreta');
    expect(pedido?.body).toMatchObject({
      model: 'gpt-teste',
      stream: true,
      messages: [expect.objectContaining({ role: 'system' }), { role: 'user', content: 'oi' }],
    });
  });

  it('erro HTTP vira event error, sem vazar a chave', async () => {
    const prov = await provedor((_pedido, res) => {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'chave recusada: chave-secreta' } }));
    });
    provedores.push(prov);
    const chat = novoChat({
      HESTIA_CHAT_API_KEY: 'chave-secreta',
      HESTIA_CHAT_MODEL: 'gpt-teste',
      HESTIA_CHAT_BASE_URL: prov.baseUrl,
    });

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) =>
      eventos.push(evento),
    );

    expect(eventos).toHaveLength(1);
    const erro = eventos[0];
    expect(erro).toMatchObject({ type: 'error', threadId: 't1' });
    if (erro?.type !== 'error') throw new Error('esperava event error');
    expect(erro.message).toContain('HTTP 401');
    expect(erro.message).not.toContain('chave-secreta');
  });

  it('cancel interrompe o stream e encerra sem done', async () => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      res.write(delta('a'));
      timer = setInterval(() => res.write(delta('b')), 100);
    });
    provedores.push(prov);
    const chat = novoChat({
      HESTIA_CHAT_API_KEY: 'chave-secreta',
      HESTIA_CHAT_MODEL: 'gpt-teste',
      HESTIA_CHAT_BASE_URL: prov.baseUrl,
    });

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) => {
      eventos.push(evento);
      if (evento.type === 'delta') chat.cancel('t1');
    });
    if (timer) clearInterval(timer);

    expect(eventos.filter((evento) => evento.type === 'delta')).toHaveLength(1);
    expect(eventos.some((evento) => evento.type === 'done')).toBe(false);
    expect(eventos.some((evento) => evento.type === 'error')).toBe(false);
  });

  it('trunca o histórico em maxMessages e manda imagem como image_url', async () => {
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      res.end('data: [DONE]\n\n');
    });
    provedores.push(prov);
    const chat = novoChat({
      HESTIA_CHAT_API_KEY: 'chave-secreta',
      HESTIA_CHAT_MODEL: 'gpt-teste',
      HESTIA_CHAT_BASE_URL: prov.baseUrl,
    });

    const total = CHAT_LIMITS.maxMessages + 12;
    const historico = Array.from({ length: total }, (_, indice) =>
      mensagem(`m${indice}`, `t${indice}`),
    );
    await chat.send({ threadId: 't1', projectId: 'p1', messages: historico }, () => undefined);

    const truncado = prov.pedidos[0]?.body.messages as Array<{ content: unknown; role?: string }>;
    expect(truncado).toHaveLength(CHAT_LIMITS.maxMessages + 1);
    expect(truncado[0]?.role).toBe('system');
    expect(truncado[1]?.content).toBe(`t${total - CHAT_LIMITS.maxMessages}`);

    const comImagemPedido: ChatMessage = {
      id: 'm',
      role: 'user',
      text: 'veja',
      at: 1,
      images: [{ mime: 'image/png', base64: 'AAAA' }],
    };
    await chat.send(
      { threadId: 't2', projectId: 'p1', messages: [comImagemPedido] },
      () => undefined,
    );
    const comImagem = prov.pedidos[1]?.body.messages as Array<{ content: unknown; role?: string }>;
    expect(comImagem[0]?.role).toBe('system');
    expect(comImagem[1]?.content).toEqual([
      { type: 'text', text: 'veja' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);
  });

  it('responde threadId antes do primeiro evento (erro de configuração)', async () => {
    const chat = novoChat({});
    const bridge = new McpBridge(new MockTransport(), {}, { chat });
    const eventos: unknown[] = [];
    bridge.setEventSink((_nome, data) => eventos.push(data));

    const resposta = await bridge.handleRpc('chat.send', {
      threadId: 't1',
      projectId: 'p1',
      messages: [MENSAGEM],
    });
    expect(resposta).toEqual({ threadId: 't1' });
    expect(eventos).toEqual([]);

    await new Promise<void>((resolve) => setTimeout(resolve, 5));
    expect(eventos).toEqual([
      { type: 'error', threadId: 't1', message: expect.stringContaining('não configurado') },
    ]);
  });

  it('chat.send responde threadId na hora e streama por chat.event', async () => {
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      res.end(`${delta('pronto')}data: [DONE]\n\n`);
    });
    provedores.push(prov);
    const chat = novoChat({
      HESTIA_CHAT_API_KEY: 'chave-secreta',
      HESTIA_CHAT_MODEL: 'gpt-teste',
      HESTIA_CHAT_BASE_URL: prov.baseUrl,
    });
    const bridge = new McpBridge(new MockTransport(), {}, { chat });
    const eventos: Array<{ name: string; data: unknown }> = [];
    let concluir: () => void = () => undefined;
    const terminou = new Promise<void>((resolve) => {
      concluir = resolve;
    });
    bridge.setEventSink((name, data) => {
      eventos.push({ name, data });
      if ((data as ChatEvent).type === 'done') concluir();
    });

    const resposta = await bridge.handleRpc('chat.send', {
      threadId: 't1',
      projectId: 'p1',
      messages: [MENSAGEM],
    });
    expect(resposta).toEqual({ threadId: 't1' });
    await terminou;

    expect(eventos.map((evento) => evento.name)).toEqual(['chat.event', 'chat.event']);
    expect(eventos[0]?.data).toEqual({ type: 'delta', threadId: 't1', text: 'pronto' });
    expect(eventos[1]?.data).toEqual({ type: 'done', threadId: 't1' });
  });
});

describe('chat.send com ferramentas', () => {
  it('faz o loop, acumula tool_calls e devolve o resultado como mensagem tool', async () => {
    let rodada = 0;
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      rodada += 1;
      if (rodada === 1) {
        res.end(chamadaDeFerramenta('call_q1', 'hestia_query', '{"kind":"projeto.resumo"}'));
        return;
      }
      res.end(`${delta('Há ')}${delta('5 elementos.')}data: [DONE]\n\n`);
    });
    provedores.push(prov);

    const chamadas: Array<{ name: string; args: unknown }> = [];
    const chat = new ChatService({
      env: envDo(prov),
      executeTool: async (name, args) => {
        chamadas.push({ name, args });
        return { detail: 'rev 3 · 5 elementos', result: { rev: 3, elements: 5 } };
      },
    });
    servicos.push(chat);

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) =>
      eventos.push(evento),
    );

    expect(chamadas).toEqual([{ name: 'hestia_query', args: { kind: 'projeto.resumo' } }]);
    const ferramentas = eventos.filter(
      (evento): evento is Extract<ChatEvent, { type: 'tool' }> => evento.type === 'tool',
    );
    expect(ferramentas).toEqual([
      { type: 'tool', threadId: 't1', callId: 'call_q1', name: 'hestia_query', status: 'running' },
      {
        type: 'tool',
        threadId: 't1',
        callId: 'call_q1',
        name: 'hestia_query',
        status: 'done',
        detail: 'rev 3 · 5 elementos',
      },
    ]);
    const textos = eventos
      .filter((evento): evento is Extract<ChatEvent, { type: 'delta' }> => evento.type === 'delta')
      .map((evento) => evento.text);
    expect(textos).toEqual(['Há ', '5 elementos.']);
    expect(eventos.at(-1)).toEqual({ type: 'done', threadId: 't1' });

    const primeiro = prov.pedidos[0]?.body;
    const definicoes = primeiro?.tools as Array<{ function: { name: string } }>;
    expect(definicoes.map((tool) => tool.function.name)).toEqual([
      'hestia_query',
      'hestia_schema',
      'hestia_action',
      'hestia_undo',
      'hestia_capture',
      'hestia_busca_referencia',
      'hestia_etapa_movel',
    ]);
    expect(primeiro?.tool_choice).toBe('auto');
    expect(primeiro?.parallel_tool_calls).toBe(true);

    const mensagens = prov.pedidos[1]?.body.messages as Array<Record<string, unknown>>;
    expect(mensagens).toHaveLength(4);
    expect(mensagens[0]).toMatchObject({ role: 'system' });
    expect(mensagens[1]).toEqual({ role: 'user', content: 'oi' });
    expect(mensagens[2]).toMatchObject({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'call_q1',
          type: 'function',
          function: { name: 'hestia_query', arguments: '{"kind":"projeto.resumo"}' },
        },
      ],
    });
    expect(mensagens[3]).toMatchObject({ role: 'tool', tool_call_id: 'call_q1' });
    expect(JSON.parse(String(mensagens[3]?.content))).toEqual({
      detail: 'rev 3 · 5 elementos',
      result: { rev: 3, elements: 5 },
    });
  });

  it('o texto de rodadas diferentes sai em parágrafos separados', async () => {
    let rodada = 0;
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      rodada += 1;
      if (rodada === 1) {
        res.end(`${delta('Vou ler o projeto.')}${chamadaDeFerramenta('call_q1', 'hestia_query', '{"kind":"projeto.resumo"}')}`);
        return;
      }
      res.end(`${delta('Pronto.')}data: [DONE]\n\n`);
    });
    provedores.push(prov);
    const chat = new ChatService({ env: envDo(prov), executeTool: async () => ({ detail: 'ok', result: {} }) });
    servicos.push(chat);
    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) => eventos.push(evento));
    const texto = eventos
      .filter((evento): evento is Extract<ChatEvent, { type: 'delta' }> => evento.type === 'delta')
      .map((evento) => evento.text)
      .join('');
    expect(texto).toBe('Vou ler o projeto.\n\nPronto.');
  });

  it('hestia_action com apply=true chega ao executor e o resultado volta ao modelo', async () => {
    let rodada = 0;
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      rodada += 1;
      if (rodada === 1) {
        res.end(
          chamadaDeFerramenta(
            'call_a1',
            'hestia_action',
            '{"id":"parede.criar","params":{"levelId":"lv_0"},"apply":true}',
          ),
        );
        return;
      }
      res.end(`${delta('Parede criada.')}data: [DONE]\n\n`);
    });
    provedores.push(prov);

    const recebidos: unknown[] = [];
    const chat = new ChatService({
      env: envDo(prov),
      executeTool: async (_name, args) => {
        recebidos.push(args);
        return { detail: 'aplicado: 1 (rev 8)', result: { id: 'parede.criar', applied: true, rev: 8 } };
      },
    });
    servicos.push(chat);

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) =>
      eventos.push(evento),
    );

    expect(recebidos).toEqual([{ id: 'parede.criar', params: { levelId: 'lv_0' }, apply: true }]);
    expect(eventos.at(-1)).toEqual({ type: 'done', threadId: 't1' });
    const mensagens = prov.pedidos[1]?.body.messages as Array<Record<string, unknown>>;
    expect(JSON.parse(String(mensagens.at(-1)?.content))).toMatchObject({
      result: { id: 'parede.criar', applied: true, rev: 8 },
    });
  });

  it('para com erro claro no limite de rodadas', async () => {
    let chamadas = 0;
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      chamadas += 1;
      res.end(chamadaDeFerramenta(`call_${chamadas}`, 'hestia_query', '{"kind":"projeto.resumo"}'));
    });
    provedores.push(prov);
    const chat = new ChatService({
      env: envDo(prov),
      executeTool: async () => ({ detail: 'ok', result: { ok: true } }),
    });
    servicos.push(chat);

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) =>
      eventos.push(evento),
    );

    expect(prov.pedidos).toHaveLength(CHAT_MAX_TOOL_ROUNDS);
    const erro = eventos.at(-1);
    expect(erro?.type).toBe('error');
    if (erro?.type !== 'error') throw new Error('esperava event error');
    expect(erro.message).toContain(`${CHAT_MAX_TOOL_ROUNDS} rodadas`);
    const concluidas = eventos.filter((evento) => evento.type === 'tool' && evento.status === 'done');
    expect(concluidas).toHaveLength(CHAT_MAX_TOOL_ROUNDS - 1);
  });

  it('erro do executor vira mensagem tool de erro e o modelo pode tentar de novo', async () => {
    let rodada = 0;
    const prov = await provedor((_pedido, res) => {
      abrirSse(res);
      rodada += 1;
      if (rodada === 1) {
        res.end(chamadaDeFerramenta('call_e1', 'hestia_action', '{"id":"parede.criar"}'));
        return;
      }
      if (rodada === 2) {
        res.end(chamadaDeFerramenta('call_e2', 'hestia_action', '{"id":"parede.criar"}'));
        return;
      }
      res.end(`${delta('Consegui.')}data: [DONE]\n\n`);
    });
    provedores.push(prov);

    let execucoes = 0;
    const chat = new ChatService({
      env: envDo(prov),
      executeTool: async () => {
        execucoes += 1;
        if (execucoes === 1) throw new Error('host recusou o lote');
        return { detail: 'aplicado: 1 (rev 8)', result: { applied: true, rev: 8 } };
      },
    });
    servicos.push(chat);

    const eventos: ChatEvent[] = [];
    await chat.send({ threadId: 't1', projectId: 'p1', messages: [MENSAGEM] }, (evento) =>
      eventos.push(evento),
    );

    const status = eventos
      .filter((evento): evento is Extract<ChatEvent, { type: 'tool' }> => evento.type === 'tool')
      .map((evento) => evento.status);
    expect(status).toEqual(['running', 'error', 'running', 'done']);
    expect(eventos.at(-1)).toEqual({ type: 'done', threadId: 't1' });

    const segunda = prov.pedidos[1]?.body.messages as Array<Record<string, unknown>>;
    expect(JSON.parse(String(segunda.at(-1)?.content))).toEqual({
      error: { message: 'host recusou o lote' },
    });
    const terceira = prov.pedidos[2]?.body.messages as Array<Record<string, unknown>>;
    expect(terceira.map((mensagem) => mensagem.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'assistant',
      'tool',
    ]);
  });
});

describe('chat no WS', () => {
  it('responde pedido do app e empurra chat.event', async () => {
    const chat = novoChat({});
    const bridge = new McpBridge(new MockTransport(), {}, { chat });
    const server = new WsServer({
      token: 'token-de-teste-com-32-caracteres!!',
      port: 0,
      pairingTimeoutMs: 2_000,
      rpcHandler: (method, params) => bridge.handleRpc(method, params),
    });
    await server.start();
    const cliente = await ClienteWs.abrir(server.port, 'token-de-teste-com-32-caracteres!!');
    try {
      cliente.enviar({ rpc: '1.2', id: '1', method: 'chat.info', params: {} });
      await expect(cliente.proximo()).resolves.toMatchObject({
        rpc: '1.2',
        id: '1',
        result: { configured: false, model: '', host: 'api.openai.com' },
      });

      expect(server.sendEvent('chat.event', { type: 'done', threadId: 't1' })).toBe(true);
      await expect(cliente.proximo()).resolves.toEqual({
        rpc: '1.2',
        event: 'chat.event',
        data: { type: 'done', threadId: 't1' },
      });
    } finally {
      cliente.fechar();
      await server.stop();
    }
  });
});

/** Cliente WS mínimo (net + framing do servidor) para o teste de RPC/evento. */
class ClienteWs {
  private readonly decoder = new FrameDecoder(false);
  private socket: Socket | undefined;
  private bruto = Buffer.alloc(0);
  private httpPronto = false;
  private frames: Array<Record<string, unknown>> = [];
  private esperando: Array<(valor: Record<string, unknown>) => void> = [];

  static async abrir(porta: number, token: string): Promise<ClienteWs> {
    const cliente = new ClienteWs();
    await cliente.conectar(porta);
    const desafio = await cliente.proximo();
    const clientNonce = '00112233445566778899aabbccddeeff';
    cliente.enviar({
      rpc: '1.2',
      clientNonce,
      proof: pairingProof(token, String(desafio.serverNonce), clientNonce),
    });
    await expect(cliente.proximo()).resolves.toMatchObject({ rpc: '1.2', connected: true });
    return cliente;
  }

  private async conectar(porta: number): Promise<void> {
    const socket = connect({ host: '127.0.0.1', port: porta });
    this.socket = socket;
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('error', reject);
    });
    socket.on('error', () => undefined);
    const handshake = new Promise<void>((resolve) => {
      this.aoHandshake = resolve;
    });
    socket.on('data', (pedaco: Buffer) => this.receber(pedaco));
    socket.write(
      'GET /agent HTTP/1.1\r\n' +
        `Host: 127.0.0.1:${porta}\r\n` +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Key: dGVzdGUtaGVzdGlhLW1jcA==\r\n' +
        'Sec-WebSocket-Version: 13\r\n' +
        'Origin: http://127.0.0.1:5173\r\n\r\n',
    );
    await handshake;
  }

  private aoHandshake: () => void = () => undefined;

  private receber(pedaco: Buffer): void {
    if (!this.httpPronto) {
      this.bruto = Buffer.concat([this.bruto, pedaco]);
      const fim = this.bruto.indexOf('\r\n\r\n');
      if (fim < 0) return;
      this.httpPronto = true;
      const resto = Buffer.from(this.bruto.subarray(fim + 4));
      this.bruto = Buffer.alloc(0);
      this.aoHandshake();
      if (resto.length > 0) this.receber(resto);
      return;
    }
    for (const quadro of this.decoder.push(pedaco)) {
      if (quadro.opcode !== WS_OPCODES.text) continue;
      const valor = JSON.parse(quadro.payload.toString('utf8')) as Record<string, unknown>;
      const espera = this.esperando.shift();
      if (espera) espera(valor);
      else this.frames.push(valor);
    }
  }

  proximo(): Promise<Record<string, unknown>> {
    const pronto = this.frames.shift();
    if (pronto) return Promise.resolve(pronto);
    return new Promise((resolve) => this.esperando.push(resolve));
  }

  enviar(objeto: unknown): void {
    this.socket?.write(encodeFrame(JSON.stringify(objeto), { mask: true }));
  }

  fechar(): void {
    this.socket?.destroy();
  }
}

describe('chave presa à base em que foi informada', () => {
  const sse = (): Response =>
    new Response(new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('data: [DONE]\n\n')); c.close(); } }), {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  const pedido = { threadId: 't1', projectId: 'p1', messages: [{ id: 'm1', role: 'user' as const, text: 'oi', at: 1 }] };

  it('mantém a chave do ambiente quando a base não muda (com barra final/maiúsculas)', async () => {
    const auth: Array<string | undefined> = [];
    const s = new ChatService({
      env: { HESTIA_CHAT_API_KEY: 'sk-a', HESTIA_CHAT_BASE_URL: 'https://API.exemplo.com/v1', HESTIA_CHAT_MODEL: 'm' },
      fetch: async (_u, init) => {
        auth.push((init?.headers as Record<string, string>).authorization);
        return sse();
      },
    });
    s.configure({ baseUrl: 'https://api.exemplo.com/v1/', model: 'm2' });
    await s.send(pedido, () => undefined);
    expect(auth).toEqual(['Bearer sk-a']);
  });

  it('chave digitada para a base B vale para B e é descartada ao ir para C', async () => {
    const auth: Array<string | undefined> = [];
    const s = new ChatService({
      env: {},
      fetch: async (_u, init) => {
        auth.push((init?.headers as Record<string, string>).authorization);
        return sse();
      },
    });
    s.configure({ baseUrl: 'https://b.exemplo/v1', model: 'm', apiKey: 'sk-b' });
    await s.send(pedido, () => undefined);
    s.configure({ baseUrl: 'https://c.exemplo/v1', model: 'm' });
    await s.send(pedido, () => undefined);
    expect(auth).toEqual(['Bearer sk-b', undefined]);
  });

  it('nunca manda a chave por http fora do loopback', async () => {
    const auth: Array<string | undefined> = [];
    const s = new ChatService({
      env: {},
      fetch: async (_u, init) => {
        auth.push((init?.headers as Record<string, string>).authorization);
        return sse();
      },
    });
    s.configure({ baseUrl: 'http://remoto.exemplo/v1', model: 'm', apiKey: 'sk-x' });
    await s.send(pedido, () => undefined);
    s.configure({ baseUrl: 'http://127.0.0.1:11434/v1', model: 'm', apiKey: 'sk-y' });
    await s.send(pedido, () => undefined);
    expect(auth).toEqual([undefined, 'Bearer sk-y']);
  });
});

describe('resiliência de timeout, JSON não-SSE e erro no bridge', () => {
  const pedido = { threadId: 't1', projectId: 'p1', messages: [{ id: 'm1', role: 'user' as const, text: 'oi', at: 1 }] };

  it('emite error se o provedor não responder ao POST no prazo', async () => {
    const eventos: ChatEvent[] = [];
    const s = new ChatService({
      env: { HESTIA_CHAT_API_KEY: 'sk-timeout', HESTIA_CHAT_BASE_URL: 'https://api.exemplo/v1', HESTIA_CHAT_MODEL: 'm' },
      requestTimeoutMs: 40,
      fetch: async (_u, init) =>
        await new Promise<Response>((_res, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        }),
    });
    servicos.push(s);
    await s.send(pedido, (e) => eventos.push(e));
    const err = eventos.find((e) => e.type === 'error');
    expect(err).toBeDefined();
    expect(err && err.type === 'error' ? err.message : '').toMatch(/não respondeu/i);
  });

  it('emite error se o stream SSE ficar inativo no meio da resposta', async () => {
    const eventos: ChatEvent[] = [];
    const s = new ChatService({
      env: { HESTIA_CHAT_API_KEY: 'sk-idle', HESTIA_CHAT_BASE_URL: 'https://api.exemplo/v1', HESTIA_CHAT_MODEL: 'm' },
      requestTimeoutMs: 40,
      fetch: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"oi"}}]}\n\n'));
              // Fica aberto sem enviar [DONE]
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
    });
    servicos.push(s);
    await s.send(pedido, (e) => eventos.push(e));
    const err = eventos.find((e) => e.type === 'error');
    expect(err).toBeDefined();
    expect(err && err.type === 'error' ? err.message : '').toMatch(/inativ|parou/i);
  });

  it('trata HTTP 200 application/json com erro ou mensagem completa', async () => {
    const eventosErro: ChatEvent[] = [];
    const s = new ChatService({
      env: { HESTIA_CHAT_API_KEY: 'sk-json', HESTIA_CHAT_BASE_URL: 'https://api.exemplo/v1', HESTIA_CHAT_MODEL: 'm' },
      fetch: async () =>
        new Response(JSON.stringify({ error: { message: 'cota excedida' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    });
    servicos.push(s);
    await s.send(pedido, (e) => eventosErro.push(e));
    expect(eventosErro).toContainEqual({ type: 'error', threadId: 't1', message: 'cota excedida' });

    const eventosOk: ChatEvent[] = [];
    const s2 = new ChatService({
      env: { HESTIA_CHAT_API_KEY: 'sk-json2', HESTIA_CHAT_BASE_URL: 'https://api.exemplo/v1', HESTIA_CHAT_MODEL: 'm' },
      fetch: async () =>
        new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'resposta única' } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    });
    servicos.push(s2);
    await s2.send(pedido, (e) => eventosOk.push(e));
    expect(eventosOk).toContainEqual({ type: 'delta', threadId: 't1', text: 'resposta única' });
    expect(eventosOk.at(-1)).toEqual({ type: 'done', threadId: 't1' });
  });

  it('emite evento error se chat.send rejeitar inesperadamente no bridge', async () => {
    const fakeChat = {
      send: async () => {
        throw new Error('falha interna inesperada');
      },
      dispose: () => undefined,
    } as unknown as ChatService;
    const bridge = new McpBridge(new MockTransport(), {}, { chat: fakeChat });
    const emitidos: unknown[] = [];
    bridge.setEventSink((_name, data) => emitidos.push(data));
    await bridge.handleRpc('chat.send', pedido);
    await new Promise((r) => setTimeout(r, 30));
    expect(emitidos).toContainEqual({ type: 'error', threadId: 't1', message: 'falha interna inesperada' });
    await bridge.dispose();
  });
});
