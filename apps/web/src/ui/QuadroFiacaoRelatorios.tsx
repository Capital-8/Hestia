import { formatQuantity, type ResolvedUnits } from '@hestia/model';
import type { ReactElement } from 'react';
import type { CorFioQuadro, FuncaoFioQuadro, ProblemaInteriorQuadro, VistaFrontalFiacao } from '@hestia/model';
import { useT } from '../editor/i18n.ts';
import { Aviso, Botao, Dica, Vazio } from './kit/index.ts';

/*
 * Relatórios do painel Fiação do quadro (ficha elet-quadro-fiacao): lista de ligações exportável com a mesma rota do
 * 3D, materiais da fiação, validações e avisos de canal cheio. Só kit do painel, sem estilo solto.
 */

interface Props {
  vista: VistaFrontalFiacao;
  selecionadoFio: string | null;
  problemas: readonly ProblemaInteriorQuadro[];
  erro: string | null;
  rotuloFuncao: (f: FuncaoFioQuadro) => string;
  rotuloCor: (c: CorFioQuadro) => string;
  onExportarCsv: () => void;
  unidades: ResolvedUnits;
}

export function QuadroFiacaoRelatorios({
  vista, selecionadoFio, problemas, erro, rotuloFuncao, rotuloCor, onExportarCsv, unidades,
}: Props): ReactElement {
  const { t } = useT();
  const secaoTexto = (s: number): string => String(s).replace('.', unidades.decimalSymbol);
  return (
    <>
<div className="qp-resumo">{t('qfi_lista_ligacoes')}</div>
{vista.lista.length === 0 ? (
  <Vazio>{t('qfi_sem_fios')}</Vazio>
) : (
  <>
    <div className="qp-acoes">
      <Botao
        variante="secondary"
        onClick={onExportarCsv}
      >{t('qfi_exportar_csv')}</Botao>
    </div>
    <div className="qf-tabela-wrap">
      <table className="qf-tabela">
        <thead>
          <tr>
            <th>{t('qfi_col_fio')}</th>
            <th>{t('qfi_col_de')}</th>
            <th>{t('qfi_col_para')}</th>
            <th>{t('qfi_col_funcao')}</th>
            <th>{t('qfi_col_secao')}</th>
            <th>{t('qfi_col_cor')}</th>
            <th>{t('qfi_col_comprimento')}</th>
            <th>{t('qfi_col_circuito')}</th>
          </tr>
        </thead>
        <tbody>
          {vista.lista.map((l) => (
            <tr key={l.fioId} className={selecionadoFio === l.fioId ? 'sel' : undefined}>
              <td>{l.etiqueta}</td>
              <td>{l.deNome}</td>
              <td>{l.paraNome}</td>
              <td>{rotuloFuncao(l.funcao)}</td>
              <td>{secaoTexto(l.secaoMm2)}</td>
              <td>{rotuloCor(l.cor)}</td>
              <td>{formatQuantity(unidades, 'length', l.comprimentoAproximadoM, { decimals: 2 })}</td>
              <td>{l.circuitoNome ?? l.circuitoId ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </>
)}

<div className="qp-resumo">{t('qfi_materiais')}</div>
{vista.materiais.totalFios === 0 ? (
  <Dica>{t('qfi_material_vazio')}</Dica>
) : (
  <ul className="qp-lista">
    {vista.materiais.porCorESecao.map((m) => (
      <li className="qp-item qp-material-item" key={`${m.cor}-${m.secaoMm2}`}>
        <span className="qp-item-nome">{t('qfi_material_fio', { cor: rotuloCor(m.cor), secao: secaoTexto(m.secaoMm2), metros: formatQuantity(unidades, 'length', m.metros, { decimals: 2 }), quantidade: m.quantidade })}</span>
      </li>
    ))}
    {vista.materiais.ponteirasPorTipo.map((p) => (
      <li className="qp-item qp-material-item" key={`${p.tipo}-${p.cor}-${p.comprimentoMm}`}>
        <span className="qp-item-nome">{t('qfi_material_ponteira', { tipo: p.tipo, cor: rotuloCor(p.cor), comprimento: p.comprimentoMm, quantidade: p.quantidade })}</span>
      </li>
    ))}
  </ul>
)}

<div className="qp-resumo">{t('qfi_validacoes')}</div>
{problemas.length === 0 ? (
  <Dica>{t('qfi_sem_problemas')}</Dica>
) : (
  problemas.map((p, i) => (
    <Aviso key={`${p.codigo}-${i}`} nivel={p.severidade === 'erro' ? 'erro' : 'aviso'}>{p.mensagem}</Aviso>
  ))
)}
{vista.avisos.filter((a) => a.codigo === 'canal-cheio').map((a, i) => (
  <Aviso key={`canal-${i}`} nivel="aviso">{a.mensagem}</Aviso>
))}
{erro && <Aviso nivel="erro">{erro}</Aviso>}
    </>
  );
}
