import { describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, type Project } from '@hestia/model';
import type { ChatEvent } from '../../packages/action-api/src/chat.ts';
import type { SessionInfo } from '../../packages/action-api/src/session.ts';
import { ActionError, type JsonValue } from '../../packages/action-api/src/types.ts';
import { criarActions } from '../../apps/web/src/actions/criador/acoesCriar.ts';
import { corpoActions } from '../../apps/web/src/actions/criador/acoesCorpo.ts';
import { conferirActions } from '../../apps/web/src/actions/criador/acoesConferir.ts';
import { compararActions } from '../../apps/web/src/actions/criador/acoesComparar.ts';
import { conferenciaActions } from '../../apps/web/src/actions/criador/forma/conferencia/acao.ts';
import { referenciaActions } from '../../apps/web/src/actions/criador/forma/acoesReferencia.ts';
import { definirCodecs, limparReferencias } from '../../apps/web/src/actions/criador/forma/sessao.ts';
import { McpBridge } from '../../tools/hestia-mcp/src/bridge.ts';
import { ChatService } from '../../tools/hestia-mcp/src/chat.ts';
import type { HostTransport } from '../../tools/hestia-mcp/src/host.ts';
import { createChatTransport, type ChatAgent } from '../../apps/web/src/chat/client.ts';
import { createChatStore } from '../../apps/web/src/chat/store.ts';

const PNG_1X1_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PNG_1X1_B64 = PNG_1X1_BYTES.toString('base64');
const ACOES = [...criarActions, ...corpoActions, ...conferirActions, ...compararActions, ...referenciaActions, ...conferenciaActions];

function criarHostCriador() {
  let projeto: Project = createEmptyProject('bridge_e2e');
  let rev = 1;
  let seq = 0;
  let ultimoGrupo: string | undefined;
  let snapAntesGrupo: Project | null = null;

  const sessao: SessionInfo = {
    id: 'ses_1',
    name: 'Hestia',
    color: '#3b82f6',
    agent: 'mock',
    cursor: { x: 0, y: 0, visible: false },
    selection: [],
    view: { kind: '3d' },
  };
  const transport: HostTransport = {
    kind: 'mock',
    openSession: async () => sessao,
    closeSession: async () => undefined,
    info: async () => ({ session: sessao, rev, levels: [], elements: 0, actions: ACOES.length, capture: { kinds: ['movel'] } }),
    setCursor: async () => sessao,
    setSelection: async () => sessao,
    setView: async () => sessao,
    listActions: async () => ACOES.map((a) => ({ id: a.id, group: a.group, permission: a.mutates ? 'write' : 'read', title: a.title, description: a.description, params: a.params, mutates: a.mutates })),
    describeAction: async (id) => {
      const a = ACOES.find((x) => x.id === id);
      return a ? { id: a.id, group: a.group, permission: a.mutates ? 'write' : 'read', title: a.title, description: a.description, params: a.params, mutates: a.mutates } : undefined;
    },
    runAction: async (_sid, id, params) => {
      const a = ACOES.find((x) => x.id === id);
      if (!a) throw new ActionError('not_found', `ação inexistente: ${id}`);
      const res = await a.run(
        { sessionId: 'ses_1', pluginId: null, rev, read: () => projeto as unknown as ReturnType<Parameters<typeof a.run>[0]['read']>, newId: (p) => `${p}_${++seq}` },
        params as Readonly<Record<string, JsonValue>>,
      );
      return { rev, commands: res.commands ?? [], ...(res.result !== undefined ? { result: res.result } : {}) };
    },
    apply: async (_sid, _label, commands, opts) => {
      if (opts?.dryRun) return { ok: true, applied: commands.length, rev, rehearsal: { created: 0, changed: commands.length, deleted: 0, errors: [] } };
      if (opts?.group !== ultimoGrupo) {
        ultimoGrupo = opts?.group;
        snapAntesGrupo = structuredClone(projeto);
      }
      for (const c of commands) applyCommand(projeto, c as Parameters<typeof applyCommand>[1]);
      rev += 1;
      return { ok: true, applied: commands.length, rev, rehearsal: { created: 0, changed: commands.length, deleted: 0, errors: [] } };
    },
    undo: async () => {
      if (!snapAntesGrupo) return { ok: false, code: 'empty', message: 'vazio' };
      projeto = snapAntesGrupo;
      snapAntesGrupo = null;
      ultimoGrupo = undefined;
      rev += 1;
      return { ok: true, rev };
    },
    capture: async (req) => ({ kind: req.kind, mime: 'image/png', base64: PNG_1X1_B64, width: 160, height: 120 }),
  };

  return { transport, projeto: () => projeto };
}

