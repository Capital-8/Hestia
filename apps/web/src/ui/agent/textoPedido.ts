/** Escreve, no idioma da tela, o que um pedido do assistente faz. */

import { useT } from '../../editor/i18n.ts';
import type { ChatAlvo, ChatMudanca } from '@hestia/action-api';
import type { ChatPedidoDetalhe } from '../../chat/types.ts';

const UNIDADES = [
  'parede', 'porta', 'janela', 'abertura', 'ambiente', 'peca', 'movel', 'piso', 'laje', 'telhado', 'forro', 'pilar', 'viga', 'escada',
] as const;

export interface PedidoDescrito {
  readonly title: string;
  readonly summary: string;
  readonly detalhe?: ChatPedidoDetalhe;
}

export function useLinhasDoPedido(): (pedido: PedidoDescrito) => readonly string[];
export function useLinhasDoPedido(pedido: PedidoDescrito): readonly string[];
export function useLinhasDoPedido(pedido?: PedidoDescrito) {
  const { t, lang } = useT();
  const lugarDe = (lugar: ChatPedidoDetalhe['lugar']): string => {
    const { parede, ambiente, pavimento } = lugar ?? {};
    return [ambiente ?? '', parede ? t(`ia_pedido_parede_${parede}`) : '', pavimento ?? ''].filter(Boolean).join(', ');
  };
  const quantia = (campo: ChatMudanca['campo'], v: string | number): string => {
    if (typeof v === 'string') return v;
    const escrever = (n: number, casas: number): string => new Intl.NumberFormat(lang, { maximumFractionDigits: casas }).format(n);
    if (campo === 'rotacao' || campo === 'inclinacao') return `${escrever(v, 1)}°`;
    return campo === 'espessura' ? `${escrever(v * 100, 1)} cm` : `${escrever(v, 2)} m`;
  };
  const mudanca = ({ campo, de, para }: ChatMudanca): string => {
    const nome = t(`ia_pedido_campo_${campo}`);
    if (para === undefined) return nome;
    const depois = quantia(campo, para);
    return de === undefined ? `${nome} ${depois}` : `${nome} ${quantia(campo, de)} → ${depois}`;
  };
  const alvo = ({ op, tipo, nome, lugar, mudancas }: ChatAlvo): string => {
    const singular = UNIDADES.find((u) => u === tipo);
    const item = singular ? t(`ia_pedido_um_${singular}`) : t(`ia_pedido_tipo_${tipo}`);
    const onde = lugarDe(lugar);
    // Só a espessura diz o que a troca de tipo faz; o nome do tipo fica para quando ela não muda.
    const lista = (mudancas ?? []).filter((m) => m.campo !== 'tipo' || !mudancas?.some((o) => o.campo === 'espessura'));
    return [
      t(`ia_pedido_um_${op}`).replace('{item}', item),
      nome ? ` “${nome}”` : '',
      onde ? ` — ${onde}` : '',
      lista.length ? `: ${lista.map(mudanca).join('; ')}` : '',
    ].join('');
  };
  const linhas = ({ title, summary, detalhe }: PedidoDescrito): readonly string[] => {
    if (!detalhe) return [summary ? `${title} — ${summary}` : title];
    const porOp = (['criar', 'alterar', 'mover', 'excluir'] as const).flatMap((op) => {
      if (op !== 'criar' && detalhe.alvos) return [];
      const itens = detalhe.itens.filter((i) => i.op === op).map((i) => `${t(`ia_pedido_tipo_${i.tipo}`)}: ${i.n}`);
      return itens.length ? [`${t(`ia_pedido_${op}`)} — ${itens.join(' · ')}`] : [];
    });
    const { parede, ambiente, pavimento } = detalhe.lugar ?? {};
    const onde = [parede ? t(`ia_pedido_parede_${parede}`) : '', ambiente ?? '', pavimento ?? ''].filter(Boolean);
    return [
      ...(detalhe.nome ? [`“${detalhe.nome}”`] : []),
      ...porOp,
      ...(detalhe.alvos ?? []).map(alvo),
      ...(onde.length ? [`${t('ia_pedido_onde')}: ${onde.join(' · ')}`] : []),
    ];
  };
  return pedido ? linhas(pedido) : linhas;
}
