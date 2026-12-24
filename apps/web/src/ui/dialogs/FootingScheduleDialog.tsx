import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import {
  buildFootingSchedule,
  filterFootingRows,
  footingScheduleToCsv,
  sumFootingRows,
  type FootingScheduleRow,
} from '@hestia/engine';
import { footingTypeMap, formatQuantity, type Quantity, type ResolvedUnits } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import {
  cmpTexto,
  dictOf,
  resolveText,
  t as translate,
  useI18n,
  type I18N,
  type Lang,
  type TextLike,
} from '../../editor/i18n.ts';
import { saveText } from '../../editor/saveText.ts';
import { useUi } from '../../editor/state.ts';
import { Icon } from '../Icon.tsx';
import { useUnits } from '../useUnits.ts';
import { Dialog } from './Dialog.tsx';
import { Botao, Dica, Lista, Rodape, Vazio } from '../kit/index.ts';
import { scheduleCell, scheduleHeader } from './scheduleUnits.ts';

interface Col {
  key: keyof FootingScheduleRow;
  labelKey: keyof typeof I18N.pt;
  decimals?: number;
  quantity?: Quantity;
}

const COLS: Col[] = [
  { key: 'mark', labelKey: 'col_mark' },
  { key: 'typeName', labelKey: 'col_type' },
  { key: 'typeCode', labelKey: 'col_code' },
  { key: 'levelName', labelKey: 'col_level' },
  { key: 'width', labelKey: 'egs_csv_col_largura', decimals: 2, quantity: 'length' },
  { key: 'length', labelKey: 'egs_csv_col_comprimento', decimals: 2, quantity: 'length' },
  { key: 'thickness', labelKey: 'egs_csv_col_espessura', decimals: 2, quantity: 'smallLength' },
  { key: 'area', labelKey: 'egs_csv_col_area', decimals: 2, quantity: 'area' },
  { key: 'volume', labelKey: 'col_volume', decimals: 3, quantity: 'volume' },
  { key: 'cost', labelKey: 'col_cost', decimals: 2, quantity: 'currency' },
];

interface Sort {
  key: keyof FootingScheduleRow;
  dir: 1 | -1;
}

const compare = (a: FootingScheduleRow, b: FootingScheduleRow, s: Sort, lang: Lang): number => {
  const x = a[s.key];
  const y = b[s.key];
  const r = typeof x === 'number' && typeof y === 'number' ? x - y : cmpTexto(String(x ?? ''), String(y ?? ''), lang);
  return r * s.dir;
};

const cellValue = (r: FootingScheduleRow, c: Col, units: ResolvedUnits): ReactNode => {
  const v = r[c.key];
  if (v === null || v === undefined) return '';
  return typeof v === 'number' ? (c.quantity ? scheduleCell(units, c.quantity, v, c.decimals) : String(v)) : v;
};

export function FootingScheduleDialog(): ReactElement {
  const p = useProject();
  const lang = useI18n((s) => s.lang);
  const t = dictOf(lang);
  const units = useUnits();
  const schedule = useMemo(() => buildFootingSchedule(p), [p]);
  const [levelId, setLevelId] = useState('');
  const [typeId, setTypeId] = useState('');
  const [sort, setSort] = useState<Sort | null>(null);
  const [msg, setMsg] = useState<TextLike>('');

  const types = useMemo(() => {
    const byId = new Map(schedule.rows.map((r) => [r.typeId, r.typeName] as const));
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => cmpTexto(a.name, b.name, lang));
  }, [schedule, lang]);

  const visible = useMemo(() => {
    const list = filterFootingRows(schedule.rows, { levelId: levelId || undefined, typeId: typeId || undefined });
    return sort ? [...list].sort((a, b) => compare(a, b, sort, lang)) : list;
  }, [schedule, levelId, typeId, sort, lang]);

  const totals = useMemo(() => sumFootingRows(visible), [visible]);
  const tipos = footingTypeMap(p);
  const algumBloco = schedule.rows.some((r) => tipos[r.typeId]?.shape === 'blocoEstaca');
  const todosBlocos = schedule.rows.length > 0 && schedule.rows.every((r) => tipos[r.typeId]?.shape === 'blocoEstaca');
  const titulo = todosBlocos ? t.sched_title_bloco : algumBloco ? t.sched_title_bloco_sapata : t.sched_title_footing;

  const toggleSort = (key: keyof FootingScheduleRow): void =>
    setSort((s) => (s && s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));

  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });

  const exportCsv = async (): Promise<void> => {
    const base = p.name.trim() || t.scx_csv_default_project;
    const status = await saveText(`${base}-${t.scx_csv_file_footing}.csv`, footingScheduleToCsv(visible, totals, units, lang));
    setMsg(status);
    useUi.setState({ status });
  };

  return (
    <Dialog
      title={titulo}
      sub={translate(lang, schedule.rows.length === 1 ? 'scx_sub_footing_one' : 'scx_sub_footing_many', { shown: visible.length, total: schedule.rows.length })}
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
      </div>

      {visible.length === 0 ? (
        schedule.rows.length === 0 ? <Vazio>{t.sched_empty_footing}</Vazio> : <Dica>{t.sched_none_footing}</Dica>
      ) : (
        <>
          <div className="wsched-scroll">
            <table className="layers wsched">
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.key} className={c.decimals !== undefined ? 'num' : undefined} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                      <button type="button" className="sortbtn" onClick={() => toggleSort(c.key)} title={t.sched_sort_col}>
                        {c.quantity ? scheduleHeader(units, t[c.labelKey], c.quantity) : t[c.labelKey]}
                        {sort?.key === c.key ? <Icon name={sort.dir === 1 ? 'up' : 'down'} size={11} /> : null}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.footingId}>
                    {COLS.map((c) => (
                      <td key={c.key} className={c.decimals !== undefined ? 'num' : undefined}>
                        {cellValue(r, c, units)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="total">
            <span>{totals.count} {totals.count === 1 ? t.sched_noun_footing_one : t.sched_noun_footing}</span>
            <span>{t.egs_csv_col_area} {formatQuantity(units, 'area', totals.area, { decimals: 2 })}</span>
            <span>{t.col_volume} {formatQuantity(units, 'volume', totals.volume, { decimals: 3 })}</span>
            <span>{t.col_cost} {formatQuantity(units, 'currency', totals.cost, { decimals: 2 })}</span>
          </div>
        </>
      )}
    </Dialog>
  );
}
