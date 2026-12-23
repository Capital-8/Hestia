/** Escreve, no idioma da tela, o que um pedido do assistente faz. */

import { useT } from '../../editor/i18n.ts';
import type { ChatPedidoDetalhe } from '../../chat/types.ts';

export interface PedidoDescrito {
  readonly title: string;
  readonly summary: string;
  readonly detalhe?: ChatPedidoDetalhe;
}

export function useLinhasDoPedido(): (pedido: PedidoDescrito) => readonly string[];
export function useLinhasDoPedido(pedido: PedidoDescrito): readonly string[];
export function useLinhasDoPedido(pedido?: PedidoDescrito) {
  const { t } = useT();
  const linhas = ({ title, summary, detalhe }: PedidoDescrito): readonly string[] => {
    if (!detalhe) return [summary ? `${title} — ${summary}` : title];
    const porOp = (['criar', 'alterar', 'excluir'] as const).flatMap((op) => {
      const itens = detalhe.itens.filter((i) => i.op === op).map((i) => `${t(`ia_pedido_tipo_${i.tipo}`)}: ${i.n}`);
      return itens.length ? [`${t(`ia_pedido_${op}`)} — ${itens.join(' · ')}`] : [];
    });
    const { parede, ambiente, pavimento } = detalhe.lugar ?? {};
    const onde = [parede ? t(`ia_pedido_parede_${parede}`) : '', ambiente ?? '', pavimento ?? ''].filter(Boolean);
    return [
      ...(detalhe.nome ? [`“${detalhe.nome}”`] : []),
      ...porOp,
      ...(onde.length ? [`${t('ia_pedido_onde')}: ${onde.join(' · ')}`] : []),
    ];
  };
  return pedido ? linhas(pedido) : linhas;
}
