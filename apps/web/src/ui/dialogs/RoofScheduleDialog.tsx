import { useMemo, useState, type ReactElement } from 'react';
import { buildRoofSchedule, filterRoofRows, roofScheduleToCsv, ROOF_SHAPE_LABEL, sumRoofRows, type RoofScheduleRow } from '@hestia/engine';
import { formatQuantity, type RoofShape } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { cmpTexto, resolveText, t as translate, useI18n, dictOf, I18N, type Lang, type TextLike } from '../../editor/i18n.ts';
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

type Col = DefColuna<RoofScheduleRow>;

const COLS: Col[] = [
  { key: 'mark', labelKey: 'col_mark' },
  { key: 'typeName', labelKey: 'col_type' },
  { key: 'typeCode', labelKey: 'col_code' },
  { key: 'levelName', labelKey: 'col_level' },
  { key: 'shapeLabel', labelKey: 'col_shape' },
  { key: 'slopePercent', labelKey: 'col_slope', decimals: 1, quantity: 'slope', factor: 0.01 },
  { key: 'planArea', labelKey: 'col_plan_area', decimals: 2, quantity: 'area', somavel: true },
  { key: 'faceArea', labelKey: 'col_real_area', decimals: 2, quantity: 'area', somavel: true },
  { key: 'ridgeLength', labelKey: 'col_ridge', decimals: 2, quantity: 'length', somavel: true },
  { key: 'eaveLength', labelKey: 'col_eave', decimals: 2, quantity: 'length', somavel: true },
  { key: 'volume', labelKey: 'col_volume', decimals: 3, quantity: 'volume', somavel: true },
];

const GRUPOS: CamposDeGrupo<RoofScheduleRow> = {
  tipo: (r) => [r.typeId, r.typeName],
  nivel: (r) => [r.levelId, r.levelName],
};

type Sort = Ordem<keyof RoofScheduleRow & string>;

const compare = (a: RoofScheduleRow, b: RoofScheduleRow, s: Sort, lang: Lang, label?: (r: RoofScheduleRow) => string): number => {
  const x = label ? label(a) : a[s.key];
  const y = label ? label(b) : b[s.key];
  const r = typeof x === 'number' && typeof y === 'number' ? x - y : cmpTexto(String(x ?? ''), String(y ?? ''), lang);
  return r * s.dir;
};

/** Ordem das colunas no CSV de telhados; empena acompanha o beiral e as arestas acompanham a inclinação. */
export const chavesCsv = (): string[] => ['mark', 'typeName', 'typeCode', 'levelName', 'shapeLabel', 'slopePercent', 'planArea', 'faceArea', 'volume', 'ridgeLength', 'eaveLength', 'eaveLength#empena', 'slopePercent#arestas'];

const SHAPES = Object.keys(ROOF_SHAPE_LABEL) as RoofShape[];

