// O que o app recebe quando o assistente externo pede para alterar: o que será feito e como terminou.
import { describe, expect, it } from 'vitest';
import { detalharComandos } from '../../packages/action-api/src/chatCore/pedido.ts';
import { parseChatEvent } from '../../apps/web/src/chat/client.ts';
import { McpBridge } from '../../tools/hestia-mcp/src/bridge.ts';
import type { HostConnection } from '../../tools/hestia-mcp/src/host.ts';
import { detalharPedido } from '../../tools/hestia-mcp/src/lugar.ts';
import { MockTransport } from '../../tools/hestia-mcp/src/host.ts';

interface Evento {
  readonly type: string;
  readonly proposalId?: string;
  readonly resultado?: string;
  readonly detalhe?: unknown;
}

async function preparar() {
  const bridge = new McpBridge(new MockTransport());
  const eventos: Evento[] = [];
  bridge.setEventSink((_nome, dado) => {
    eventos.push(dado as Evento);
  });
  await bridge.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  const pedir = () =>
    bridge.handle({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'action', arguments: { id: 'nivel.criar', params: { name: 'Sótão', elevation: 9 }, dryRun: false } },
    });
  const cartao = async (): Promise<Evento> => {
    for (let i = 0; i < 100; i++) {
      const achado = eventos.find((e) => e.type === 'proposal');
      if (achado) return achado;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error('sem cartão');
  };
  return { bridge, eventos, pedir, cartao };
}

describe('pedido do assistente externo', () => {
  it('resume os comandos por categoria e ignora tipos de catálogo', () => {
    expect(
      detalharComandos([
        { type: 'upsertWallType' },
        { type: 'addWall' },
        { type: 'addWall' },
        { type: 'addRoom', room: { name: 'Sala' } },
        { type: 'deleteElements', ids: ['a', 'b', 'c'] },
      ]),
    ).toEqual({
      nome: 'Sala',
      itens: [
        { op: 'criar', tipo: 'parede', n: 2 },
        { op: 'criar', tipo: 'ambiente', n: 1 },
        { op: 'excluir', tipo: 'outro', n: 3 },
      ],
    });
  });

  it.each([
    [true, 'aplicado'],
    [false, 'recusado'],
  ])('decisão %s termina como %s', async (apply, resultado) => {
    const { bridge, eventos, pedir, cartao } = await preparar();
    const resposta = pedir();
    const { proposalId } = await cartao();
    await bridge.handleRpc('chat.decide', { proposalId, apply });
    await resposta;
    expect(eventos.at(-1)).toMatchObject({ type: 'proposalEnd', proposalId, resultado });
    expect(parseChatEvent(eventos.at(-1))).toMatchObject({ resultado });
  });

  it('desistência do assistente fecha o cartão como vencido e diz isso ao assistente', async () => {
    const { bridge, eventos, pedir, cartao } = await preparar();
    const resposta = pedir();
    await cartao();
    bridge.cancelarConfirmacoes();
    expect(JSON.stringify(await resposta)).toContain('venceu ou foi cancelado');
    expect(eventos.at(-1)).toMatchObject({ type: 'proposalEnd', resultado: 'vencido' });
  });
});

describe('o que e onde, no cartão', () => {
  it('nomeia a peça pela ação e acha o lado da parede no ambiente', async () => {
    const conn = {
      sessionId: 's',
      transport: {
        query: async () => ({
          items: [
            { id: 'w1', kind: 'wall', levelId: 'lv_0', x: 2, y: 0 },
            { id: 'r1', kind: 'room', levelId: 'lv_0', label: 'Sala', x: 2, y: 1.5 },
          ],
        }),
        info: async () => ({ levels: [{ id: 'lv_0', name: 'Térreo', elevation: 0 }] }),
      },
    } as unknown as HostConnection;
    const params = { tipo: 'tomada', paredeId: 'w1', levelId: 'lv_0' };
    expect(await detalharPedido(conn, 'ponto.criar', params, [{ type: 'upsertFamily' }, { type: 'addComponent' }])).toEqual({
      itens: [{ op: 'criar', tipo: 'tomada', n: 1 }],
      lugar: { ambiente: 'Sala', parede: 'sul', pavimento: 'Térreo' },
    });
  });

  it('desfazer pelo assistente fica registrado com o pedido desfeito', async () => {
    const { bridge, eventos, pedir, cartao } = await preparar();
    const resposta = pedir();
    const { proposalId } = await cartao();
    await bridge.handleRpc('chat.decide', { proposalId, apply: true });
    await resposta;
    await bridge.handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'undo', arguments: {} } });
    expect(eventos.at(-1)).toMatchObject({ type: 'proposalEnd', resultado: 'desfeito' });
  });
});