function criarAgenteBridge(bridge: McpBridge): ChatAgent {
  const ouvintes = new Set<(event: string, data: unknown) => void>();
  bridge.setEventSink((name, data) => {
    for (const o of ouvintes) o(name, data);
    return ouvintes.size;
  });
  return {
    request: (method, params) => bridge.handleRpc(method, params),
    subscribe: (listener) => {
      ouvintes.add(listener);
      return () => ouvintes.delete(listener);
    },
  };
}

function sseResponse(payloads: unknown[]): Response {
  const txt = payloads.map((p) => `data: ${JSON.stringify(p)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(txt, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

async function esperarFim(store: ReturnType<typeof createChatStore>): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (!store.getState().streaming) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('timeout esperando fim do turno no bridge');
}

describe('E2E bridge MCP — ciclo real de moveis, busca com imagem e rollback', () => {
  it('fluxo completo pelo bridge: busca baixa imagem segura, 2 rodadas com rollback real em 1 undo, refinoDecide e chat.referencias', async () => {
    const { transport, projeto } = criarHostCriador();
    let streamIdx = 0;
    let revIdx = 0;
    const chamadasJson: Record<string, unknown>[] = [];
    const urlsImagem: string[] = [];

    const fetchMock: typeof globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('.png')) {
        urlsImagem.push(url);
        return new Response(PNG_1X1_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      if (body.stream === false || Array.isArray(body.tools) && !body.stream) {
        chamadasJson.push(body);
        if (Array.isArray(body.tools)) {
          return new Response(JSON.stringify({
            choices: [{
              message: {
                content: 'Ficha e foto encontradas',
                annotations: [{
                  type: 'url_citation',
                  url_citation: { url: 'https://fabricantealfa.example/cadeira', title: 'Cadeira Alfa', image_url: 'https://fabricantealfa.example/cadeira.png' },
                }],
              },
            }],
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        revIdx += 1;
        const resp =
          revIdx === 1
            ? { notas: { silhueta: 7.5, vaosApoios: 8, volumes: 8, pecas: 7.5, materiais: 8 }, defeitos: [{ gravidade: 'importante', grupo: 'pecas', descricao: 'ajustar perna' }], resumo: 'v1' }
            : { notas: { silhueta: 3, vaosApoios: 3, volumes: 4, pecas: 2, materiais: 7 }, defeitos: [{ gravidade: 'grave', grupo: 'pecas', descricao: 'encosto solto' }], resumo: 'v2 pior' };
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(resp) } }], usage: { cost: 0.015 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      const n = streamIdx++;
      if (n === 0) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 't1', function: { name: 'hestia_busca_referencia', arguments: JSON.stringify({ fabricante: 'Fabricante Alfa', modelo: 'Cadeira', tipoPeca: 'cadeira' }) } }] } }] }]);
      if (n === 1) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 't2', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Cadeira Alfa', largura: 500, altura: 850, profundidade: 520 } }) } }] } }] }]);
      if (n === 2) {
        const fid = Object.keys(projeto().componentFamilies ?? {})[0]!;
        return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 't3', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.corpo', apply: true, params: { familiaId: fid, id: 'assento', forma: { tipo: 'caixa', tamanho: [500, 520, 450] }, material: 'comp_carvalho', posicao: [0, 0, 0] } }) } }] } }] }]);
      }
      if (n === 3) return sseResponse([{ choices: [{ delta: { content: 'v1 pronta' } }] }, { usage: { cost: 0.01 } }]);
      if (n === 4) {
        const fid = Object.keys(projeto().componentFamilies ?? {})[0]!;
        return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 't4', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.corpo', apply: true, params: { familiaId: fid, id: 'peca_ruim', forma: { tipo: 'caixa', tamanho: [200, 200, 300] }, material: 'comp_branco', posicao: [100, 100, 450] } }) } }] } }] }]);
      }
      return sseResponse([{ choices: [{ delta: { content: 'v2 pronta' } }] }, { usage: { cost: 0.01 } }]);
    };

    const bridge = new McpBridge(transport, {}, {
      chat: new ChatService({
        env: { HESTIA_CHAT_API_KEY: 'simulada', HESTIA_CHAT_MODEL: 'openai/gpt-4o-mini', HESTIA_CHAT_BASE_URL: 'https://openrouter.ai/api/v1' },
        fetch: fetchMock,
        resolverDns: async () => ['93.184.216.34'],
        visaoDoModelo: () => true,
        conferirVisualmente: false,
        executeTool: async (name, args, contexto) => {
          const { executeChatTool } = await import('../../packages/action-api/src/chatCore/tools.ts');
          return executeChatTool(name, args, {
            query: async () => undefined,
            listActions: () => transport.listActions(),
            describeAction: (id) => transport.describeAction(id),
            runAction: (id, p) => transport.runAction('ses_1', id, p),
            apply: (id, cmds, o) => transport.apply('ses_1', id, cmds, o),
            capture: (r) => transport.capture(r),
            undo: () => transport.undo('ses_1'),
            ...(contexto ? { contexto } : {}),
          });
        },
        capturar: (r) => transport.capture(r),
        executarAcaoLeitura: async (id, p) => (await transport.runAction('ses_1', id, p)).result,
        reverterFamilia: async (snapshot, group) => {
          await transport.apply('ses_1', 'criador.reverter', [{ type: 'upsertFamily', family: snapshot }], { group });
        },
      }),
    });

    const agente = criarAgenteBridge(bridge);
    const cliente = createChatTransport(agente);
    const evs: ChatEvent[] = [];
    cliente.onEvent((e) => evs.push(e));

    const store = createChatStore({ transport: cliente });
    await store.getState().load('proj_b');
    store.getState().definirConfirmar(false);
    store.getState().definirMovelPrefs({ webSearchConsentAccepted: true, maxRounds: 3, maxCostUsd: 1.0, separateReviewEnabled: true });

    await store.getState().send('Modele a Cadeira Alfa', [{ mime: 'image/png', base64: PNG_1X1_B64, caption: 'Anexo' }]);
    await esperarFim(store);

    expect(urlsImagem).toEqual(['https://fabricantealfa.example/cadeira.png']);
    expect(store.getState().referencias?.itens[0]?.thumbnail?.base64).toBe(PNG_1X1_B64);
    expect(store.getState().rodadasRefino).toHaveLength(2);
    expect(store.getState().rodadasRefino[1]?.revertidoPara).toBe(1);
    const fam = Object.values(projeto().componentFamilies ?? {})[0]!;
    expect(fam.corpos?.some((c) => c.id === 'peca_ruim')).toBe(false);

    // Undo único remove o turno inteiro
    const undone = await cliente.undo();
    expect(undone.ok).toBe(true);
    expect(Object.keys(projeto().componentFamilies ?? {})).toHaveLength(0);

    // chat.refinoDecide responde via bridge (sem erro de método desconhecido)
    const dec = await bridge.handleRpc('chat.refinoDecide', { threadId: 't_inexistente', acao: 'parar' });
    expect(dec).toEqual({ decided: false });

    // chat.referencias sincroniza remoção
    await bridge.handleRpc('chat.referencias', { threadId: store.getState().thread!.id, card: null });
    await bridge.dispose();
  });

  it('opcoes mudam o comportamento no bridge: sem revisao separada, maxRounds, maxCostUsd, webSearchEnabled, confirmStages e aceitar/parar', async () => {
    const { transport } = criarHostCriador();
    let idx = 0;
    const jsonCalls: unknown[] = [];
    const fetchMock: typeof globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      if (body.stream === false) {
        jsonCalls.push(body);
        return new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const n = idx++;
      if (n === 0) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'o1', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Mesa Opt', largura: 1200, altura: 750, profundidade: 800 } }) } }] } }] }]);
      if (n === 1) return sseResponse([{ choices: [{ delta: { content: 'ok' } }] }, { usage: { cost: 0.2 } }]);
      if (n === 2) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'o2', function: { name: 'hestia_busca_referencia', arguments: JSON.stringify({ fabricante: 'Alfa', modelo: 'M1', tipoPeca: 'mesa' }) } }] } }] }]);
      if (n === 3) return sseResponse([{ choices: [{ delta: { content: 'sem busca' } }] }]);
      if (n === 4) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'o3', function: { name: 'hestia_etapa_movel', arguments: JSON.stringify({ stage: 'volume', title: 'Etapa pausa' }) } }] } }] }]);
      return sseResponse([{ choices: [{ delta: { content: 'fim' } }] }]);
    };

    const bridge = new McpBridge(transport, {}, {
      chat: new ChatService({
        env: { HESTIA_CHAT_API_KEY: 'simulada', HESTIA_CHAT_MODEL: 'openai/gpt-4o-mini', HESTIA_CHAT_BASE_URL: 'https://openrouter.ai/api/v1' },
        fetch: fetchMock,
        resolverDns: async () => ['93.184.216.34'],
        visaoDoModelo: () => true,
        conferirVisualmente: false,
        executeTool: async (name, args, contexto) => {
          const { executeChatTool } = await import('../../packages/action-api/src/chatCore/tools.ts');
          return executeChatTool(name, args, {
            query: async () => undefined,
            listActions: () => transport.listActions(),
            describeAction: (id) => transport.describeAction(id),
            runAction: (id, p) => transport.runAction('ses_1', id, p),
            apply: (id, cmds, o) => transport.apply('ses_1', id, cmds, o),
            capture: (r) => transport.capture(r),
            undo: () => transport.undo('ses_1'),
            ...(contexto ? { contexto } : {}),
          });
        },
        capturar: (r) => transport.capture(r),
        executarAcaoLeitura: async (id, p) => (await transport.runAction('ses_1', id, p)).result,
        reverterFamilia: async (snapshot, group) => {
          await transport.apply('ses_1', 'criador.reverter', [{ type: 'upsertFamily', family: snapshot }], { group });
        },
      }),
    });

    const store = createChatStore({ transport: createChatTransport(criarAgenteBridge(bridge)) });
    await store.getState().load('proj_b_opt');
    store.getState().definirConfirmar(false);
    store.getState().definirMovelPrefs({ separateReviewEnabled: false, maxRounds: 2, maxCostUsd: 0.05, webSearchEnabled: false, webSearchConsentAccepted: true, confirmStages: true });

    await store.getState().send('Crie uma mesa curva', undefined);
    await esperarFim(store);
    expect(jsonCalls).toHaveLength(0);
    expect(store.getState().rodadasRefino).toHaveLength(1);
    expect(store.getState().rodadasRefino[0]?.maxRodadas).toBe(2);
    expect(store.getState().rodadasRefino[0]?.motivoParada).toContain('limite de custo');

    await store.getState().send('Busque mesa Alfa M1', undefined);
    await esperarFim(store);
    expect(jsonCalls).toHaveLength(0);

    await store.getState().send('Etapa com pausa', undefined);
    for (let i = 0; i < 60 && store.getState().etapaAtual?.stage !== 'volume'; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(store.getState().etapaAtual?.awaitingConfirm).toBe(true);
    await store.getState().decidirEtapa(store.getState().etapaAtual!.stageId, { confirmado: true });
    await esperarFim(store);

    // Testa `chat.refinoDecide` real com 'aceitar' e 'parar' durante rodada aberta
    for (const [acao, esperado] of [['aceitar', 'aceito pela pessoa'], ['parar', 'parado pela pessoa']] as const) {
      let nLocal = 0;
      const hostLocal = criarHostCriador();
      const bLocal = new McpBridge(hostLocal.transport, {}, {
        chat: new ChatService({
          env: { HESTIA_CHAT_API_KEY: 'simulada', HESTIA_CHAT_MODEL: 'openai/gpt-4o-mini', HESTIA_CHAT_BASE_URL: 'https://openrouter.ai/api/v1' },
          fetch: async (_inp, init) => {
            const k = nLocal++;
            if (k === 0) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'd1', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Poltrona Dec', largura: 700, altura: 800, profundidade: 700 } }) } }] } }] }]);
            if (k === 1) return sseResponse([{ choices: [{ delta: { content: 'v1' } }] }, { usage: { cost: 0.01 } }]);
            return new Promise<Response>((_res, rej) => {
              init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
            });
          },
          resolverDns: async () => ['93.184.216.34'],
          conferirVisualmente: false,
          executeTool: async (name, args, contexto) => {
            const { executeChatTool } = await import('../../packages/action-api/src/chatCore/tools.ts');
            return executeChatTool(name, args, {
              query: async () => undefined,
              listActions: () => hostLocal.transport.listActions(),
              describeAction: (id) => hostLocal.transport.describeAction(id),
              runAction: (id, p) => hostLocal.transport.runAction('ses_1', id, p),
              apply: (id, cmds, o) => hostLocal.transport.apply('ses_1', id, cmds, o),
              capture: (r) => hostLocal.transport.capture(r),
              undo: () => hostLocal.transport.undo('ses_1'),
              ...(contexto ? { contexto } : {}),
            });
          },
          capturar: (r) => hostLocal.transport.capture(r),
          executarAcaoLeitura: async (id, p) => (await hostLocal.transport.runAction('ses_1', id, p)).result,
          reverterFamilia: async (snapshot, group) => {
            await hostLocal.transport.apply('ses_1', 'criador.reverter', [{ type: 'upsertFamily', family: snapshot }], { group });
          },
        }),
      });
      const sLocal = createChatStore({ transport: createChatTransport(criarAgenteBridge(bLocal)) });
      await sLocal.getState().load(`proj_b_${acao}`);
      sLocal.getState().definirConfirmar(false);
      sLocal.getState().definirMovelPrefs({ separateReviewEnabled: false, maxRounds: 3, maxCostUsd: 1.0 });
      await sLocal.getState().send('Crie uma poltrona', undefined);
      for (let i = 0; i < 80 && sLocal.getState().rodadasRefino.length < 1; i++) {
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(sLocal.getState().rodadasRefino).toHaveLength(1);
      await sLocal.getState().decidirRefino(acao);
      await esperarFim(sLocal);
      expect(sLocal.getState().rodadasRefino[0]?.motivoParada).toBe(esperado);
      await bLocal.dispose();
    }

    await bridge.dispose();
  });

  it('defeitos medidos chegam à IA no transporte MCP e notas 9 com contorno errado não aprovam', async () => {
    limparReferencias();
    definirCodecs(
      async () => ({ largura: 600, altura: 500, rgb: new Uint8ClampedArray(600 * 500 * 3).fill(245) }),
      async (r) => ({ imagemBase64: PNG_1X1_B64, width: r.largura, height: r.altura }),
    );
    const { transport, projeto } = criarHostCriador();
    const marcas = [{ px: [50, 450], mm: [0, 0, 0] }, { px: [450, 450], mm: [800, 0, 0] }];
    let idx = 0;
    const corposStream: string[] = [];

    const bridge = new McpBridge(transport, {}, {
      chat: new ChatService({
        env: { HESTIA_CHAT_API_KEY: 'simulada', HESTIA_CHAT_MODEL: 'openai/gpt-4o-mini', HESTIA_CHAT_BASE_URL: 'https://openrouter.ai/api/v1' },
        fetch: async (_inp, init) => {
          const raw = String(init?.body ?? '{}');
          const body = JSON.parse(raw) as Record<string, unknown>;
          if (body.stream === false) {
            return new Response(JSON.stringify({
              choices: [{
                message: {
                  content: JSON.stringify({
                    notas: { silhueta: 9, vaosApoios: 9, volumes: 9, pecas: 9, materiais: 9 },
                    defeitos: [],
                    resumo: 'Nota 9 subjetiva',
                  }),
                },
              }],
              usage: { cost: 0.01 },
            }), { status: 200, headers: { 'content-type': 'application/json' } });
          }
          corposStream.push(raw);
          const n = idx++;
          if (n === 0) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'm1', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.referencia', apply: false, params: { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } } }) } }] } }] }]);
          if (n === 1) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'm2', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.tracar', apply: false, params: { refId: 'frente', linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }] } }) } }] } }] }]);
          if (n === 2) return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'm3', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Poltrona MCP', largura: 800, altura: 600, profundidade: 400 } }) } }] } }] }]);
          if (n === 3) {
            const fid = Object.keys(projeto().componentFamilies ?? {})[0]!;
            return sseResponse([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'm4', function: { name: 'hestia_action', arguments: JSON.stringify({ id: 'criador.corpo', apply: true, params: { familiaId: fid, id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 300] }, posicao: [0, 0, 0] } }) } }] } }] }]);
          }
          return sseResponse([{ choices: [{ delta: { content: 'concluído' } }] }, { usage: { cost: 0.01 } }]);
        },
        resolverDns: async () => ['93.184.216.34'],
        visaoDoModelo: () => true,
        conferirVisualmente: false,
        executeTool: async (name, args, contexto) => {
          const { executeChatTool } = await import('../../packages/action-api/src/chatCore/tools.ts');
          return executeChatTool(name, args, {
            query: async () => undefined,
            listActions: () => transport.listActions(),
            describeAction: (id) => transport.describeAction(id),
            runAction: (id, p) => transport.runAction('ses_1', id, p),
            apply: (id, cmds, o) => transport.apply('ses_1', id, cmds, o),
            capture: (r) => transport.capture(r),
            undo: () => transport.undo('ses_1'),
            ...(contexto ? { contexto } : {}),
          });
        },
        capturar: (r) => transport.capture(r),
        executarAcaoLeitura: async (id, p) => (await transport.runAction('ses_1', id, p)).result,
        reverterFamilia: async (snapshot, group) => {
          await transport.apply('ses_1', 'criador.reverter', [{ type: 'upsertFamily', family: snapshot }], { group });
        },
      }),
    });

    const store = createChatStore({ transport: createChatTransport(criarAgenteBridge(bridge)) });
    await store.getState().load('proj_forma_mcp');
    store.getState().definirConfirmar(false);
    store.getState().definirMovelPrefs({ maxRounds: 2, separateReviewEnabled: true });

    await store.getState().send('Modele a poltrona pela foto', undefined);
    await esperarFim(store);

    const rodadas = store.getState().rodadasRefino;
    expect(rodadas.length).toBeGreaterThanOrEqual(1);
    expect(rodadas[0]?.aprovado).toBe(false);
    expect(rodadas[0]?.formaMedida?.status).toBe('reprovada');
    expect(rodadas[0]?.formaMedida?.defeitosMedidos.length).toBeGreaterThan(0);

    const msgRefino = corposStream[corposStream.length - 1] ?? '';
    expect(msgRefino).toContain('Defeitos medidos (mais graves primeiro)');
    expect(msgRefino).toContain('Peça:');
    expect(msgRefino).toContain('Lugar:');
    expect(msgRefino).toContain('Erro:');
    expect(msgRefino).toContain('Sugestão:');
    await bridge.dispose();
  });
});
