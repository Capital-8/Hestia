import { useMemo, useState, type ReactElement } from 'react';
import { formatQuantity } from '@hestia/model';
import { buildCeilingSchedule, ceilingScheduleToCsv, filterCeilingRows, sumCeilingRows, type CeilingScheduleRow } from '@hestia/engine';
import { useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { cmpTexto, resolveText, t as translate, useI18n, dictOf, type Lang, type TextLike } from '../../editor/i18n.ts';
import { saveText } from '../../editor/saveText.ts';
import { Dialog } from './Dialog.tsx';
import { Botao, Dica, Lista, Rodape, Vazio } from '../kit/index.ts';
import { ControlesColunas } from './tabela/ControlesColunas.tsx';
import { colunasDaTela, type DefColuna } from './tabela/colunas.ts';
import { csvDaTabela } from './tabela/csv.ts';
import { colunasVisiveis } from './tabela/modelo.ts';
import { TabelaElementos } from './tabela/TabelaElementos.tsx';
import { useEstadoTabela, type Ordem } from './tabela/useEstadoTabela.ts';
import { useUnits } from '../useUnits.ts';

type Col = DefColuna<CeilingScheduleRow>;

const COLS: Col[] = [
  { key: 'mark', labelKey: 'col_mark' },
  { key: 'typeName', labelKey: 'col_type' },
  { key: 'typeCode', labelKey: 'col_code' },
  { key: 'levelName', labelKey: 'col_level' },
  { key: 'roomName', labelKey: 'col_room' },
  { key: 'area', labelKey: 'col_area', decimals: 2, quantity: 'area' },
  { key: 'perimeter', labelKey: 'col_perimeter', decimals: 2, quantity: 'length' },
  { key: 'thickness', labelKey: 'col_thickness', decimals: 3, quantity: 'smallLength' },
  { key: 'volume', labelKey: 'col_volume', decimals: 3, quantity: 'volume' },
  { key: 'heightOffset', labelKey: 'col_top', decimals: 3, quantity: 'length' },
  { key: 'underside', labelKey: 'col_underside', decimals: 3, quantity: 'length' },
];

type Sort = Ordem<keyof CeilingScheduleRow & string>;

const compare = (a: CeilingScheduleRow, b: CeilingScheduleRow, s: Sort, lang: Lang): number => {
  const x = a[s.key];
  const y = b[s.key];
  const r = typeof x === 'number' && typeof y === 'number' ? x - y : cmpTexto(String(x), String(y), lang);
  return r * s.dir;
};

/** O CSV sai com as mesmas colunas, na mesma ordem da tela. */
export const chavesCsv = (): string[] => COLS.map((c) => c.key);

/** Tabela de forros com ordenação, filtros por nível e tipo, totais e exportação CSV (padrão da tabela de lajes). */
export function CeilingScheduleDialog(): ReactElement {
  const p = useProject();
  const lang = useI18n((s) => s.lang);
  const t = dictOf(lang);
  const units = useUnits();
  const schedule = useMemo(() => buildCeilingSchedule(p), [p]);
  const tb = useEstadoTabela<keyof CeilingScheduleRow & string>('ceilings');
  const { levelId, setLevelId, typeId, setTypeId, sort, ocultas } = tb;
  const [msg, setMsg] = useState<TextLike>('');

  const types = useMemo(() => {
    const byId = new Map(schedule.rows.map((r) => [r.typeId, r.typeName] as const));
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => cmpTexto(a.name, b.name, lang));
  }, [schedule, lang]);

  const visible = useMemo(() => {
    const list = filterCeilingRows(schedule.rows, { levelId: levelId || undefined, typeId: typeId || undefined });
    return sort ? [...list].sort((a, b) => compare(a, b, sort, lang)) : list;
  }, [schedule, levelId, typeId, sort, lang]);

  const totals = useMemo(() => sumCeilingRows(visible), [visible]);

  const colunas = useMemo(() => colunasDaTela(COLS, units, t, ''), [units, t]);
  const visiveis = colunasVisiveis(colunas, ocultas);

  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });

  const exportCsv = async (): Promise<void> => {
    const base = p.name.trim() || t.scx_csv_default_project;
    // i18n: passar `lang` quando o engine aceitar (cabeçalho e separador decimal do CSV).
    const status = await saveText(`${base}-${t.scx_csv_file_ceiling}.csv`, csvDaTabela({ linhas: visible, gerar: (l) => ceilingScheduleToCsv(l, sumCeilingRows(l), units, lang), chaves: chavesCsv, ocultas }));
    setMsg(status);
    useUi.setState({ status });
  };

  return (
    <Dialog
      title={t.sched_title_ceiling}
      sub={translate(lang, schedule.rows.length === 1 ? 'scx_sub_ceiling_one' : 'scx_sub_ceiling_many', { shown: visible.length, total: schedule.rows.length })}
      onClose={close}
      footer={
        <Rodape
          extras={
            <>
              <span className="wsched-msg" role="status">{resolveText(msg, lang)}</span>
              <Botao onClick={close}>{t.kit_fechar}</Botao>
            </>
          }
          onOk={() => void exportCsv()}
          rotuloOk={t.kit_exportar_csv}
          okDesabilitado={visible.length === 0}
        />
      }
    >
      <div className="wsched-bar">
        <label htmlFor="fsc-level">{t.col_level}</label>
        <Lista id="fsc-level" value={levelId} opcoes={[{ valor: '', rotulo: t.sched_all_levels }, ...p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))]} onChange={setLevelId} />
        <label htmlFor="fsc-type">{t.col_type}</label>
        <Lista id="fsc-type" value={typeId} opcoes={[{ valor: '', rotulo: t.sched_all_types }, ...types.map((tp) => ({ valor: tp.id, rotulo: tp.name }))]} onChange={setTypeId} />
        <ControlesColunas colunas={colunas} ocultas={ocultas} onAlternar={tb.alternar} />
      </div>

      {visible.length === 0 ? (
        schedule.rows.length === 0 ? <Vazio>{t.sched_empty_ceiling}</Vazio> : <Dica>{t.sched_none_ceiling}</Dica>
      ) : (
        <>
          <TabelaElementos colunas={visiveis} linhas={visible} chave={(r) => r.ceilingId} sort={sort} onSort={(k) => tb.ordenarPor(k as keyof CeilingScheduleRow & string)} />
          <div className="total">
            <span>{totals.count} {totals.count === 1 ? t.sched_noun_ceiling_one : t.sched_noun_ceiling}</span>
            <span>{t.sched_total_area} {formatQuantity(units, 'area', totals.area, { decimals: 2 })}</span>
            <span>{t.sched_total_perimeter} {formatQuantity(units, 'length', totals.perimeter, { decimals: 2 })}</span>
            <span>{t.sched_total_volume} {formatQuantity(units, 'volume', totals.volume, { decimals: 3 })}</span>
          </div>
        </>
      )}
    </Dialog>
  );
}
