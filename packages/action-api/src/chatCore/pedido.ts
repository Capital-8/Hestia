/** O que um lote de comandos vai fazer, em categorias que a tela traduz para o cartão de confirmação. */

import type { ChatOpPedido, ChatPedidoDetalhe, ChatTipoPedido } from '../chat.ts';
import type { JsonValue } from '../types.ts';

const TIPOS: Readonly<Record<string, ChatTipoPedido>> = {
  Wall: 'parede', Opening: 'abertura', Floor: 'piso', Slab: 'laje', Roof: 'telhado', Ceiling: 'forro',
  Room: 'ambiente', Stair: 'escada', Ramp: 'rampa', Pool: 'piscina', GuardaCorpo: 'guardacorpo', Column: 'pilar',
  Beam: 'viga', Footing: 'fundacao', Pile: 'fundacao', Furniture: 'movel', Component: 'peca', Generic: 'peca',
  Level: 'nivel', CircuitoEletrico: 'circuito', Sheet: 'prancha',
};

const registro = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Tipos e famílias de catálogo que acompanham o lote não contam: o usuário não pediu por eles. */
function classificar(comando: string): { op: ChatOpPedido; tipo: ChatTipoPedido } | null {
  const partes = /^(add|upsert|update|delete|remove|set|move|rename)([A-Z]\w*)$/.exec(comando);
  if (!partes) return { op: 'alterar', tipo: 'outro' };
  const [, verbo = '', nomeBruto = ''] = partes;
  const nome = nomeBruto.endsWith('s') && TIPOS[nomeBruto.slice(0, -1)] ? nomeBruto.slice(0, -1) : nomeBruto;
  if (verbo === 'upsert') return nome === 'Level' ? { op: 'alterar', tipo: 'nivel' } : null;
  const op = verbo === 'add' ? 'criar' : verbo === 'delete' || verbo === 'remove' ? 'excluir' : 'alterar';
  return { op, tipo: TIPOS[nome] ?? 'outro' };
}

export function detalharComandos(commands: readonly unknown[]): ChatPedidoDetalhe {
  const contagem = new Map<string, { op: ChatOpPedido; tipo: ChatTipoPedido; n: number }>();
  let nome: string | undefined;
  for (const bruto of commands) {
    if (!registro(bruto) || typeof bruto.type !== 'string') continue;
    const classe = classificar(bruto.type);
    if (!classe) continue;
    for (const chave of ['room', 'level', 'sheet']) {
      const alvo = bruto[chave];
      if (!nome && registro(alvo) && typeof alvo.name === 'string' && alvo.name.trim()) nome = alvo.name.trim().slice(0, 80);
    }
    const lista = Array.isArray(bruto.ids) ? bruto.ids : Array.isArray(bruto.ceilings) ? bruto.ceilings : null;
    const id = `${classe.op}:${classe.tipo}`;
    const atual = contagem.get(id) ?? { ...classe, n: 0 };
    atual.n += lista ? lista.length : 1;
    contagem.set(id, atual);
  }
  return { ...(nome ? { nome } : {}), itens: [...contagem.values()] };
}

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

/** Leitura do projeto pelo mesmo registro de ações que o assistente usa. */
export type ConsultaPedido = (kind: string, params: Readonly<Record<string, JsonValue>>) => Promise<unknown>;

async function paredeEAmbiente(consultar: ConsultaPedido, paredeId: string): Promise<ChatPedidoDetalhe['lugar']> {
  const bruto = await consultar('elementos.listar', { limit: 500 });
  const itens = registro(bruto) && Array.isArray(bruto.items) ? (bruto.items as unknown as Elemento[]) : [];
  const parede = itens.find((e) => e.id === paredeId);
  if (!parede) return undefined;
  const distancia = (e: Elemento): number => Math.hypot(e.x - parede.x, e.y - parede.y);
  const ambiente = itens
    .filter((e) => e.kind === 'room' && e.levelId === parede.levelId && distancia(e) < 15)
    .sort((a, b) => distancia(a) - distancia(b))[0];
  if (!ambiente?.label) return undefined;
  return { ambiente: ambiente.label, parede: faceDaParede(parede, ambiente) };
}

async function nomeDoPavimento(consultar: ConsultaPedido, levelId: string): Promise<string | undefined> {
  const bruto = await consultar('niveis.listar', {});
  const niveis = registro(bruto) && Array.isArray(bruto.levels) ? bruto.levels : [];
  const nivel: unknown = niveis.find((n: unknown) => registro(n) && n.id === levelId);
  return registro(nivel) && typeof nivel.name === 'string' ? nivel.name : undefined;
}

export async function detalharPedido(
  consultar: ConsultaPedido,
  acao: string,
  params: unknown,
  commands: readonly unknown[],
): Promise<ChatPedidoDetalhe> {
  let detalhe = detalharComandos(commands);
  const dados = registro(params) ? params : {};
  const conhecida = PECA_DA_ACAO[acao];
  if (conhecida) {
    const ponto = dados.tipo === 'tomada' || dados.tipo === 'interruptor' || dados.tipo === 'luz' ? dados.tipo : null;
    const tipo = acao === 'ponto.criar' && ponto ? ponto : conhecida;
    detalhe = { ...detalhe, itens: detalhe.itens.map((i) => (i.op === 'criar' && i.tipo === 'peca' ? { ...i, tipo } : i)) };
  }
  // Onde fica é um complemento: se não der para descobrir, o cartão sai sem ele.
  try {
    const onde = typeof dados.paredeId === 'string' ? await paredeEAmbiente(consultar, dados.paredeId) : undefined;
    const pavimento = typeof dados.levelId === 'string' ? await nomeDoPavimento(consultar, dados.levelId) : undefined;
    const lugar = { ...onde, ...(pavimento ? { pavimento } : {}) };
    return Object.keys(lugar).length > 0 ? { ...detalhe, lugar } : detalhe;
  } catch {
    return detalhe;
  }
}
