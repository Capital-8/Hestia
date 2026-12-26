import { useMemo, type ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { resumoAcoDoProjeto } from '../../editor/resumoAco.ts';
import { fmtNum, useT } from '../../editor/i18n.ts';
import { Dica, Janela, Rodape, Vazio } from '../kit/index.ts';
import { fecharResumoAco, useResumoAcoUi } from './resumoAcoStore.ts';
import './resumoAcoPainel.css';

/**
 * Janela "Resumo de aço" (aberta em Anotar e Gerenciar): peso total e por bitola das armaduras definidas no projeto.
 * Fechada não assina o projeto nem calcula; aberta reaproveita o cache por identidade do projeto e por elemento.
 */
export function ResumoAcoPainel({ aberto: abertoProp }: { aberto?: boolean }): ReactElement | null {
  const abertoLoja = useResumoAcoUi((s) => s.aberto);
  const aberto = abertoProp ?? abertoLoja;
  return aberto ? <ResumoAcoAberta /> : null;
}

function ResumoAcoAberta(): ReactElement {
  const project = useProject();
  const { t, lang } = useT();
  const resumo = useMemo(() => resumoAcoDoProjeto(project), [project]);
  const fechar = (): void => { fecharResumoAco(); };
  const bitolas = Object.entries(resumo.porBitola)
    .map(([bitola, v]) => ({ bitola, metros: v.metros, pesoKg: v.pesoKg }))
    .sort((a, b) => Number(a.bitola) - Number(b.bitola) || a.bitola.localeCompare(b.bitola));
  const peso = (v: number): string => fmtNum(v, 2, lang);
  const totalMetros = bitolas.reduce((s, b) => s + b.metros, 0);
  return (
    <Janela
      id="resumo-aco"
      titulo={t('tf_resumo')}
      sub={t('resumo_aco_sub')}
      tamanho="M"
      onFechar={fechar}
      rodape={<Rodape onFechar={fechar} />}
    >
      <Dica>{t('resumo_aco_sub')}</Dica>
      {bitolas.length === 0 ? (
        <Vazio>{t('resumo_aco_vazio')}</Vazio>
      ) : (
        <div className="ra-rolagem">
          <div className="ra-total-peso">{t('resumo_aco_total')}: {peso(resumo.pesoTotalKg)} kg</div>
          <table className="ra-tabela" data-resumo-aco="1">
            <thead>
              <tr>
                <th scope="col">{t('tf_col_bitola')}</th>
                <th scope="col">{t('tf_col_total')}</th>
                <th scope="col">{t('tf_col_peso')}</th>
              </tr>
            </thead>
            <tbody>
              {bitolas.map((b) => (
                <tr key={b.bitola}>
                  <td className="num">Ø{fmtNum(Number(b.bitola), 1, lang)}</td>
                  <td className="num">{fmtNum(b.metros, 3, lang)}</td>
                  <td className="num">{peso(b.pesoKg)}</td>
                </tr>
              ))}
              <tr className="ra-total">
                <td>{t('tf_total')}</td>
                <td className="num">{fmtNum(totalMetros, 3, lang)}</td>
                <td className="num">{peso(resumo.pesoTotalKg)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Janela>
  );
}
