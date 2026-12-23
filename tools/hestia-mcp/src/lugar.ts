/** Onde e o quê um pedido de escrita mexe, para o cartão dizer "tomada na parede sul da Sala". */

import type { ChatPedidoDetalhe, ChatTipoPedido } from '../../../packages/action-api/src/chat.ts';
import { detalharComandos } from '../../../packages/action-api/src/chatCore/pedido.ts';
import type { JsonValue } from '../../../packages/action-api/src/types.ts';
import type { HostConnection } from './host.ts';
import { isRecord } from './support.ts';

/** Ações que criam uma coisa conhecida usando peças genéricas do catálogo. */
const PECA_DA_ACAO: Readonly<Record<string, ChatTipoPedido>> = {
  'ponto.criar': 'peca', 'aparelho.criar': 'aparelho', 'caixa.criar': 'caixa', 'tubo.criar': 'tubo',
  'eletroduto.criar': 'eletroduto', 'duto.criar': 'duto', 'eletrocalha.criar': 'eletrocalha',
};

interface Elemento {
  readonly id: string;
  readonly kind: string;
  readonly levelId?: string;
  readonly label?: string;
  readonly x: number;
  readonly y: number;
}

export type Face = 'norte' | 'sul' | 'leste' | 'oeste';

/** Lado do ambiente mais próximo em que a parede fica, pelo centro dos dois. */
export function faceDaParede(parede: { x: number; y: number }, ambiente: { x: number; y: number }): Face {
  const dx = parede.x - ambiente.x;
  const dy = parede.y - ambiente.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'leste' : 'oeste';
  return dy > 0 ? 'norte' : 'sul';
}

async function paredeEAmbiente(conn: HostConnection, paredeId: string): Promise<ChatPedidoDetalhe['lugar']> {
  const transport = conn.transport;
  const bruto = transport.query
    ? await transport.query('elementos.listar', { limit: 500 })
    : (await transport.runAction(conn.sessionId, 'elementos.listar', { limit: 500 })).result;
  const itens = isRecord(bruto) && Array.isArray(bruto.items) ? (bruto.items as unknown as Elemento[]) : [];
  const parede = itens.find((e) => e.id === paredeId);
  if (!parede) return undefined;
  const distancia = (e: Elemento): number => Math.hypot(e.x - parede.x, e.y - parede.y);
  const ambiente = itens
    .filter((e) => e.kind === 'room' && e.levelId === parede.levelId && distancia(e) < 15)
    .sort((a, b) => distancia(a) - distancia(b))[0];
  if (!ambiente?.label) return undefined;
  return { ambiente: ambiente.label, parede: faceDaParede(parede, ambiente) };
}

export async function detalharPedido(
  conn: HostConnection,
  acao: string,
  params: Readonly<Record<string, JsonValue>>,
  commands: readonly unknown[],
): Promise<ChatPedidoDetalhe> {
  let detalhe = detalharComandos(commands);
  const conhecida = PECA_DA_ACAO[acao];
  if (conhecida) {
    const ponto = params.tipo === 'tomada' || params.tipo === 'interruptor' || params.tipo === 'luz' ? params.tipo : null;
    const tipo = acao === 'ponto.criar' && ponto ? ponto : conhecida;
    detalhe = { ...detalhe, itens: detalhe.itens.map((i) => (i.op === 'criar' && i.tipo === 'peca' ? { ...i, tipo } : i)) };
  }
  // Onde fica é um complemento: se não der para descobrir, o cartão sai sem ele.
  try {
    const onde = typeof params.paredeId === 'string' ? await paredeEAmbiente(conn, params.paredeId) : undefined;
    let pavimento: string | undefined;
    if (typeof params.levelId === 'string') {
      pavimento = (await conn.transport.info(conn.sessionId)).levels.find((l) => l.id === params.levelId)?.name;
    }
    const lugar = { ...onde, ...(pavimento ? { pavimento } : {}) };
    return Object.keys(lugar).length > 0 ? { ...detalhe, lugar } : detalhe;
  } catch {
    return detalhe;
  }
}
