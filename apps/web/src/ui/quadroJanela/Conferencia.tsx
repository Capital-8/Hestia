import type { ReactElement } from 'react';
import type { ItemConferenciaQuadro } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { decimais } from './numero.ts';

/* Lista de pendências da montagem. Cada item leva ao ponto do quadro onde está o problema. */

interface Props {
  itens: readonly ItemConferenciaQuadro[];
  /** Nome de cada peça e circuito pelo identificador, para as mensagens não mostrarem código interno. */
  nomes: ReadonlyMap<string, string>;
  onMostrar: (item: ItemConferenciaQuadro) => void;
}

type Traduzir = ReturnType<typeof useT>['t'];

/** Pendências que falam de um borne, não da peça inteira. */
const NOMEIAM_O_BORNE: ReadonlySet<string> = new Set(['borne_com_fios_demais', 'soma_no_borne', 'pontes', 'neutro_misturado']);

export function textoDaPendencia(t: Traduzir, item: ItemConferenciaQuadro, nomes: ReadonlyMap<string, string>): string {
  if (item.mensagem) return item.mensagem.replace(/"([^"]+)"/g, (tudo, id: string) => (nomes.has(id) ? `"${nomes.get(id)!}"` : tudo));
  const dados = { ...(item.dados ?? {}) };
  if (NOMEIAM_O_BORNE.has(item.codigo) && item.pontoId) dados.nome = nomes.get(item.pontoId) ?? '';
  if (dados.nome === '' && typeof dados.tipo === 'string' && dados.tipo !== '') dados.nome = t(`qx_tipo_${dados.tipo}` as keyof Dict);
  if (typeof dados.papeis === 'string') {
    dados.papeis = dados.papeis.split(',').map((p) => t(`qmj_papel_${p}` as keyof Dict)).join(', ');
  }
  for (const [chave, v] of Object.entries(dados)) if (typeof v === 'number') dados[chave] = decimais(v, t);
  return t(`qmj_conf_${item.codigo}` as keyof Dict, dados);
}

export function Conferencia({ itens, nomes, onMostrar }: Props): ReactElement {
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
                  {textoDaPendencia(t, item, nomes)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
