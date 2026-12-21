import { describe, expect, it } from 'vitest';
import type { CaptureRequest, ChatToolPorts } from '@hestia/action-api';
import type { ChatEvent, ChatInfo } from '../types.ts';
import type { EventoStreamTauri, PortaTauriIa } from './portaTauri.ts';
import { criarTransporteNativo } from './transporteNativo.ts';

function portaFake(info: ChatInfo): {
  porta: PortaTauriIa;
  emitir: (ev: EventoStreamTauri) => void;
  aoIniciar: (cb: (streamId: string, body: Record<string, unknown>) => void) => void;
  corpos: Array<Record<string, unknown>>;
} {
  let listener: ((ev: EventoStreamTauri) => void) | null = null;
  const corpos: Array<Record<string, unknown>> = [];
  let aoIniciar: ((streamId: string, body: Record<string, unknown>) => void) | null = null;
  const porta: PortaTauriIa = {
    async info() {
      return info;
    },
    async listarModelos() {
      return { models: [] };
    },
    async salvarConfig(req) {
      return { ...info, model: req.model };
    },
    async esquecerChave() {
      return { ...info, keyOnBridge: false };
    },
    async iniciarStream(streamId, body) {
      corpos.push(body as Record<string, unknown>);
      aoIniciar?.(streamId, body as Record<string, unknown>);
    },
    async cancelarStream() {},
    async ouvirStream(cb) {
      listener = cb;
      return () => {
        if (listener === cb) listener = null;
      };
    },
  };
  return {
    porta,
    emitir: (ev) => listener?.(ev),
    aoIniciar: (cb) => {
      aoIniciar = cb;
    },
    corpos,
  };
}

async function esperar(condicao: () => boolean, limiteMs = 1500): Promise<void> {
  const inicio = Date.now();
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs) throw new Error('timeout esperando condição');
    await new Promise((r) => setTimeout(r, 5));
  }
}

async function cenario(info: ChatInfo, opcoes: { desligarVisual?: boolean } = {}) {
  const fake = portaFake(info);
  const capturas: CaptureRequest[] = [];
  const locais: Omit<ChatToolPorts, 'contexto'> = {
    async query(kind: string) {
      if (kind === 'projeto.resumo') {
        return {
          levels: [
            { id: 'lv_0', name: 'Térreo' },
            { id: 'lv_1', name: 'Superior' },
          ],
          views: [{ id: 'sv_corte', name: 'Corte A', kind: 'section' }],
          bounds: { minX: 0, minY: 0, maxX: 10, maxY: 8, minZ: 0, maxZ: 5 },
        };
      }
      return undefined;
    },
    async listActions() {
      return [];
    },
    async describeAction() {
      return undefined;
    },
    async runAction(id: string) {
      const propostaDeFluxo = { tipo: 'casa', grafo: { ambientes: [], ligacoes: [] } };
      const comandos: Array<{ type: string }> = id === 'fluxo.propor' ? [] : [{ type: 'x' }];
      return { rev: 1, commands: comandos, result: id === 'fluxo.propor' ? propostaDeFluxo : { id } };
    },
    async apply(_id: string, commands: readonly unknown[], options) {
      return {
        ok: true,
        applied: options.dryRun ? 0 : commands.length,
        rev: 2,
        rehearsal: { created: 1, changed: 0, deleted: 0, errors: [] },
      };
    },
    async capture(request: CaptureRequest) {
      capturas.push(request);
      return {
        kind: request.kind,
        mime: 'image/png',
        base64: 'AAAA',
        width: request.width ?? 640,
        height: request.height ?? 480,
      };
    },
  };
  const t = criarTransporteNativo({ porta: fake.porta, portasLocais: locais });
  await t.policy(false);
  if (opcoes.desligarVisual) await t.visual?.(false);
  const eventos: ChatEvent[] = [];
  t.onEvent((e) => eventos.push(e));

  let base = 0;
  let preludio = true;
  fake.aoIniciar((sid) => {
    const passo = fake.corpos.length - base;
    queueMicrotask(() => {
      if (preludio) {
        // Turno de preparação: o modelo propõe o fluxograma (a guarda só deixa construir no turno seguinte).
        if (passo === 1) {
          fake.emitir({
            kind: 'line',
            streamId: sid,
            line: `data: ${JSON.stringify({
              choices: [{ delta: { tool_calls: [{ index: 0, id: 'c0', function: { name: 'hestia_action', arguments: '{"id":"fluxo.propor","params":{}}' } }] } }],
            })}`,
          });
        } else {
          fake.emitir({ kind: 'line', streamId: sid, line: `data: ${JSON.stringify({ choices: [{ delta: { content: 'Fluxograma proposto.' } }] })}` });
        }
        fake.emitir({ kind: 'line', streamId: sid, line: 'data: [DONE]' });
        fake.emitir({ kind: 'done', streamId: sid });
        return;
      }
      if (passo === 1) {
        fake.emitir({
          kind: 'line',
          streamId: sid,
          line: `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'c1',
                      function: {
                        name: 'hestia_action',
                        arguments: '{"id":"casa.criar","params":{},"apply":true}',
                      },
                    },
                  ],
                },
              },
            ],
          })}`,
        });
      } else if (passo === 2) {
        fake.emitir({
          kind: 'line',
          streamId: sid,
          line: `data: ${JSON.stringify({ choices: [{ delta: { content: 'Casa criada.' } }] })}`,
        });
      } else {
        fake.emitir({
          kind: 'line',
          streamId: sid,
          line: `data: ${JSON.stringify({ choices: [{ delta: { content: 'Conferi as imagens.' } }] })}`,
        });
      }
      fake.emitir({ kind: 'line', streamId: sid, line: 'data: [DONE]' });
      fake.emitir({ kind: 'done', streamId: sid });
    });
  });
  await t.send({
    threadId: 'th_visual',
    projectId: 'p1',
    messages: [{ id: 'm0', role: 'user', text: 'quero uma casa', at: 0 }],
  });
  await esperar(() => eventos.some((e) => e.type === 'done'));
  eventos.length = 0;
  fake.corpos.length = 0;
  base = 0;
  preludio = false;
  await t.send({
    threadId: 'th_visual',
    projectId: 'p1',
    messages: [{ id: 'm1', role: 'user', text: 'aprovado, crie a casa', at: 1 }],
  });
  await esperar(() => eventos.some((e) => e.type === 'done'));
  return { capturas, eventos, fake };
}

