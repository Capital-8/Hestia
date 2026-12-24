import { describe as suite, expect, it } from 'vitest';
import { createChatTransport, parseChatEvent, type ChatAgent } from './client.ts';
import type { ChatEvent, ChatMessage, ChatSendRequest } from './types.ts';

function agenteFalso(): ChatAgent & {
  readonly pedidos: Array<{ method: string; params?: Readonly<Record<string, unknown>> }>;
  responder(method: string, valor: unknown): void;
  emitir(event: string, data: unknown): void;
  assinantes(): number;
} {
  const respostas = new Map<string, unknown>();
  const ouvintes = new Set<(event: string, data: unknown) => void>();
  const pedidos: Array<{ method: string; params?: Readonly<Record<string, unknown>> }> = [];
  return {
    pedidos,
    async request(method, params) {
      pedidos.push({ method, ...(params ? { params } : {}) });
      if (!respostas.has(method)) throw new Error(`sem resposta para ${method}`);
      return respostas.get(method);
    },
    subscribe(listener) {
      ouvintes.add(listener);
      return () => {
        ouvintes.delete(listener);
      };
    },
    responder(method, valor) {
      respostas.set(method, valor);
    },
    emitir(event, data) {
      for (const ouvinte of [...ouvintes]) ouvinte(event, data);
    },
    assinantes: () => ouvintes.size,
  };
}

const mensagem = (id: string, text: string): ChatMessage => ({ id, role: 'user', text, at: 1 });

suite('evento do chat', () => {
  it('aceita delta, done, error e tool; recusa o resto', () => {
    expect(parseChatEvent({ type: 'delta', threadId: 't1', text: 'oi' })).toEqual({ type: 'delta', threadId: 't1', text: 'oi' });
    expect(parseChatEvent({ type: 'done', threadId: 't1' })).toEqual({ type: 'done', threadId: 't1' });
    expect(parseChatEvent({ type: 'error', threadId: 't1', message: 'falhou' })).toEqual({
      type: 'error',
      threadId: 't1',
      message: 'falhou',
    });
    expect(parseChatEvent({ type: 'tool', threadId: 't1', callId: 'c1', name: 'hestia_action', status: 'running', detail: 'parede.criar' })).toEqual({
      type: 'tool',
      threadId: 't1',
      callId: 'c1',
      name: 'hestia_action',
      status: 'running',
      detail: 'parede.criar',
    });
    expect(parseChatEvent({ type: 'tool', threadId: 't1', callId: 'c1', name: 'hestia_query', status: 'talvez' })).toBeNull();
    expect(parseChatEvent({ type: 'tool', threadId: 't1', callId: '', name: 'hestia_query', status: 'done' })).toBeNull();
    expect(parseChatEvent({ type: 'delta', threadId: 't1' })).toBeNull();
    expect(parseChatEvent({ type: 'delta', threadId: '', text: 'x' })).toBeNull();
    expect(parseChatEvent({ type: 'outro', threadId: 't1' })).toBeNull();
    expect(
      parseChatEvent({
        type: 'critic',
        threadId: 't1',
        report: { notaGeral: 8.5, grave: 0, importante: 0, observacao: 0, porPavimento: [], achados: [], rodada: 1 },
      }),
    ).toEqual({
      type: 'critic',
      threadId: 't1',
      report: { notaGeral: 8.5, grave: 0, importante: 0, observacao: 0, porPavimento: [], achados: [], rodada: 1 },
    });
    expect(parseChatEvent({ type: 'critic', threadId: 't1', report: { ruim: true } })).toBeNull();
    expect(parseChatEvent(null)).toBeNull();
    expect(parseChatEvent('delta')).toBeNull();
  });
});

