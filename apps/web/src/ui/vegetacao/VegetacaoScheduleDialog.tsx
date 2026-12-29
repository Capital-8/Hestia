import { useMemo, useState, type ReactElement } from 'react';
import { buildVegetacaoSchedule, donoDaPlantaLista, plantasDoProjeto, vegetacaoScheduleToCsv } from '@hestia/engine';
import { formatQuantity, unitSymbol, type PortePlanta } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { saveText } from '../../editor/saveText.ts';
import { useUnits } from '../useUnits.ts';
import { Dialog } from '../dialogs/Dialog.tsx';
import { Botao, Rodape, Vazio } from '../kit/index.ts';
import { nomeDaEspecie } from './nomes.ts';
import { ControlesColunas } from '../dialogs/tabela/ControlesColunas.tsx';
import type { ColunaTela } from '../dialogs/tabela/colunas.ts';
import { csvDaTabela } from '../dialogs/tabela/csv.ts';
import { colunasVisiveis } from '../dialogs/tabela/modelo.ts';
import { TabelaElementos } from '../dialogs/tabela/TabelaElementos.tsx';
import { useEstadoTabela } from '../dialogs/tabela/useEstadoTabela.ts';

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

  type Linha = (typeof schedule.rows)[number];
  const tb = useEstadoTabela('vegetation');
  const colunas: ColunaTela<Linha>[] = [
    { id: 'especie', titulo: t('veg_col_especie'), ordenavel: false, celula: (r) => nomeDaEspecie(r.especieId) },
    { id: 'quantidade', titulo: t('veg_col_qtd'), num: true, ordenavel: false, celula: (r) => r.quantidade },
    { id: 'porte', titulo: t('veg_col_porte'), ordenavel: false, celula: (r) => portes[r.porte] },
    { id: 'altura', titulo: `${t('veg_col_altura')} (${unitSymbol(units, 'length')})`, num: true, ordenavel: false, celula: (r) => length(r.alturaMedia) },
    { id: 'copa', titulo: `${t('veg_col_copa')} (${unitSymbol(units, 'length')})`, num: true, ordenavel: false, celula: (r) => length(r.copaMedia) },
  ];

  const exportCsv = async (): Promise<void> => {
    const base = p.name.trim() || t('scx_csv_default_project');
    const csv = csvDaTabela({
      linhas: schedule.rows,
      chaves: () => colunas.map((c) => c.id),
      ocultas: tb.ocultas,
      gerar: (rows) => vegetacaoScheduleToCsv(
      { ...schedule, rows },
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
      ),
    });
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
        <>
          <div className="wsched-bar">
            <ControlesColunas colunas={colunas} tabela={tb} />
          </div>
          <TabelaElementos colunas={colunasVisiveis(colunas, tb.ocultas)} linhas={schedule.rows} chave={(r) => r.especieId} alvos={(r) => [...new Set(plantasDoProjeto(p).filter((q) => q.especieId === r.especieId).map(donoDaPlantaLista))]} sort={null} onSort={tb.ordenarPor} />
        </>
      )}
      <div className="total">
        <span>{`${t('veg_total')} ${schedule.total}`}</span>
        <span>{`${t('veg_area_forracao')} ${area(schedule.areaForracao)}`}</span>
        <span>{`${t('veg_area_grama')} ${area(schedule.areaGrama)}`}</span>
      </div>
    </Dialog>
  );
}