describe('conferência visual no transporte nativo', () => {
  it('captura plantas, 3D externo e corte após casa.criar, devolve ao modelo e limita a 1 rodada', async () => {
    const { capturas, eventos, fake } = await cenario({
      configured: true,
      model: 'modelo-vision',
      provider: 'teste',
    });
    expect(capturas.map((c) => [c.kind, c.levelId ?? c.sectionId ?? null])).toEqual([
      ['plan', 'lv_0'],
      ['plan', 'lv_1'],
      ['3d', null],
      ['section', 'sv_corte'],
    ]);
    expect(capturas.every((c) => c.width === 640 && c.height === 480)).toBe(true);

    const visuais = eventos.filter((e): e is Extract<ChatEvent, { type: 'visual' }> => e.type === 'visual');
    expect(visuais).toHaveLength(1);
    expect(visuais[0]?.captures).toHaveLength(4);
    expect(fake.corpos).toHaveLength(3);
    const terceiro = fake.corpos[2]?.messages as Array<{ role: string; content?: unknown }>;
    const ultima = terceiro.at(-1);
    expect(ultima?.role).toBe('user');
    expect(Array.isArray(ultima?.content)).toBe(true);
    const partes = ultima?.content as Array<{ type: string; text?: string }>;
    expect(partes[0]?.text).toContain('Conferência visual automática');
    expect(partes.filter((p) => p.type === 'image_url')).toHaveLength(4);
  });

  it('respeita a opção desligada e pula em silêncio sem visão', async () => {
    const desligada = await cenario({ configured: true, model: 'modelo-vision' }, { desligarVisual: true });
    expect(desligada.capturas).toEqual([]);
    expect(desligada.eventos.filter((e) => e.type === 'visual')).toEqual([]);
    expect(desligada.fake.corpos).toHaveLength(2);

    const semVisao = await cenario({ configured: true, model: 'modelo-teste' });
    expect(semVisao.capturas).toEqual([]);
    expect(semVisao.eventos.filter((e) => e.type === 'visual')).toEqual([]);
    expect(semVisao.fake.corpos).toHaveLength(2);
  });
});
