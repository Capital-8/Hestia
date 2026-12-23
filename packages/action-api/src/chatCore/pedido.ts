/** O que um lote de comandos vai fazer, em categorias que a tela traduz para o cartão de confirmação. */

import type { ChatOpPedido, ChatPedidoDetalhe, ChatTipoPedido } from '../chat.ts';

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
