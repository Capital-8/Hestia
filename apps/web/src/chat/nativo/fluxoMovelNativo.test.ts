import { describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, type Project } from '@hestia/model';
import {
  ActionError,
  type ChatEvent,
  type ChatToolPorts,
  type JsonValue,
} from '@hestia/action-api';
import { criarActions } from '../../actions/criador/acoesCriar.ts';
import { corpoActions } from '../../actions/criador/acoesCorpo.ts';
import { conferirActions } from '../../actions/criador/acoesConferir.ts';
import { compararActions } from '../../actions/criador/acoesComparar.ts';
import { conferenciaActions } from '../../actions/criador/forma/conferencia/acao.ts';
import { referenciaActions } from '../../actions/criador/forma/acoesReferencia.ts';
import { definirCodecs, limparReferencias } from '../../actions/criador/forma/sessao.ts';
import { createChatStore } from '../store.ts';
import type { ChatInfo } from '../types.ts';
import type { EventoStreamTauri, PortaTauriIa } from './portaTauri.ts';
import { criarTransporteNativo } from './transporteNativo.ts';

const PNG_1X1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const ACOES_CRIADOR = [...criarActions, ...corpoActions, ...conferirActions, ...compararActions, ...referenciaActions, ...conferenciaActions];

function criarProjetoComUndo() {
  let projeto: Project = createEmptyProject('movel_e2e');
  let rev = 1;
  let seq = 0;
  let ultimoGrupo: string | undefined;
  let snapAntesGrupo: Project | null = null;

  const portas: Omit<ChatToolPorts, 'contexto'> = {
    query: async () => undefined,
    listActions: async () => ACOES_CRIADOR.map((a) => ({ id: a.id, group: a.group, permission: a.mutates ? 'write' : 'read', title: a.title, description: a.description, params: a.params, mutates: a.mutates })),
    describeAction: async (id) => {
      const a = ACOES_CRIADOR.find((x) => x.id === id);
      return a ? { id: a.id, group: a.group, permission: a.mutates ? 'write' : 'read', title: a.title, description: a.description, params: a.params, mutates: a.mutates } : undefined;
    },
    runAction: async (id, params) => {
      const a = ACOES_CRIADOR.find((x) => x.id === id);
      if (!a) throw new ActionError('not_found', `ação inexistente: ${id}`);
      const res = await a.run(
        { sessionId: 's', pluginId: null, rev, read: () => projeto as unknown as Parameters<typeof a.run>[0]['read'] extends () => infer R ? R : never, newId: (p) => `${p}_${++seq}` },
        params,
      );
      return { rev, commands: res.commands ?? [], ...(res.result !== undefined ? { result: res.result } : {}) };
    },
    apply: async (_id, commands, opts) => {
      if (opts.dryRun) {
        return { ok: true, applied: commands.length, rev, rehearsal: { created: 0, changed: commands.length, deleted: 0, errors: [] } };
      }
      if (opts.group !== ultimoGrupo) {
        ultimoGrupo = opts.group;
        snapAntesGrupo = structuredClone(projeto);
      }
      for (const c of commands) applyCommand(projeto, c as Parameters<typeof applyCommand>[1]);
      rev += 1;
      return { ok: true, applied: commands.length, rev, rehearsal: { created: 0, changed: commands.length, deleted: 0, errors: [] } };
    },
    capture: async (req) => ({
      kind: req.kind,
      mime: 'image/png',
      base64: PNG_1X1_B64,
      width: 160,
      height: 120,
    }),
    undo: async () => {
      if (!snapAntesGrupo) return { ok: false, code: 'empty', message: 'vazio' };
      projeto = snapAntesGrupo;
      snapAntesGrupo = null;
      ultimoGrupo = undefined;
      rev += 1;
      return { ok: true, rev };
    },
  };

  return { portas, projeto: () => projeto };
}

