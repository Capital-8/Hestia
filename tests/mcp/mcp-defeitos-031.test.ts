/**
 * Frente MCP 1 de 3 (defeitos destrutivos): confirmação antes de gravar nas tools MCP, apagar muitos elementos
 * sempre pergunta, catálogo compacto/paginado, initialize sem app pareado e propagação do código de erro do app.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionError, type ActionDef, type ProjectSnapshot } from '../../packages/action-api/src/types.ts';
import type { ChatEvent } from '../../packages/action-api/src/chat.ts';
import { PROPOSTA_TIMEOUT_MS, PoliticaDeGravacao } from '../../tools/hestia-mcp/src/chatPolitica.ts';
import { McpBridge } from '../../tools/hestia-mcp/src/bridge.ts';
import { MockTransport, WsTransport } from '../../tools/hestia-mcp/src/host.ts';
import { executeChatTool, type ChatToolPorts } from '../../tools/hestia-mcp/src/chatTools.ts';
import { createMockHost } from '../../packages/action-api/src/mock.ts';
import { settlePending } from '../../tools/hestia-mcp/src/wsRpc.ts';

async function chamar(
  bridge: McpBridge,
  name: string,
  args: Readonly<Record<string, unknown>> = {},
): Promise<{ structuredContent?: Record<string, unknown>; isError?: boolean }> {
  const resposta = await bridge.handle({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } });
  if (!resposta || !('result' in resposta)) throw new Error(`falha JSON-RPC: ${JSON.stringify(resposta)}`);
  return resposta.result as { structuredContent?: Record<string, unknown>; isError?: boolean };
}

function dados(r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> {
  return r.structuredContent ?? {};
}

async function esperar(condicao: () => boolean, limiteMs = 1000): Promise<void> {
  const inicio = Date.now();
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs) throw new Error('timeout esperando condição');
    await new Promise((r) => setTimeout(r, 2));
  }
}

async function comBridge(): Promise<{
  bridge: McpBridge;
  transport: MockTransport;
  eventos: ChatEvent[];
}> {
  const transport = new MockTransport();
  const bridge = new McpBridge(transport);
  await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  const eventos: ChatEvent[] = [];
  bridge.setEventSink((name, data) => {
    if (name === 'chat.event') eventos.push(data as ChatEvent);
    return true;
  });
  return { bridge, transport, eventos };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('confirmação antes de aplicar nas tools MCP', () => {
  it('mutate dryRun:false mostra o cartão, espera a pessoa e Descartar não altera nada', async () => {
    const { bridge, transport, eventos } = await comBridge();
    const pendente = chamar(bridge, 'mutate', {
      commands: [{ type: 'addWall', wall: { id: 'w_conf' } }],
      dryRun: false,
    });
    await esperar(() => eventos.some((e) => e.type === 'proposal'));
    const cartao = eventos.find((e): e is Extract<ChatEvent, { type: 'proposal' }> => e.type === 'proposal')!;
    expect(cartao.title).toBe('mutate');
    expect(transport.host.project().elements.w_conf).toBeUndefined();
    expect(transport.host.project().rev).toBe(1);

    expect(await bridge.handleRpc('chat.decide', { proposalId: cartao.proposalId, apply: false })).toEqual({ decided: true });
    const resultado = dados(await pendente);
    expect(resultado).toMatchObject({ dryRun: false, applied: 0, discarded: true });
    expect(transport.host.project().elements.w_conf).toBeUndefined();
    expect(transport.host.project().rev).toBe(1);
    await bridge.dispose();
  });

  it('action dryRun:false só grava depois de Aplicar', async () => {
    const { bridge, transport, eventos } = await comBridge();
    const pendente = chamar(bridge, 'action', {
      id: 'nivel.criar',
      params: { name: 'Cobertura', elevation: 6 },
      dryRun: false,
    });
    await esperar(() => eventos.some((e) => e.type === 'proposal'));
    const cartao = eventos.find((e): e is Extract<ChatEvent, { type: 'proposal' }> => e.type === 'proposal')!;
    expect(transport.host.project().levels).toHaveLength(2);
    await bridge.handleRpc('chat.decide', { proposalId: cartao.proposalId, apply: true });
    const resultado = dados(await pendente);
    expect(resultado).toMatchObject({ dryRun: false, applied: 1 });
    expect(transport.host.project().levels.map((l) => l.name)).toContain('Cobertura');
    await bridge.dispose();
  });

  it('tempo esgotado do cartão não altera nada', async () => {
    vi.useFakeTimers();
    const { bridge, transport, eventos } = await comBridge();
    const pendente = chamar(bridge, 'mutate', {
      commands: [{ type: 'addWall', wall: { id: 'w_timeout' } }],
      dryRun: false,
    });
    for (let i = 0; i < 50 && !eventos.some((e) => e.type === 'proposal'); i++) await Promise.resolve();
    expect(eventos.some((e) => e.type === 'proposal')).toBe(true);
    await vi.advanceTimersByTimeAsync(PROPOSTA_TIMEOUT_MS + 10);
    const resultado = dados(await pendente);
    expect(resultado).toMatchObject({ applied: 0, discarded: true });
    expect(transport.host.project().elements.w_timeout).toBeUndefined();
    await bridge.dispose();
  });

  it('apagar muitos elementos pede confirmação mesmo com a opção desligada', async () => {
    const { bridge, transport, eventos } = await comBridge();
    await bridge.handleRpc('chat.policy', { confirmBeforeApply: false });
    const ids = ['wa', 'wb', 'wc', 'wd', 'we', 'wf'];
    const criado = dados(
      await chamar(bridge, 'mutate', {
        commands: ids.map((id) => ({ type: 'addWall', wall: { id } })),
        dryRun: false,
      }),
    );
    expect(criado).toMatchObject({ applied: 6 });
    expect(Object.keys(transport.host.project().elements)).toHaveLength(6);
    eventos.length = 0;

    const pendente = chamar(bridge, 'mutate', { commands: [{ type: 'deleteElements', ids }], dryRun: false });
    await esperar(() => eventos.some((e) => e.type === 'proposal'));
    const cartao = eventos.find((e): e is Extract<ChatEvent, { type: 'proposal' }> => e.type === 'proposal')!;
    expect(cartao.summary).toContain('-');
    expect(Object.keys(transport.host.project().elements)).toHaveLength(6);
    await bridge.handleRpc('chat.decide', { proposalId: cartao.proposalId, apply: false });
    expect(dados(await pendente)).toMatchObject({ applied: 0, discarded: true });
    expect(Object.keys(transport.host.project().elements)).toHaveLength(6);
    await bridge.dispose();
  });

  it('o chat interno usa a mesma política e força confirmação em exclusão em massa', async () => {
    const p = new PoliticaDeGravacao();
    p.definirConfirmarAntes(false);
    const eventos: ChatEvent[] = [];
    const ctx = p.contexto('t1', (e) => eventos.push(e), new AbortController().signal);
    let resolvida = false;
    const espera = ctx.permitir({ title: 'mutate', summary: '1 comandos -6', forcar: true }).then((r) => {
      resolvida = true;
      return r;
    });
    await Promise.resolve();
    expect(resolvida).toBe(false);
    expect(eventos.some((e) => e.type === 'proposal')).toBe(true);
    const id = (eventos.find((e) => e.type === 'proposal') as { proposalId: string }).proposalId;
    p.decidir(id, false);
    expect(await espera).toBe(false);

    const perguntas: boolean[] = [];
    const portas: ChatToolPorts = {
      query: async () => undefined,
      listActions: async () => [],
      describeAction: async () => undefined,
      runAction: async () => ({ rev: 1, commands: [{ type: 'deleteElements', ids: ['1', '2', '3', '4', '5', '6'] }] }),
      apply: async () => ({ ok: true, applied: 0, rev: 1, rehearsal: { created: 0, changed: 0, deleted: 6, errors: [] } }),
      capture: async () => ({ kind: 'plan', mime: 'image/png', base64: 'AA==', width: 64, height: 64 }),
    };
    const r = await executeChatTool('hestia_action', { id: 'elemento.apagar', apply: true }, {
      ...portas,
      contexto: {
        group: 'g1',
        permitir: async (proposta) => {
          perguntas.push(proposta.forcar === true);
          return false;
        },
        aoAplicar: () => undefined,
      },
    });
    expect(perguntas).toEqual([true]);
    expect(r.result).toMatchObject({ applied: false, discarded: true });
  });
});

describe('catálogo compacto e paginado (D5)', () => {
  it('schema sem action devolve itens compactos e aceita limit/offset/filtro sem estourar o tamanho', async () => {
    const host = createMockHost();
    for (let i = 0; i < 80; i++) {
      const def: ActionDef = {
        id: `teste.a${i}`,
        group: 'model',
        title: { pt: `Ação ${i}`, en: `Action ${i}` },
        description: { pt: `Descrição ${i} ${'d'.repeat(400)}`, en: `Description ${i}` },
        params: {
          type: 'object',
          properties: { campo: { type: 'string', description: { pt: 'c '.repeat(300), en: 'f '.repeat(300) } } },
        },
        headless: true,
        mutates: true,
        run: () => ({ result: { n: i } as ProjectSnapshot as never }),
      };
      host.registry.register(def);
    }
    const bridge = new McpBridge(new MockTransport({ host }));
    await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    const catalogo = dados(await chamar(bridge, 'schema'));
    expect(catalogo.count).toBe(83);
    expect(catalogo.returned).toBe(83);
    expect(JSON.stringify(catalogo).length).toBeLessThan(20_000);
    const acoes = catalogo.actions as Array<Record<string, unknown>>;
    expect(acoes[0]).toMatchObject({ id: 'nivel.criar', group: 'project', mutates: true });
    expect(acoes[0]?.params).toBeUndefined();

    const pagina = dados(await chamar(bridge, 'schema', { limit: 10, offset: 10 }));
    expect(pagina).toMatchObject({ count: 83, returned: 10, offset: 10, limit: 10, hasMore: true, nextOffset: 20 });
    expect((pagina.actions as unknown[]).length).toBe(10);

    const filtrado = dados(await chamar(bridge, 'schema', { filter: 'teste.a1', limit: 5 }));
    expect(filtrado.count).toBe(11);
    expect((filtrado.actions as Array<{ id: string }>).every((a) => a.id.includes('teste.a1'))).toBe(true);
    await bridge.dispose();
  });
});

describe('initialize sem app pareado e código de erro do app', () => {
  it('responde initialize/tools/list sem app e só falha na ferramenta com "pareie o app"', async () => {
    const transport = new WsTransport({ port: 0, token: 'token-de-teste-com-32-caracteres!!' });
    vi.spyOn(transport.server, 'start').mockResolvedValue(0);
    vi.spyOn(transport.server, 'request').mockRejectedValue(
      new ActionError('forbidden', 'o app não está pareado em ws://127.0.0.1:0/agent', { pareado: false }),
    );
    const bridge = new McpBridge(transport);
    const init = await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(init).toMatchObject({ result: { protocolVersion: '2024-11-05' } });
    expect(bridge.initialized).toBe(true);
    const lista = await bridge.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect((lista as { result: { tools: unknown[] } }).result.tools).toHaveLength(10);
    const chamada = await bridge.handle({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'schema', arguments: {} },
    });
    expect(chamada).toMatchObject({ error: { code: -32002 } });
    expect(JSON.stringify(chamada)).toMatch(/pareie|pareado/i);
    await bridge.dispose();
  });

  it('erro do app mantém o código (not_found não vira internal)', () => {
    let recebido: ActionError | undefined;
    const timer = setTimeout(() => undefined, 1000);
    const pendentes = new Map([
      [
        'b1',
        {
          resolve: () => undefined,
          reject: (e: Error) => {
            recebido = e as ActionError;
          },
          timer,
        },
      ],
    ]);
    settlePending({ id: 'b1', error: { code: 'not_found', message: 'não achei' } }, pendentes);
    expect(recebido).toBeInstanceOf(ActionError);
    expect(recebido?.code).toBe('not_found');
    clearTimeout(timer);
  });
});
