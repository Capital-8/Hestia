import { useMemo, useState, type ReactElement } from 'react';
import { buildVegetacaoSchedule, vegetacaoScheduleToCsv } from '@hestia/engine';
import { formatQuantity, unitSymbol, type PortePlanta } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { saveText } from '../../editor/saveText.ts';
import { useUnits } from '../useUnits.ts';
import { Dialog } from '../dialogs/Dialog.tsx';
import { Botao, Rodape, Vazio } from '../kit/index.ts';
import { nomeDaEspecie } from './nomes.ts';

/** Tabela do quantitativo de vegetação: quantidade, porte e altura por espécie, áreas de forração e grama e CSV. */
export function VegetacaoScheduleDialog(): ReactElement {
  const p = useProject();
  const { t } = useT();
  const units = useUnits();
  const schedule = useMemo(() => buildVegetacaoSchedule(p), [p]);
  const [msg, setMsg] = useState('');
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const portes: Record<PortePlanta, string> = { pequeno: t('veg_porte_pequeno'), medio: t('veg_porte_medio'), grande: t('veg_porte_grande') };
  const length = (v: number): string => formatQuantity(units, 'length', v, { decimals: 2, withUnit: false });
  const area = (v: number): string => formatQuantity(units, 'area', v, { decimals: 2 });

  const exportCsv = async (): Promise<void> => {
    const base = p.name.trim() || t('scx_csv_default_project');
    const csv = vegetacaoScheduleToCsv(
      schedule,
      units,
      {
        especie: t('veg_col_especie'),
        quantidade: t('veg_col_qtd'),
        porte: t('veg_col_porte'),
        altura: t('veg_col_altura'),
        copa: t('veg_col_copa'),
        total: t('veg_total'),
        areaForracao: t('veg_area_forracao'),
        areaGrama: t('veg_area_grama'),
        portes,
        nomeEspecie: nomeDaEspecie,
      },
      undefined,
    );
    const status = await saveText(`${base}-${t('veg_menu_schedule')}.csv`, csv);
    setMsg(status);
    useUi.setState({ status });
  };

  return (
    <Dialog
      title={t('veg_schedule_title')}
      onClose={close}
      footer={
        <Rodape
          extras={
            <>
              <span className="wsched-msg" role="status">{msg}</span>
              <Botao onClick={close}>{t('kit_fechar')}</Botao>
            </>
          }
          onOk={() => void exportCsv()}
          rotuloOk={t('veg_export_csv')}
          okDesabilitado={schedule.rows.length === 0}
        />
      }
    >
      {schedule.rows.length === 0 ? (
        <Vazio>{t('veg_empty')}</Vazio>
      ) : (
        <div className="wsched-scroll">
          <table className="layers wsched">
            <thead>
              <tr>
                <th>{t('veg_col_especie')}</th>
                <th className="num">{t('veg_col_qtd')}</th>
                <th>{t('veg_col_porte')}</th>
                <th className="num">{`${t('veg_col_altura')} (${unitSymbol(units, 'length')})`}</th>
                <th className="num">{`${t('veg_col_copa')} (${unitSymbol(units, 'length')})`}</th>
              </tr>
            </thead>
            <tbody>
              {schedule.rows.map((r) => (
                <tr key={r.especieId}>
                  <td>{nomeDaEspecie(r.especieId)}</td>
                  <td className="num">{r.quantidade}</td>
                  <td>{portes[r.porte]}</td>
                  <td className="num">{length(r.alturaMedia)}</td>
                  <td className="num">{length(r.copaMedia)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="total">
        <span>{`${t('veg_total')} ${schedule.total}`}</span>
        <span>{`${t('veg_area_forracao')} ${area(schedule.areaForracao)}`}</span>
        <span>{`${t('veg_area_grama')} ${area(schedule.areaGrama)}`}</span>
      </div>
    </Dialog>
  );
}