function criarPortaSimulada(opts: {
  streams: (idx: number, body: Record<string, unknown>, streamId: string, emit: (e: EventoStreamTauri) => void) => void | Promise<void>;
  chamarJson?: (body: Record<string, unknown>) => Promise<unknown>;
  buscarImagem?: (url: string) => Promise<{ ok: true; mime: 'image/png'; base64: string; urlFinal: string } | { ok: false; motivo: string }>;
}) {
  let listener: ((ev: EventoStreamTauri) => void) | null = null;
  let idx = 0;
  const corposStream: Record<string, unknown>[] = [];
  const corposJson: Record<string, unknown>[] = [];
  const imagensBaixadas: string[] = [];
  const info: ChatInfo = {
    configured: true,
    model: 'openai/gpt-4o-mini',
    baseUrl: 'https://openrouter.ai/api/v1',
    host: 'openrouter.ai',
    provider: 'OpenRouter',
    keyOnBridge: true,
    vision: true,
  };
  const emit = (ev: EventoStreamTauri) => listener?.(ev);
  const porta: PortaTauriIa = {
    info: async () => info,
    listarModelos: async () => ({ models: [{ id: info.model }], baseUrl: info.baseUrl, provider: info.provider }),
    salvarConfig: async () => info,
    esquecerChave: async () => info,
    chamarJson: async (body) => {
      corposJson.push(body);
      if (opts.chamarJson) return opts.chamarJson(body);
      return {};
    },
    buscarImagemSegura: async (url) => {
      imagensBaixadas.push(url);
      if (opts.buscarImagem) return opts.buscarImagem(url);
      return { ok: true, mime: 'image/png', base64: PNG_1X1_B64, urlFinal: url };
    },
    iniciarStream: async (streamId, body) => {
      const reg = body as Record<string, unknown>;
      corposStream.push(reg);
      const n = idx++;
      queueMicrotask(() => {
        void opts.streams(n, reg, streamId, emit);
      });
    },
    cancelarStream: async () => undefined,
    ouvirStream: async (cb) => {
      listener = cb;
      return () => { listener = null; };
    },
  };
  return { porta, corposStream, corposJson, imagensBaixadas };
}

const sseTool = (sid: string, callId: string, name: string, args: unknown, emit: (e: EventoStreamTauri) => void) => {
  emit({ kind: 'line', streamId: sid, line: `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: callId, function: { name, arguments: JSON.stringify(args) } }] } }] })}` });
  emit({ kind: 'line', streamId: sid, line: `data: ${JSON.stringify({ usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.01 } })}` });
  emit({ kind: 'line', streamId: sid, line: 'data: [DONE]' });
  emit({ kind: 'done', streamId: sid });
};

const sseTexto = (sid: string, text: string, emit: (e: EventoStreamTauri) => void, cost?: number) => {
  emit({ kind: 'line', streamId: sid, line: `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}` });
  emit({ kind: 'line', streamId: sid, line: `data: ${JSON.stringify({ usage: cost !== undefined ? { cost } : { prompt_tokens: 50, completion_tokens: 10 } })}` });
  emit({ kind: 'line', streamId: sid, line: 'data: [DONE]' });
  emit({ kind: 'done', streamId: sid });
};

async function esperarFim(store: ReturnType<typeof createChatStore>): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (!store.getState().streaming) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('timeout esperando fim do turno');
}

