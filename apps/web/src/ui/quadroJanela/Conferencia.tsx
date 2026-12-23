import type { ReactElement } from 'react';
import type { ItemConferenciaQuadro } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';

/* Lista de pendências da montagem. Cada item leva ao ponto do quadro onde está o problema. */

interface Props {
  itens: readonly ItemConferenciaQuadro[];
  onMostrar: (item: ItemConferenciaQuadro) => void;
}

type Traduzir = ReturnType<typeof useT>['t'];

export function textoDaPendencia(t: Traduzir, item: ItemConferenciaQuadro): string {
  if (item.mensagem) return item.mensagem;
  const dados = { ...(item.dados ?? {}) };
  if (typeof dados.papeis === 'string') {
    dados.papeis = dados.papeis.split(',').map((p) => t(`qmj_papel_${p}` as keyof Dict)).join(', ');
  }
  return t(`qmj_conf_${item.codigo}` as keyof Dict, dados);
}

export function Conferencia({ itens, onMostrar }: Props): ReactElement {
  const { t } = useT();
  const erros = itens.filter((i) => i.severidade === 'erro').length;
  return (
    <section className="qmj-bloco qmj-conferencia" data-conferencia={itens.length}>
      <h3>{t('qmj_conferencia')}</h3>
      {itens.length === 0 ? (
        <p className="qmj-tudo-certo">{t('qmj_sem_pendencias')}</p>
      ) : (
        <>
          <p className="qmj-contagem">{t('qmj_pendencias', { erros, avisos: itens.length - erros })}</p>
          <ul>
            {itens.map((item, i) => (
              <li key={`${item.codigo}-${item.moduloId ?? item.pontoId ?? item.circuitoId ?? ''}-${i}`}>
                <button type="button" className={`qmj-pendencia ${item.severidade}`} data-codigo={item.codigo} title={t('qmj_mostrar_onde')} onClick={() => onMostrar(item)}>
                  {textoDaPendencia(t, item)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
