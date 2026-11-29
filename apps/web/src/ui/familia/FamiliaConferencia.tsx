import { conferirFamilia, type AchadoConferencia, type ResultadoConferencia } from '@hestia/engine';
import { useMemo, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/*
 * Conferência automática do móvel (E6): a lista única de problemas, cada um clicável. O clique seleciona a peça (ou o
 * espaço/parte da fachada) e o 3D destaca a seleção. A contagem também aparece no botão da faixa.
 */

type Tradutor = (k: keyof Dict, a?: Record<string, string | number>) => string;

/** Texto de um achado, sempre por chave do dicionário (nada de frase fixa em português). */
function textoDoAchado(a: AchadoConferencia, nomes: Record<string, string>, t: Tradutor): string {
  const nome = (id: string | undefined): string => (id === undefined ? '—' : (nomes[id] ?? id));
  const mm = a.mm === undefined ? 0 : Math.round(a.mm * 10) / 10;
  switch (a.tipo) {
    case 'fora_do_contorno':
      return t('famf_conf_fora', { nome: nome(a.pecas[0]), mm });
    case 'atravessa':
      return t('famf_conf_atravessa', { a: nome(a.pecas[0]), b: nome(a.pecas[1]), mm });
    case 'porta_bate':
      return t('famf_conf_porta_bate', { a: nome(a.pecas[0]), b: nome(a.pecas[1]), mm });
    case 'gaveta_sem_espaco':
      return t('famf_conf_gaveta_sem_espaco');
    case 'gaveta_colide':
      return t('famf_conf_gaveta_colide', { b: nome(a.pecas[1]), mm });
    case 'gaveta_medida':
      return t('famf_conf_gaveta_medida', { mm });
    case 'porta_cobre_gaveta':
      return t('famf_conf_porta_cobre');
    case 'medida_invalida':
      return t('famf_conf_medida', { detalhe: a.detalhe ?? '' });
    default:
      return a.detalhe ?? a.tipo;
  }
}

/** Seleciona o alvo do achado no editor: peça, espaço ou parte da fachada (o 3D destaca a seleção). */
function focar(a: AchadoConferencia): void {
  const s = useFamilia.getState();
  s.set({ vaoSel: a.vaoId ?? null, parteSel: a.parteId ?? null, aninhadosSel: [] });
  s.selecionarPeca(a.pecaId ?? null);
}

export function useConferencia(): ResultadoConferencia {
  const familia = useFamilia((s) => s.historico.atual);
  const res = useResolucao();
  return useMemo(
    () => conferirFamilia({ familia, pecas: res.pecas, env: res.env, errosResolucao: res.erros }),
    [familia, res],
  );
}

export function Conferencia(): ReactElement {
  const { t } = useT();
  const conferencia = useConferencia();
  const aberta = useFamilia((s) => s.conferenciaAberta);
  const total = conferencia.total;
  return (
    <div className="fam-grp" id="fam-conferencia">
      <button
        type="button"
        className="fam-gh fam-conf-gh"
        aria-expanded={aberta}
        onClick={() => useFamilia.getState().set({ conferenciaAberta: !aberta })}
      >
        <span>{aberta ? '▾' : '▸'} {t('famf_conf_titulo')}</span>
        <span className={`fam-conf-contagem${total > 0 ? ' on' : ''}`} aria-label={t('famf_conf_faixa', { n: total })}>{total}</span>
      </button>
      {aberta && (total === 0
        ? <div className="fam-msg">{t('famf_conf_ok', { n: conferencia.pecasConferidas })}</div>
        : (
          <>
            <div className="fam-hint">{t('famf_conf_dica')}</div>
            <ul className="fam-conf-lista">
              {conferencia.achados.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    className={`fam-conf-item ${a.gravidade}`}
                    title={textoDoAchado(a, conferencia.nomes, t)}
                    onClick={() => focar(a)}
                  >
                    <span className={`fam-conf-ponto ${a.gravidade}`} aria-hidden="true" />
                    <span>{textoDoAchado(a, conferencia.nomes, t)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ))}
    </div>
  );
}