describe('E2E transporte nativo — ciclo real de moveis e referencias', () => {
  it('fluxo completo: foto anexada, busca com foto, etapa com imagem, 2 rodadas com rollback real em 1 undo e revisao separada', async () => {
    const { portas, projeto } = criarProjetoComUndo();
    let revCall = 0;
    const sim = criarPortaSimulada({
      chamarJson: async (body) => {
        if (Array.isArray(body.tools)) {
          return {
            choices: [{
              message: {
                content: 'Encontrei ficha e foto',
                annotations: [{
                  type: 'url_citation',
                  url_citation: {
                    url: 'https://fabricantealfa.example/poltrona',
                    title: 'Ficha Poltrona Alfa',
                    image_url: 'https://fabricantealfa.example/poltrona.png',
                  },
                }],
              },
            }],
          };
        }
        revCall += 1;
        // Revisão 1: boa (sem grave, nota 7.5); Revisão 2: PIORA (grave + nota 4) -> rollback para v1!
        const resp =
          revCall === 1
            ? { notas: { silhueta: 7.5, vaosApoios: 8, volumes: 8, pecas: 7.5, materiais: 8 }, defeitos: [{ gravidade: 'importante', grupo: 'pecas', descricao: 'ajuste fino no encosto' }], resumo: 'Boa base' }
            : { notas: { silhueta: 4, vaosApoios: 4, volumes: 5, pecas: 3, materiais: 7 }, defeitos: [{ gravidade: 'grave', grupo: 'pecas', descricao: 'encosto solto' }], resumo: 'Piorou' };
        return { choices: [{ message: { content: JSON.stringify(resp) } }], usage: { cost: 0.02 } };
      },
      streams: (idx, _body, sid, emit) => {
        if (idx === 0) return sseTool(sid, 'c1', 'hestia_busca_referencia', { fabricante: 'Fabricante Alfa', modelo: 'Poltrona', tipoPeca: 'poltrona' }, emit);
        if (idx === 1) return sseTool(sid, 'c2', 'hestia_action', { id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Poltrona V1', largura: 800, altura: 900, profundidade: 750 } }, emit);
        if (idx === 2) {
          const fid = Object.keys(projeto().componentFamilies ?? {})[0]!;
          return sseTool(sid, 'c3', 'hestia_action', { id: 'criador.corpo', apply: true, params: { familiaId: fid, id: 'assento', forma: { tipo: 'caixa', tamanho: [800, 750, 420] }, material: 'comp_carvalho', posicao: [0, 0, 0] } }, emit);
        }
        if (idx === 3) return sseTool(sid, 'c4', 'hestia_etapa_movel', { stage: 'volume', title: 'Volume inicial' }, emit);
        if (idx === 4) return sseTexto(sid, 'Primeira versão pronta.', emit, 0.01);
        if (idx === 5) {
          const fid = Object.keys(projeto().componentFamilies ?? {})[0]!;
          return sseTool(sid, 'c5', 'hestia_action', { id: 'criador.corpo', apply: true, params: { familiaId: fid, id: 'bloco_ruim', forma: { tipo: 'caixa', tamanho: [300, 300, 600] }, material: 'comp_branco', posicao: [100, 100, 420] } }, emit);
        }
        return sseTexto(sid, 'Segunda versão pronta.', emit, 0.01);
      },
    });

    const transporte = criarTransporteNativo({ porta: sim.porta, portasLocais: portas, conferirVisualmente: false });
    const eventos: ChatEvent[] = [];
    transporte.onEvent((ev) => eventos.push(ev));

    const store = createChatStore({ transport: transporte });
    await store.getState().load('proj_e2e');
    // Liga consentimento prévio de busca e aplicação automática (sem pausa por proposta individual), mantendo pausas de etapa desligadas (padrão)
    store.getState().definirConfirmar(false);
    store.getState().definirMovelPrefs({ webSearchConsentAccepted: true, maxRounds: 3, maxCostUsd: 1.0, separateReviewEnabled: true });
    expect(store.getState().movelPrefs.confirmStages).toBe(false);

    await store.getState().send('Modele a Poltrona Alfa 2024', [{ mime: 'image/png', base64: PNG_1X1_B64, caption: 'Foto usuário' }]);
    await esperarFim(store);

    // 1) Foto do usuário foi enviada ao provedor na primeira chamada
    expect(JSON.stringify(sim.corposStream[0])).toContain(PNG_1X1_B64);
    // 2) Busca baixou a imagem e atualizou o cartão de referências
    expect(sim.imagensBaixadas).toEqual(['https://fabricantealfa.example/poltrona.png']);
    expect(store.getState().referencias?.itens[0]?.thumbnail?.base64).toBe(PNG_1X1_B64);
    expect(store.getState().referencias?.itens[0]?.semImagem).toBe(false);
    // 3) Etapa (b) recebeu imagem real do modelo
    const evEtapa = eventos.find((e) => e.type === 'stage' && e.stage === 'volume');
    expect(evEtapa && evEtapa.type === 'stage' && Boolean(evEtapa.image?.base64)).toBe(true);
    // 4) Ciclo de refino emitiu 2 rodadas, reverteu à rodada 1 e removeu `bloco_ruim` do projeto!
    expect(store.getState().rodadasRefino).toHaveLength(2);
    expect(store.getState().rodadasRefino[0]?.custoEstimado).toBe(false);
    expect(store.getState().rodadasRefino[1]?.revertidoPara).toBe(1);
    const famFinal = Object.values(projeto().componentFamilies ?? {})[0]!;
    expect(famFinal.corpos?.some((c) => c.id === 'bloco_ruim')).toBe(false);
    // 5) Undo único desfaz o turno inteiro
    const u = await transporte.undo();
    expect(u.ok).toBe(true);
    expect(Object.keys(projeto().componentFamilies ?? {})).toHaveLength(0);

    // 6) Remover referência exclui item e medidas do próximo envio
    store.getState().adicionarReferencia({ id: 'u1', title: 'Medida removível', selo: 'estimado', medidasMm: { altura: 999 }, origem: 'usuario' });
    expect(store.getState().referencias?.medidasUsadas.altura).toBe(999);
    store.getState().removerReferencia('u1');
    expect(store.getState().referencias?.medidasUsadas.altura).toBeUndefined();
    await store.getState().send('Ajuste final', undefined);
    await esperarFim(store);
    expect(JSON.stringify(sim.corposStream[sim.corposStream.length - 1])).not.toContain('Medida removível');
  });

  it('opcoes mudam o comportamento: sem revisao separada, limite de custo, maxRounds, confirmStages e refinoDecide aceitar/parar', async () => {
    const { portas, projeto } = criarProjetoComUndo();
    const sim = criarPortaSimulada({
      streams: (idx, _body, sid, emit) => {
        if (idx === 0) return sseTool(sid, 'a1', 'hestia_action', { id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Sofa Custo', largura: 1800, altura: 800, profundidade: 900 } }, emit);
        if (idx === 1) return sseTexto(sid, 'ok', emit); // sem `cost` -> estimado!
        return sseTexto(sid, 'mais', emit);
      },
    });
    const transporte = criarTransporteNativo({ porta: sim.porta, portasLocais: portas, conferirVisualmente: false });
    const store = createChatStore({ transport: transporte });
    await store.getState().load('proj_opt');
    store.getState().definirConfirmar(false);
    store.getState().definirMovelPrefs({ separateReviewEnabled: false, maxRounds: 1, maxCostUsd: 0.05 });

    await store.getState().send('Crie um sofá estofado curvo', undefined);
    await esperarFim(store);

    expect(sim.corposJson).toHaveLength(0); // revisão separada desligada!
    expect(store.getState().rodadasRefino).toHaveLength(1);
    expect(store.getState().rodadasRefino[0]?.custoEstimado).toBe(true);
    expect(store.getState().rodadasRefino[0]?.maxRodadas).toBe(1);
    expect(Object.keys(projeto().componentFamilies ?? {})).toHaveLength(1);

    // `maxCostUsd` encerra imediatamente na rodada 1 quando o custo atinge o limite
    const projCusto = criarProjetoComUndo();
    const simCusto = criarPortaSimulada({
      streams: (idx, _body, sid, emit) => {
        if (idx === 0) return sseTool(sid, 'k1', 'hestia_action', { id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Mesa Custo', largura: 1200, altura: 750, profundidade: 800 } }, emit);
        return sseTexto(sid, 'ok', emit, 0.25);
      },
    });
    const tCusto = criarTransporteNativo({ porta: simCusto.porta, portasLocais: projCusto.portas, conferirVisualmente: false });
    const sCusto = createChatStore({ transport: tCusto });
    await sCusto.getState().load('proj_custo');
    sCusto.getState().definirConfirmar(false);
    sCusto.getState().definirMovelPrefs({ separateReviewEnabled: false, maxRounds: 3, maxCostUsd: 0.05 });
    await sCusto.getState().send('Crie uma mesa curva', undefined);
    await esperarFim(sCusto);
    expect(sCusto.getState().rodadasRefino).toHaveLength(1);
    expect(sCusto.getState().rodadasRefino[0]?.motivoParada).toContain('limite de custo');

    // `confirmStages: true` pausa a etapa e aguarda decisão
    const projEtapa = criarProjetoComUndo();
    const simEtapa = criarPortaSimulada({
      streams: (idx, _body, sid, emit) => {
        if (idx === 0) return sseTool(sid, 'e1', 'hestia_etapa_movel', { stage: 'volume', title: 'Pausa teste' }, emit);
        return sseTexto(sid, 'fim', emit);
      },
    });
    const tEtapa = criarTransporteNativo({ porta: simEtapa.porta, portasLocais: projEtapa.portas, conferirVisualmente: false });
    const evsEtapa: ChatEvent[] = [];
    tEtapa.onEvent((e) => evsEtapa.push(e));
    const sEtapa = createChatStore({ transport: tEtapa });
    await sEtapa.getState().load('proj_pausa');
    sEtapa.getState().definirConfirmar(false);
    sEtapa.getState().definirMovelPrefs({ confirmStages: true, separateReviewEnabled: false });
    await sEtapa.getState().send('Crie uma poltrona', undefined);
    for (let i = 0; i < 60 && !sEtapa.getState().etapaAtual?.stageId; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(sEtapa.getState().etapaAtual?.awaitingConfirm).toBe(true);
    await sEtapa.getState().decidirEtapa(sEtapa.getState().etapaAtual!.stageId, { confirmado: true });
    await esperarFim(sEtapa);

    // `webSearchEnabled: false` impede busca mesmo com consentimento aceito
    const projSemBusca = criarProjetoComUndo();
    const simSemBusca = criarPortaSimulada({
      streams: (idx, _body, sid, emit) => {
        if (idx === 0) return sseTool(sid, 'w1', 'hestia_busca_referencia', { fabricante: 'Alfa', modelo: 'M1', tipoPeca: 'sofa' }, emit);
        return sseTexto(sid, 'Sem busca', emit);
      },
    });
    const tSemBusca = criarTransporteNativo({ porta: simSemBusca.porta, portasLocais: projSemBusca.portas, conferirVisualmente: false });
    const sSemBusca = createChatStore({ transport: tSemBusca });
    await sSemBusca.getState().load('proj_sem_busca');
    sSemBusca.getState().definirConfirmar(false);
    sSemBusca.getState().definirMovelPrefs({ webSearchEnabled: false, webSearchConsentAccepted: true, separateReviewEnabled: false });
    await sSemBusca.getState().send('Sofá Alfa M1', undefined);
    await esperarFim(sSemBusca);
    expect(simSemBusca.corposJson).toHaveLength(0);

    // `refinoDecide('aceitar')` e `refinoDecide('parar')` atualizam `motivoParada` e abortam rodada em andamento
    for (const [acao, esperado] of [['aceitar', 'aceito pela pessoa'], ['parar', 'parado pela pessoa']] as const) {
      const projDec = criarProjetoComUndo();
      const simDec = criarPortaSimulada({
        streams: (idx, _body, sid, emit) => {
          if (idx === 0) return sseTool(sid, 'd1', 'hestia_action', { id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Poltrona Dec', largura: 700, altura: 800, profundidade: 700 } }, emit);
          if (idx === 1) return sseTexto(sid, 'v1', emit, 0.01);
          // Fica aberta aguardando decisão da pessoa na rodada 2
        },
      });
      const tDec = criarTransporteNativo({ porta: simDec.porta, portasLocais: projDec.portas, conferirVisualmente: false });
      const sDec = createChatStore({ transport: tDec });
      await sDec.getState().load(`proj_${acao}`);
      sDec.getState().definirConfirmar(false);
      sDec.getState().definirMovelPrefs({ separateReviewEnabled: false, maxRounds: 3, maxCostUsd: 1.0 });
      await sDec.getState().send('Crie uma poltrona', undefined);
      for (let i = 0; i < 80 && sDec.getState().rodadasRefino.length < 1; i++) {
        await new Promise((r) => setTimeout(r, 15));
      }
      expect(sDec.getState().rodadasRefino).toHaveLength(1);
      await sDec.getState().decidirRefino(acao);
      await esperarFim(sDec);
      expect(sDec.getState().rodadasRefino[0]?.motivoParada).toBe(esperado);
    }
  });

  it('nao pede consentimento de busca quando chamarJson nao existe no transporte nativo', async () => {
    const { portas } = criarProjetoComUndo();
    const sim = criarPortaSimulada({
      streams: (idx, _body, sid, emit) => {
        if (idx === 0) return sseTool(sid, 'b1', 'hestia_busca_referencia', { fabricante: 'Alfa', modelo: 'M1', tipoPeca: 'sofa' }, emit);
        return sseTexto(sid, 'Sem busca disponível.', emit);
      },
    });
    const portaSemJson: PortaTauriIa = { ...sim.porta, chamarJson: undefined };
    const transporte = criarTransporteNativo({ porta: portaSemJson, portasLocais: portas, conferirVisualmente: false });
    const evs: ChatEvent[] = [];
    transporte.onEvent((e) => evs.push(e));
    const store = createChatStore({ transport: transporte });
    await store.getState().load('proj_sem_json');
    await store.getState().send('Sofá Alfa M1', undefined);
    await esperarFim(store);
    expect(evs.some((e) => e.type === 'searchConsent')).toBe(false);
    expect(store.getState().referencias?.semBusca).toBe(true);
  });

  it('defeitos medidos chegam à IA no transporte nativo e notas 9 com contorno errado não aprovam', async () => {
    limparReferencias();
    definirCodecs(
      async () => ({ largura: 600, altura: 500, rgb: new Uint8ClampedArray(600 * 500 * 3).fill(245) }),
      async (r) => ({ imagemBase64: PNG_1X1_B64, width: r.largura, height: r.altura }),
    );
    const { portas, projeto } = criarProjetoComUndo();
    const marcas = [{ px: [50, 450], mm: [0, 0, 0] }, { px: [450, 450], mm: [800, 0, 0] }];
    const sim = criarPortaSimulada({
      chamarJson: async () => ({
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
      }),
      streams: (idx, _body, sid, emit) => {
        if (idx === 0) return sseTool(sid, 'r1', 'hestia_action', { id: 'criador.referencia', apply: false, params: { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } } }, emit);
        if (idx === 1) return sseTool(sid, 'r2', 'hestia_action', { id: 'criador.tracar', apply: false, params: { refId: 'frente', linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }] } }, emit);
        if (idx === 2) return sseTool(sid, 'r3', 'hestia_action', { id: 'criador.criar', apply: true, params: { tipo: 'livre', nome: 'Poltrona Forma', largura: 800, altura: 600, profundidade: 400 } }, emit);
        if (idx === 3) {
          const fid = Object.keys(projeto().componentFamilies ?? {})[0]!;
          return sseTool(sid, 'r4', 'hestia_action', { id: 'criador.corpo', apply: true, params: { familiaId: fid, id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 300] }, posicao: [0, 0, 0] } }, emit);
        }
        return sseTexto(sid, 'concluído', emit, 0.01);
      },
    });
    const transporte = criarTransporteNativo({ porta: sim.porta, portasLocais: portas, conferirVisualmente: false });
    const store = createChatStore({ transport: transporte });
    await store.getState().load('proj_forma_nativo');
    store.getState().definirConfirmar(false);
    store.getState().definirMovelPrefs({ maxRounds: 2, separateReviewEnabled: true });

    await store.getState().send('Modele a poltrona pela foto', undefined);
    await esperarFim(store);

    const rodadas = store.getState().rodadasRefino;
    expect(rodadas.length).toBeGreaterThanOrEqual(1);
    expect(rodadas[0]?.aprovado).toBe(false);
    expect(rodadas[0]?.formaMedida?.status).toBe('reprovada');
    expect(rodadas[0]?.formaMedida?.defeitosMedidos.length).toBeGreaterThan(0);

    // O prompt da rodada seguinte enviada à IA contém o defeito medido (peça, lugar, erro e sugestão)
    const msgRefino = JSON.stringify(sim.corposStream[sim.corposStream.length - 1] ?? {});
    expect(msgRefino).toContain('Defeitos medidos (mais graves primeiro)');
    expect(msgRefino).toContain('Peça:');
    expect(msgRefino).toContain('Lugar:');
    expect(msgRefino).toContain('Erro:');
    expect(msgRefino).toContain('Sugestão:');
  });
});

// Evita aviso de variável não usada em import de tipo
export type _CheckJson = JsonValue;
