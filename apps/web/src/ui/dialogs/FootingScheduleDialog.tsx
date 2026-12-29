import { useMemo, useState, type ReactElement } from 'react';
import {
  buildFootingSchedule,
  filterFootingRows,
  footingScheduleToCsv,
  sumFootingRows,
  type FootingScheduleRow,
} from '@hestia/engine';
import { footingTypeMap, formatQuantity } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import {
  cmpTexto,
  dictOf,
  resolveText,
  t as translate,
  useI18n,
  type Lang,
  type TextLike,
} from '../../editor/i18n.ts';
import { saveText } from '../../editor/saveText.ts';
import { useUi } from '../../editor/state.ts';
import { useUnits } from '../useUnits.ts';
import { Dialog } from './Dialog.tsx';
import { Botao, Dica, Lista, Rodape, Vazio } from '../kit/index.ts';
import type { CamposDeGrupo } from './tabela/agrupar.ts';
import { AgruparPor } from './tabela/AgruparPor.tsx';
import { useGrupos } from './tabela/useGrupos.ts';
import { ControlesColunas } from './tabela/ControlesColunas.tsx';
import { colunasDaTela, type DefColuna } from './tabela/colunas.ts';
import { csvDaTabela } from './tabela/csv.ts';
import { colunasVisiveis } from './tabela/modelo.ts';
import { TabelaElementos } from './tabela/TabelaElementos.tsx';
import { useEstadoTabela, type Ordem } from './tabela/useEstadoTabela.ts';

type Col = DefColuna<FootingScheduleRow>;

const COLS: Col[] = [
  { key: 'mark', labelKey: 'col_mark' },
  { key: 'typeName', labelKey: 'col_type' },
  { key: 'typeCode', labelKey: 'col_code' },
  { key: 'levelName', labelKey: 'col_level' },
  { key: 'width', labelKey: 'egs_csv_col_largura', decimals: 2, quantity: 'length' },
  { key: 'length', labelKey: 'egs_csv_col_comprimento', decimals: 2, quantity: 'length' },
  { key: 'thickness', labelKey: 'egs_csv_col_espessura', decimals: 2, quantity: 'smallLength' },
  { key: 'area', labelKey: 'egs_csv_col_area', decimals: 2, quantity: 'area', somavel: true },
  { key: 'volume', labelKey: 'col_volume', decimals: 3, quantity: 'volume', somavel: true },
  { key: 'cost', labelKey: 'col_cost', decimals: 2, quantity: 'currency', somavel: true },
];

const GRUPOS: CamposDeGrupo<FootingScheduleRow> = {
  tipo: (r) => [r.typeId, r.typeName],
  nivel: (r) => [r.levelId, r.levelName],
};

type Sort = Ordem<keyof FootingScheduleRow & string>;

const compare = (a: FootingScheduleRow, b: FootingScheduleRow, s: Sort, lang: Lang): number => {
  const x = a[s.key];
  const y = b[s.key];
  const r = typeof x === 'number' && typeof y === 'number' ? x - y : cmpTexto(String(x ?? ''), String(y ?? ''), lang);
  return r * s.dir;
};

/** O CSV sai com as mesmas colunas, na mesma ordem da tela. */
export const chavesCsv = (): string[] => COLS.map((c) => c.key);

export function FootingScheduleDialog(): ReactElement {
  const p = useProject();
  const lang = useI18n((s) => s.lang);
  const t = dictOf(lang);
  const units = useUnits();
  const schedule = useMemo(() => buildFootingSchedule(p), [p]);
  const tb = useEstadoTabela<keyof FootingScheduleRow & string>('footings', { niveis: p.levels.map((l) => l.id), tipos: schedule.rows.map((r) => r.typeId), ordenaveis: COLS.filter((c) => c.sortable !== false).map((c) => c.key), grupos: GRUPOS });
  const { levelId, setLevelId, typeId, setTypeId, sort, ocultas } = tb;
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
  const grupos = useGrupos(visible, tb.agrupar, GRUPOS, p, lang);
  const tipos = footingTypeMap(p);
  const algumBloco = schedule.rows.some((r) => tipos[r.typeId]?.shape === 'blocoEstaca');
  const todosBlocos = schedule.rows.length > 0 && schedule.rows.every((r) => tipos[r.typeId]?.shape === 'blocoEstaca');
  const titulo = todosBlocos ? t.sched_title_bloco : algumBloco ? t.sched_title_bloco_sapata : t.sched_title_footing;

  const colunas = useMemo(() => colunasDaTela(COLS, units, t, ''), [units, t]);
  const visiveis = colunasVisiveis(colunas, ocultas);

  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });

  const exportCsv = async (): Promise<void> => {
    const base = p.name.trim() || t.scx_csv_default_project;
    const status = await saveText(`${base}-${t.scx_csv_file_footing}.csv`, csvDaTabela({ linhas: visible, gerar: (l) => footingScheduleToCsv(l, sumFootingRows(l), units, lang), chaves: chavesCsv, ocultas, grupos, rotuloSubtotal: (nome) => translate(lang, 'tab31_subtotal', { nome }) }));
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
        <AgruparPor campos={GRUPOS} valor={tb.agrupar} onChange={tb.setAgrupar} />
        <ControlesColunas colunas={colunas} tabela={tb} />
      </div>

      {visible.length === 0 ? (
        schedule.rows.length === 0 ? <Vazio>{t.sched_empty_footing}</Vazio> : <Dica>{t.sched_none_footing}</Dica>
      ) : (
        <>
          <TabelaElementos colunas={visiveis} linhas={visible} grupos={grupos} chave={(r) => r.footingId} alvos={(r) => [r.footingId]} sort={sort} onSort={(k) => tb.ordenarPor(k as keyof FootingScheduleRow & string)} />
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
