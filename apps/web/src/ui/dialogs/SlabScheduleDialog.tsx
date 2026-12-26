import { useMemo, useState, type ReactElement } from 'react';
import { formatQuantity } from '@hestia/model';
import { buildSlabSchedule, filterSlabRows, slabScheduleToCsv, sumSlabRows, type SlabScheduleRow } from '@hestia/engine';
import { useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { cmpTexto, resolveText, t as translate, useI18n, dictOf, type Lang, type TextLike } from '../../editor/i18n.ts';
import { saveText } from '../../editor/saveText.ts';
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
import { useUnits } from '../useUnits.ts';

type Col = DefColuna<SlabScheduleRow>;

const COLS: Col[] = [
  { key: 'mark', labelKey: 'col_mark' },
  { key: 'typeName', labelKey: 'col_type' },
  { key: 'typeCode', labelKey: 'col_code' },
  { key: 'levelName', labelKey: 'col_level' },
  { key: 'planArea', labelKey: 'col_plan_area', decimals: 2, quantity: 'area', somavel: true },
  { key: 'faceArea', labelKey: 'col_real_area', decimals: 2, quantity: 'area', somavel: true },
  { key: 'slopePercent', labelKey: 'col_slope', decimals: 1, quantity: 'slope', factor: 0.01 },
  { key: 'perimeter', labelKey: 'col_perimeter', decimals: 2, quantity: 'length', somavel: true },
  { key: 'thickness', labelKey: 'col_thickness', decimals: 3, quantity: 'smallLength' },
  { key: 'volume', labelKey: 'col_volume', decimals: 3, quantity: 'volume', somavel: true },
  { key: 'heightOffset', labelKey: 'col_offset', decimals: 3, quantity: 'length' },
];

const GRUPOS: CamposDeGrupo<SlabScheduleRow> = {
  tipo: (r) => [r.typeId, r.typeName],
  nivel: (r) => [r.levelId, r.levelName],
};

type Sort = Ordem<keyof SlabScheduleRow & string>;

const compare = (a: SlabScheduleRow, b: SlabScheduleRow, s: Sort, lang: Lang): number => {
  const x = a[s.key];
  const y = b[s.key];
  const r = typeof x === 'number' && typeof y === 'number' ? x - y : cmpTexto(String(x), String(y), lang);
  return r * s.dir;
};

/** Ordem das colunas no CSV de lajes (a inclinação vem depois do volume). */
export const chavesCsv = (): string[] => ['mark', 'typeName', 'typeCode', 'levelName', 'planArea', 'faceArea', 'perimeter', 'thickness', 'volume', 'slopePercent', 'heightOffset'];

/** Tabela de lajes com ordenação, filtros por nível e tipo, totais e exportação CSV (padrão da tabela de pisos). */
export function SlabScheduleDialog(): ReactElement {
  const p = useProject();
  const lang = useI18n((s) => s.lang);
  const t = dictOf(lang);
  const units = useUnits();
  const schedule = useMemo(() => buildSlabSchedule(p), [p]);
  const tb = useEstadoTabela<keyof SlabScheduleRow & string>('slabs', { niveis: p.levels.map((l) => l.id), tipos: schedule.rows.map((r) => r.typeId), ordenaveis: COLS.filter((c) => c.sortable !== false).map((c) => c.key), grupos: GRUPOS });
  const { levelId, setLevelId, typeId, setTypeId, sort, ocultas } = tb;
  const [msg, setMsg] = useState<TextLike>('');

  const types = useMemo(() => {
    const byId = new Map(schedule.rows.map((r) => [r.typeId, r.typeName] as const));
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => cmpTexto(a.name, b.name, lang));
  }, [schedule, lang]);

  const visible = useMemo(() => {
    const list = filterSlabRows(schedule.rows, { levelId: levelId || undefined, typeId: typeId || undefined });
    return sort ? [...list].sort((a, b) => compare(a, b, sort, lang)) : list;
  }, [schedule, levelId, typeId, sort, lang]);

  const totals = useMemo(() => sumSlabRows(visible), [visible]);
  const grupos = useGrupos(visible, tb.agrupar, GRUPOS, p, lang);

  const colunas = useMemo(() => colunasDaTela(COLS, units, t, ''), [units, t]);
  const visiveis = colunasVisiveis(colunas, ocultas);

  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });

  const exportCsv = async (): Promise<void> => {
    const base = p.name.trim() || t.scx_csv_default_project;
    // i18n: passar `lang` quando o engine aceitar (cabeçalho e separador decimal do CSV).
    const status = await saveText(`${base}-${t.scx_csv_file_slab}.csv`, csvDaTabela({ linhas: visible, gerar: (l) => slabScheduleToCsv(l, sumSlabRows(l), units, lang), chaves: chavesCsv, ocultas, grupos, rotuloSubtotal: (nome) => translate(lang, 'tab31_subtotal', { nome }) }));
    setMsg(status);
    useUi.setState({ status });
  };

  return (
    <Dialog
      title={t.sched_title_slab}
      sub={translate(lang, schedule.rows.length === 1 ? 'scx_sub_slab_one' : 'scx_sub_slab_many', { shown: visible.length, total: schedule.rows.length })}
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
        <label htmlFor="ssc-level">{t.col_level}</label>
        <Lista id="ssc-level" value={levelId} opcoes={[{ valor: '', rotulo: t.sched_all_levels }, ...p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))]} onChange={setLevelId} />
        <label htmlFor="ssc-type">{t.col_type}</label>
        <Lista id="ssc-type" value={typeId} opcoes={[{ valor: '', rotulo: t.sched_all_types }, ...types.map((tp) => ({ valor: tp.id, rotulo: tp.name }))]} onChange={setTypeId} />
        <AgruparPor campos={GRUPOS} valor={tb.agrupar} onChange={tb.setAgrupar} />
        <ControlesColunas colunas={colunas} tabela={tb} />
      </div>

      {visible.length === 0 ? (
        schedule.rows.length === 0 ? <Vazio>{t.sched_empty_slab}</Vazio> : <Dica>{t.sched_none_slab}</Dica>
      ) : (
        <>
          <TabelaElementos colunas={visiveis} linhas={visible} grupos={grupos} chave={(r) => r.slabId} alvos={(r) => [r.slabId]} sort={sort} onSort={(k) => tb.ordenarPor(k as keyof SlabScheduleRow & string)} />
          <div className="total">
            <span>{totals.count} {totals.count === 1 ? t.sched_noun_slab_one : t.sched_noun_slab}</span>
            <span>{t.sched_total_plan_area} {formatQuantity(units, 'area', totals.planArea, { decimals: 2 })}</span>
            <span>{t.sched_total_face_area} {formatQuantity(units, 'area', totals.faceArea, { decimals: 2 })}</span>
            <span>{t.sched_total_perimeter} {formatQuantity(units, 'length', totals.perimeter, { decimals: 2 })}</span>
            <span>{t.sched_total_volume} {formatQuantity(units, 'volume', totals.volume, { decimals: 3 })}</span>
          </div>
        </>
      )}
    </Dialog>
  );
}