/** Tabela de telhados com ordenação, filtros por nível, tipo e forma, totais e exportação CSV (padrão da tabela de lajes). */
export function RoofScheduleDialog(): ReactElement {
  const p = useProject();
  const lang = useI18n((s) => s.lang);
  const t = dictOf(lang);
  const units = useUnits();
  /** Nome da forma no idioma ativo (o rótulo do engine é só PT). */
  const shapeName = (s: RoofShape): string => t[`roof_shape_${s}` as keyof typeof I18N.pt];
  const schedule = useMemo(() => buildRoofSchedule(p), [p]);
  const tb = useEstadoTabela<keyof RoofScheduleRow & string>('roofs', { niveis: p.levels.map((l) => l.id), tipos: schedule.rows.map((r) => r.typeId), ordenaveis: COLS.filter((c) => c.sortable !== false).map((c) => c.key), grupos: GRUPOS });
  const { levelId, setLevelId, typeId, setTypeId, sort, ocultas } = tb;
  const shape = (SHAPES as readonly string[]).includes(tb.extra('forma')) ? (tb.extra('forma') as RoofShape) : '';
  const [msg, setMsg] = useState<TextLike>('');

  const types = useMemo(() => {
    const byId = new Map(schedule.rows.map((r) => [r.typeId, r.typeName] as const));
    return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => cmpTexto(a.name, b.name, lang));
  }, [schedule, lang]);

  const visible = useMemo(() => {
    const list = filterRoofRows(schedule.rows, { levelId: levelId || undefined, typeId: typeId || undefined, shape: shape || undefined });
    // A coluna Forma guarda o rótulo PT no engine: ordena pelo nome já traduzido.
    const shapeOf = dictOf(lang);
    const sortLabel = sort?.key === 'shapeLabel' ? (r: RoofScheduleRow) => shapeOf[`roof_shape_${r.shape}` as keyof typeof I18N.pt] : undefined;
    return sort ? [...list].sort((a, b) => compare(a, b, sort, lang, sortLabel)) : list;
  }, [schedule, levelId, typeId, shape, sort, lang]);

  const totals = useMemo(() => sumRoofRows(visible), [visible]);
  const grupos = useGrupos(visible, tb.agrupar, GRUPOS, p, lang);

  const colunas = useMemo(() => colunasDaTela(COLS, units, t, '—'), [units, t]);
  const visiveis = colunasVisiveis(colunas, ocultas);

  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });

  const exportCsv = async (): Promise<void> => {
    const base = p.name.trim() || t.scx_csv_default_project;
    // i18n: passar `lang` e o nome da forma quando o engine aceitar (cabeçalho, célula e separador decimal do CSV).
    const status = await saveText(`${base}-${t.scx_csv_file_roof}.csv`, csvDaTabela({ linhas: visible, gerar: (l) => roofScheduleToCsv(l, sumRoofRows(l), units, lang), chaves: chavesCsv, ocultas, grupos, rotuloSubtotal: (nome) => translate(lang, 'tab31_subtotal', { nome }) }));
    setMsg(status);
    useUi.setState({ status });
  };

  return (
    <Dialog
      title={t.sched_title_roof}
      sub={translate(lang, schedule.rows.length === 1 ? 'scx_sub_roof_one' : 'scx_sub_roof_many', { shown: visible.length, total: schedule.rows.length })}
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
        <label htmlFor="rsc-level">{t.col_level}</label>
        <Lista id="rsc-level" value={levelId} opcoes={[{ valor: '', rotulo: t.sched_all_levels }, ...p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))]} onChange={setLevelId} />
        <label htmlFor="rsc-type">{t.col_type}</label>
        <Lista id="rsc-type" value={typeId} opcoes={[{ valor: '', rotulo: t.sched_all_types }, ...types.map((tp) => ({ valor: tp.id, rotulo: tp.name }))]} onChange={setTypeId} />
        <label htmlFor="rsc-shape">{t.col_shape}</label>
        <Lista id="rsc-shape" value={shape} opcoes={[{ valor: '', rotulo: t.sched_all_shapes }, ...SHAPES.map((s) => ({ valor: s, rotulo: shapeName(s) }))]} onChange={(v) => tb.setExtra('forma', v)} />
        <AgruparPor campos={GRUPOS} valor={tb.agrupar} onChange={tb.setAgrupar} />
        <ControlesColunas colunas={colunas} tabela={tb} />
      </div>

      {visible.length === 0 ? (
        schedule.rows.length === 0 ? <Vazio>{t.sched_empty_roof}</Vazio> : <Dica>{t.sched_none_roof}</Dica>
      ) : (
        <>
          <TabelaElementos colunas={visiveis} linhas={visible} grupos={grupos} chave={(r) => r.roofId} alvos={(r) => [r.roofId]} sort={sort} onSort={(k) => tb.ordenarPor(k as keyof RoofScheduleRow & string)} />
          <div className="total">
            <span>{totals.count} {totals.count === 1 ? t.sched_noun_roof_one : t.sched_noun_roof}</span>
            <span>{t.sched_total_plan_area} {formatQuantity(units, 'area', totals.planArea, { decimals: 2 })}</span>
            <span>{t.sched_total_face_area} {formatQuantity(units, 'area', totals.faceArea, { decimals: 2 })}</span>
            <span>{t.sched_total_ridge} {formatQuantity(units, 'length', totals.ridgeLength, { decimals: 2 })}</span>
            <span>{t.sched_total_eave} {formatQuantity(units, 'length', totals.eaveLength, { decimals: 2 })}</span>
            <span>{t.sched_total_volume} {formatQuantity(units, 'volume', totals.volume, { decimals: 3 })}</span>
          </div>
        </>
      )}
    </Dialog>
  );
}
