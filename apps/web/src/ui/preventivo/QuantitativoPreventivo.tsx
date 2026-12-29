import { useMemo, useState, type ReactElement } from 'react';
import { nomeDoTipoPreventivo, unidadesPisoAntiderrapante, formatQuantity, unitSymbol, unitsOf } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { entregarArquivo } from '../../editor/entregarArquivo.ts';
import { Botao, Dica, Janela, Rodape, Vazio } from '../kit/index.ts';
import { colocarQuantitativoPreventivo } from './preventivoAcoes.ts';
import { fecharQuantitativoPreventivo, usePreventivoUi } from './preventivoStore.ts';
import { csvQuantitativoPreventivo, linhasDoPreventivo } from './quantitativoPreventivo.ts';
import './preventivo.css';

/*
 * Janela do quantitativo e da legenda numerada única do preventivo de incêndio: tabela na tela, exportação CSV e
 * colocação na prancha como tabela MEP (`mepTable: incendio`). O número de cada linha é o mesmo da chamada na planta
 * e das placas. Todos os controles são os do kit.
 */
/** Janela fechada: não assina o projeto nem calcula o quantitativo. */
export function QuantitativoPreventivo(): ReactElement | null {
  const aberto = usePreventivoUi((s) => s.quantitativoAberto);
  return aberto ? <QuantitativoPreventivoAberto /> : null;
}

function QuantitativoPreventivoAberto(): ReactElement {
  const project = useProject();
  const { t, lang } = useT();
  const unidades = unitsOf(project, lang);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const linhas = useMemo(() => linhasDoPreventivo(project, lang), [project, lang]);
  const fechar = (): void => { fecharQuantitativoPreventivo(); };
  const exportar = (): void => {
    const nome = `${(project.name || 'projeto').replace(/[^\w-]+/g, '_')}-preventivo.csv`;
    void entregarArquivo({ nome, conteudo: csvQuantitativoPreventivo(project, lang) }).then((r) => {
      setMensagem(r === 'falhou' ? t('prv_qt_exportar') : null);
    });
  };
  return (
    <Janela
      id="preventivo-quantitativo"
      titulo={t('prv_qt_titulo')}
      sub={t('prv_qt_sub')}
      tamanho="G"
      onFechar={fechar}
      rodape={
        <Rodape
          esquerda={mensagem ? <span className="prv-msg">{mensagem}</span> : undefined}
          extras={
            <>
              <Botao disabled={linhas.length === 0} onClick={exportar}>{t('prv_qt_exportar')}</Botao>
              <Botao disabled={linhas.length === 0} onClick={colocarQuantitativoPreventivo}>{t('prv_qt_colocar')}</Botao>
            </>
          }
          onFechar={fechar}
        />
      }
    >
      <Dica>{t('prv_qt_sub')}</Dica>
      {linhas.length === 0 ? (
        <Vazio>{t('prv_qt_vazio')}</Vazio>
      ) : (
        <div className="prv-quant-wrap">
          <table className="prv-quant" data-quantitativos="incendio">
            <thead>
              <tr>
                <th scope="col">{t('prv_qt_num')}</th>
                <th scope="col">{t('prv_qt_item')}</th>
                <th scope="col">{t('prv_qt_tipo')}</th>
                <th scope="col">{t('prv_qt_qtd')}</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={`${l.familiaId}-${l.tipoId}-${l.chave ?? i}`}>
                  <td>{l.numero === undefined ? '' : l.numero}</td>
                  <td>{l.rotulo}</td>
                  <td>{l.unidade === 'm' ? unitSymbol(unidades, 'length') : l.tipoId === 'combinacao' ? '' : nomeDoTipoPreventivo(project, l.familiaId, l.tipoId, lang)}</td>
                  <td className="num">
                    {l.unidade === 'm'
                      ? formatQuantity(unidades, 'length', l.quantidade, { trim: true })
                      : l.unidade === 'm2'
                        ? `${formatQuantity(unidades, 'area', l.quantidade, { trim: true })} · ${unidadesPisoAntiderrapante(l.unidades ?? 0, lang)}`
                        : l.quantidade}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Janela>
  );
}
