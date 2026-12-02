import { quantitativosHidraulicosDoProjeto } from '@hestia/engine';
import { useMemo, useState, type ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { CABECALHO_QUANTITATIVO_HIDRAULICO, csvQuantitativoHidraulico, linhasQuantitativoHidraulico } from '../circuitos/quantitativosHidraulicosTexto.ts';
import { numeroMep } from '../orcamentoMep.ts';
import { Dialog } from './Dialog.tsx';
import '../circuitos/circuitos.css';

/** Diálogo "Quantitativos hidráulicos" (ficha F6c): tubos por bitola com as barras reais e as sobras, conexões por tipo e bitola, CSV. Texto fixo em português. */
export function QuantitativosHidraulicosDialog(): ReactElement {
  const { t } = useT();
  const project = useProject();
  const [mensagem, setMensagem] = useState<string | null>(null);
  const close = (): void => useUi.setState({ dialog: null });
  const linhas = useMemo(() => linhasQuantitativoHidraulico(quantitativosHidraulicosDoProjeto(project)), [project]);
  const csv = (): string => csvQuantitativoHidraulico(linhas);

  const copiar = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(csv());
      setMensagem('CSV copiado.');
    } catch {
      setMensagem('Não foi possível copiar o CSV.');
    }
  };

  const baixar = (): void => {
    const nome = (project.name || 'projeto').replace(/[^\w-]+/g, '_');
    const url = URL.createObjectURL(new Blob([csv()], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `quantitativos-hidraulicos-${nome}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog
      title="Quantitativos hidráulicos"
      sub="Tubos por bitola com as barras reais e as sobras, comprimento total e conexões por tipo e bitola (curvas, tês, reduções, luvas de emenda). Quantidades de traçado: o programa não dimensiona."
      onClose={close}
      size="wide"
      footer={
        <>
          <span className="circ-msg" role="status" style={{ flex: 1 }}>{mensagem ?? ''}</span>
          <button className="btn" disabled={linhas.length === 0} onClick={() => { void copiar(); }}>Copiar CSV</button>
          <button className="btn" disabled={linhas.length === 0} onClick={baixar}>Baixar CSV</button>
          <button className="btn" onClick={close}>{t('dlc_btn_close')}</button>
        </>
      }
    >
      {linhas.length === 0 ? (
        <p className="circ-vazio">Nenhum tubo hidráulico no projeto: nada a quantificar.</p>
      ) : (
        <div className="circ-quant-wrap">
          <table className="circ-quant" data-quantitativos="hidraulicos">
            <thead>
              <tr>{CABECALHO_QUANTITATIVO_HIDRAULICO.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={i}>
                  <td>{l.grupo}</td>
                  <td>{l.item}</td>
                  <td className="num">{l.quantidade}</td>
                  <td className="num">{l.medida === null ? '' : numeroMep(l.medida, 3)}</td>
                  <td className="num">{l.sobra === null ? '' : numeroMep(l.sobra, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