suite('transporte do chat', () => {
  it('assina só chat.event e repassa eventos válidos', () => {
    const agente = agenteFalso();
    const transporte = createChatTransport(agente);
    const recebidos: ChatEvent[] = [];
    const cancelar = transporte.onEvent((e) => recebidos.push(e));
    agente.emitir('session.changed', { id: 's1' });
    agente.emitir('chat.event', { type: 'delta', threadId: 't1', text: 'a' });
    agente.emitir('chat.event', { type: 'delta' });
    agente.emitir('chat.event', { type: 'done', threadId: 't1' });
    expect(recebidos).toEqual([
      { type: 'delta', threadId: 't1', text: 'a' },
      { type: 'done', threadId: 't1' },
    ]);
    expect(agente.assinantes()).toBe(1);
    cancelar();
    expect(agente.assinantes()).toBe(0);
  });

  it('envia o histórico truncado e devolve o threadId do bridge', async () => {
    const agente = agenteFalso();
    agente.responder('chat.send', { threadId: 'remoto' });
    const transporte = createChatTransport(agente);
    const messages = Array.from({ length: 205 }, (_, i) => mensagem(`m${i}`, `texto ${i}`));
    const pedido: ChatSendRequest = { threadId: 't1', projectId: 'p1', messages };
    expect(await transporte.send(pedido)).toEqual({ threadId: 'remoto' });
    const enviado = agente.pedidos.find((p) => p.method === 'chat.send');
    const params = enviado?.params as { messages: readonly ChatMessage[] } | undefined;
    expect(params?.messages).toHaveLength(200);
    expect(params?.messages[0]?.id).toBe('m5');
    expect(params?.messages.at(-1)?.id).toBe('m204');
  });

  it('lê chat.info e cancela pelo threadId', async () => {
    const agente = agenteFalso();
    agente.responder('chat.info', { configured: true, model: 'modelo-x', host: '127.0.0.1' });
    agente.responder('chat.cancel', null);
    const transporte = createChatTransport(agente);
    expect(await transporte.info()).toEqual({ configured: true, model: 'modelo-x', host: '127.0.0.1' });
    await transporte.cancel('t1');
    expect(agente.pedidos.map((p) => p.method)).toEqual(['chat.info', 'chat.cancel']);
    expect(agente.pedidos[1]?.params).toEqual({ threadId: 't1' });
  });

  it('manda chat.configure com base/model/chave e devolve o novo provedor', async () => {
    const agente = agenteFalso();
    agente.responder('chat.configure', { configured: true, model: 'gpt-4o-mini', host: 'api.openai.com' });
    const transporte = createChatTransport(agente);
    const resultado = await transporte.configure({
      baseUrl: ' https://api.openai.com/v1 ',
      model: ' gpt-4o-mini ',
      apiKey: ' sk-segredo ',
    });
    expect(resultado).toEqual({ configured: true, model: 'gpt-4o-mini', host: 'api.openai.com' });
    expect(agente.pedidos.at(-1)).toEqual({
      method: 'chat.configure',
      params: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-segredo' },
    });
  });

  it('omite a chave vazia (provedor local) e recusa URL/modelo vazios', async () => {
    const agente = agenteFalso();
    agente.responder('chat.configure', { configured: true, model: 'llama3.2' });
    const transporte = createChatTransport(agente);
    await transporte.configure({ baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2', apiKey: '   ' });
    expect(agente.pedidos.at(-1)?.params).toEqual({ baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2' });
    await expect(transporte.configure({ baseUrl: 'api.openai.com', model: 'm' })).rejects.toThrow(/URL base/);
    await expect(transporte.configure({ baseUrl: 'https://x/v1', model: ' ' })).rejects.toThrow(/modelo/);
  });

  it('recusa info/send malformados e não cancela sem id', async () => {
    const agente = agenteFalso();
    agente.responder('chat.info', { configured: 'sim' });
    agente.responder('chat.send', {});
    const transporte = createChatTransport(agente);
    await expect(transporte.info()).rejects.toThrow(/chat.info/);
    await expect(transporte.send({ threadId: 't1', projectId: 'p', messages: [] })).rejects.toThrow(/threadId/);
    await transporte.cancel('  ');
    expect(agente.pedidos.some((p) => p.method === 'chat.cancel')).toBe(false);
  });

  it('lista modelos com base/chave e devolve ids válidos, sem repetição e ordenados', async () => {
    const agente = agenteFalso();
    agente.responder('chat.models', {
      models: [
        { id: 'gpt-b', ownedBy: 'openai' },
        { id: ' gpt-a ' },
        { id: 'gpt-a' },
        { id: '' },
        { id: 42 },
        'gpt-c',
      ],
    });
    const transporte = createChatTransport(agente);
    expect(await transporte.models({ baseUrl: ' https://api.openai.com/v1 ', apiKey: ' sk-segredo ' })).toEqual({
      models: [{ id: 'gpt-a' }, { id: 'gpt-b', ownedBy: 'openai' }],
    });
    expect(agente.pedidos.at(-1)).toEqual({
      method: 'chat.models',
      params: { baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-segredo' },
    });
  });

  it('só com a chave (detecção) ou sem nada (chave salva no bridge): sem baseUrl no pedido, lê base e provedor', async () => {
    const agente = agenteFalso();
    agente.responder('chat.models', { models: [{ id: 'm1' }], baseUrl: 'https://api.deepseek.com/v1', provider: 'DeepSeek' });
    const transporte = createChatTransport(agente);
    expect(await transporte.models({ apiKey: ' sk-x ' })).toEqual({
      models: [{ id: 'm1' }],
      baseUrl: 'https://api.deepseek.com/v1',
      provider: 'DeepSeek',
    });
    expect(agente.pedidos.at(-1)).toEqual({ method: 'chat.models', params: { apiKey: 'sk-x' } });
    await transporte.models({});
    expect(agente.pedidos.at(-1)).toEqual({ method: 'chat.models', params: {} });
  });

  it('chat.info expõe baseUrl, keyOnBridge e provider (nunca a chave)', async () => {
    const agente = agenteFalso();
    agente.responder('chat.info', {
      configured: false,
      model: '',
      host: 'openrouter.ai',
      baseUrl: 'https://openrouter.ai/api/v1',
      keyOnBridge: true,
      provider: 'OpenRouter',
    });
    expect(await createChatTransport(agente).info()).toEqual({
      configured: false,
      model: '',
      host: 'openrouter.ai',
      baseUrl: 'https://openrouter.ai/api/v1',
      keyOnBridge: true,
      provider: 'OpenRouter',
    });
  });

  it('busca sem chave em provedor local e recusa URL/resposta inválidas', async () => {
    const agente = agenteFalso();
    agente.responder('chat.models', { models: [] });
    const transporte = createChatTransport(agente);
    expect(await transporte.models({ baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '   ' })).toEqual({ models: [] });
    expect(agente.pedidos.at(-1)?.params).toEqual({ baseUrl: 'http://127.0.0.1:11434/v1' });

    await expect(transporte.models({ baseUrl: 'api.local/v1' })).rejects.toThrow(/URL base/);
    agente.responder('chat.models', { data: [] });
    await expect(transporte.models({ baseUrl: 'https://x/v1' })).rejects.toThrow(/chat.models/);
    agente.responder('chat.models', { models: [{ id: '' }] });
    await expect(transporte.models({ baseUrl: 'https://x/v1' })).rejects.toThrow(/nenhum modelo válido/);
  });
});

suite('gravação: eventos e RPC do cartão', () => {
  it('lê proposal e applied e descarta formatos inválidos', () => {
    expect(parseChatEvent({ type: 'proposal', threadId: 't', proposalId: 'p1', title: 'parede.criar', summary: '4 comandos' })).toEqual({
      type: 'proposal',
      threadId: 't',
      proposalId: 'p1',
      title: 'parede.criar',
      summary: '4 comandos',
    });
    expect(parseChatEvent({ type: 'proposal', threadId: 't' })).toBeNull();
    expect(parseChatEvent({ type: 'applied', threadId: 't', count: 2 })).toEqual({ type: 'applied', threadId: 't', count: 2 });
    expect(parseChatEvent({ type: 'applied', threadId: 't', count: 0 })).toBeNull();
  });

  it('policy, decide e undo falam os métodos do bridge', async () => {
    const agente = agenteFalso();
    agente.responder('chat.policy', { configured: true, model: 'm', confirmBeforeApply: false });
    agente.responder('chat.decide', { decided: true });
    agente.responder('chat.undo', { ok: false, code: 'undo_not_mine', message: 'não é do assistente' });
    const t = createChatTransport(agente);
    expect(await t.policy(false)).toMatchObject({ confirmBeforeApply: false });
    await t.decide(' prop_1 ', true);
    expect(await t.undo()).toEqual({ ok: false, code: 'undo_not_mine', message: 'não é do assistente' });
    expect(agente.pedidos.map((p) => p.method)).toEqual(['chat.policy', 'chat.decide', 'chat.undo']);
    expect(agente.pedidos[1]?.params).toEqual({ proposalId: 'prop_1', apply: true });
  });
});

suite('cartão vencido', () => {
  it('Aplicar num pedido que já venceu avisa que nada foi alterado', async () => {
    const agente = agenteFalso();
    agente.responder('chat.decide', { decided: false });
    const t = createChatTransport(agente);
    await expect(t.decide('prop_1', true)).rejects.toThrow(/nada foi alterado/);
    await expect(t.decide('prop_1', false)).resolves.toBeUndefined();
  });
});
