import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { URL_CONTRIBUIDORES } from '../home/ajuda.ts';
import { Botao, Dica, Secao } from '../kit/index.ts';
import lista from './contribuidores.json';

export interface Contribuidor {
  nome: string;
  usuario: string;
  contribuicoes: number;
}

/** Participação de cada pessoa no total, da maior para a menor. */
export function participacao(pessoas: readonly Contribuidor[]): (Contribuidor & { parte: number })[] {
  const total = pessoas.reduce((soma, p) => soma + p.contribuicoes, 0);
  return [...pessoas]
    .sort((a, b) => b.contribuicoes - a.contribuicoes)
    .map((p) => ({ ...p, parte: total > 0 ? p.contribuicoes / total : 0 }));
}

/** Quem contribuiu com o Hestia no GitHub. A lista vem com o programa (`scripts/gerar-contribuidores.mjs`): abrir a janela não acessa a internet. */
export function Contribuidores({ abrir }: { abrir: (url: string) => void }): ReactElement {
  const { t, lang } = useT();
  const numero = new Intl.NumberFormat(lang); // units-ok: contagem de contribuições, não é medida
  const porcento = new Intl.NumberFormat(lang, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }); // units-ok: porcentagem de participação, não é medida
  const data = new Intl.DateTimeFormat(lang, { timeZone: 'UTC' }).format(new Date(`${lista.data}T00:00:00Z`));
  return (
    <Secao titulo={t('dlm_about_contributors')}>
      <table className="sobre-contribuidores">
        <thead>
          <tr>
            <th scope="col">{t('dlm_about_contributors_name')}</th>
            <th scope="col">{t('dlm_about_contributors_count')}</th>
            <th scope="col">{t('dlm_about_contributors_share')}</th>
          </tr>
        </thead>
        <tbody>
          {participacao(lista.pessoas).map((p) => (
            <tr key={p.usuario}>
              <td>{p.nome}</td>
              <td>{numero.format(p.contribuicoes)}</td>
              <td>{porcento.format(p.parte)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dica>{t('dlm_about_contributors_hint', { data })}</Dica>
      <Botao variante="small" onClick={() => abrir(URL_CONTRIBUIDORES)}>{t('dlm_about_contributors_link')}</Botao>
    </Secao>
  );
}
