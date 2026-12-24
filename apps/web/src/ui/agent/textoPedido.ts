/** Escreve, no idioma da tela, o que um pedido do assistente faz. */

import { useT } from '../../editor/i18n.ts';
import { useFormat } from '../useUnits.ts';
import type { ChatAlvo, ChatMudanca } from '@hestia/action-api';

type ChatFace = NonNullable<ChatMudanca['canto']>;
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
  const formatar = useFormat();
  const lugarDe = (lugar: ChatPedidoDetalhe['lugar']): string => {
    const { parede, ambiente, pavimento } = lugar ?? {};
    return [ambiente ?? '', parede ? t(`ia_pedido_parede_${parede}`) : '', pavimento ?? ''].filter(Boolean).join(', ');
  };
  const quantia = (campo: ChatMudanca['campo'], v: string | number): string => {
    if (typeof v === 'string') return v;
    // Rotação e inclinação chegam em graus; o formatador recebe radianos.
    if (campo === 'rotacao' || campo === 'inclinacao') return formatar('angle', (v * Math.PI) / 180, { trim: true });
    return campo === 'espessura' ? formatar('length', v, { unit: 'cm', decimals: 1, trim: true }) : formatar('length', v);
  };
  const mudanca = ({ campo, de, para, canto, leste, norte }: ChatMudanca): string => {
    if (campo === 'deslocamento') {
      const andou = (v: number, sim: ChatFace, nao: ChatFace): string =>
        Math.abs(v) < 0.005 ? '' : t(`ia_pedido_dir_${v > 0 ? sim : nao}`).replace('{n}', quantia(campo, Math.abs(v)));
      return [andou(leste ?? 0, 'leste', 'oeste'), andou(norte ?? 0, 'norte', 'sul')].filter(Boolean).join(', ');
    }
    if (campo === 'posicao' && canto && typeof para === 'number') {
      const frase = t(typeof de === 'number' ? 'ia_pedido_posicao_de_para' : 'ia_pedido_posicao_em');
      return frase
        .replace('{de}', typeof de === 'number' ? quantia(campo, de) : '')
        .replace('{para}', quantia(campo, para))
        .replace('{canto}', t(`ia_pedido_canto_${canto}`));
    }
    const nome = t(`ia_pedido_campo_${campo}`);
    if (para === undefined) return nome;
    if (de === '' && (campo === 'marca' || campo === 'nome')) return `${t(`ia_pedido_sem_${campo}`)} → ${quantia(campo, para)}`;
    const depois = quantia(campo, para);
    return de === undefined ? `${nome} ${depois}` : `${nome} ${quantia(campo, de)} → ${depois}`;
  };
  const alvo = ({ op, tipo, item: familia, nome, lugar, mudancas }: ChatAlvo): string => {
    const item = familia ?? t(`ia_pedido_um_${tipo}`);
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
      ...(detalhe.medidas ? [detalhe.medidas.map(mudanca).join('; ')] : []),
      ...(onde.length ? [`${t('ia_pedido_onde')}: ${onde.join(' · ')}`] : []),
    ];
  };
  return pedido ? linhas(pedido) : linhas;
}
