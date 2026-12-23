import type { ReactElement } from 'react';
import {
  GRID_CELL_SIZE_MM,
  GRID_MAX_COLS,
  GRID_MAX_ROWS,
  STAMP_ALIGNS,
  cellsInRange,
  customFieldKey,
  gridCellAt,
  isCustomFieldKey,
  mergeGridCells,
  setGridCell,
  setGridShape,
  splitGridCells,
  type GridRange,
  type ProjectStampField,
  type StampFieldRef,
  type StampGridCell,
  type StampGridEl,
  type StampTextAlign,
} from '@hestia/model';
import { stampFieldLabel } from '@hestia/render';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, type OpcaoSeletor } from '../kit/index.ts';
import { NewStampField } from './StampFields.tsx';

interface Props {
  grid: StampGridEl;
  /** Faixa de células selecionada (já expandida), ou null. */
  range: GridRange | null;
  fieldOptions: readonly OpcaoSeletor[];
  fields: readonly ProjectStampField[];
  onChange: (next: StampGridEl) => void;
  onRange: (range: GridRange) => void;
}

/** Painel do quadro selecionado: linhas, colunas e o conteúdo das células. */
export function StampGridPanel({ grid, range, fieldOptions, fields, onChange, onRange }: Props): ReactElement {
  const { t, lang } = useT();
  const inRange = range ? cellsInRange(grid, range) : [];
  const single: StampGridCell | null = range && inRange.length === 1 ? gridCellAt(grid, range.r0, range.c0) : null;
  const merged = inRange.some((c) => (c.rs ?? 1) > 1 || (c.cs ?? 1) > 1);
  const id = single ? `${grid.id}-${single.r}-${single.c}` : grid.id;

  /** Aplica a mesma mudança a todas as células selecionadas; chave undefined volta ao padrão. */
  const patch = (change: Partial<StampGridCell>): void => {
    onChange(inRange.reduce((g, cell) => {
      const next = { ...cell, ...change };
      for (const k of Object.keys(change) as (keyof StampGridCell)[]) if (change[k] === undefined) delete next[k];
      return setGridCell(g, next);
    }, grid));
  };
  const content = !single ? '' : single.field !== undefined ? 'field' : single.text ? 'text' : 'empty';
  const setContent = (v: string): void => {
    if (v === 'field') patch({ field: single?.field ?? 'project', text: undefined });
    else if (v === 'text') patch({ text: single?.text || t('carimbo_text_default'), field: undefined, label: undefined });
    else patch({ text: undefined, field: undefined, label: undefined });
  };
  const fieldName = (k: StampFieldRef): string => stampFieldLabel(k, lang, fields) || t('carimbo_field_missing');
  const options = single?.field !== undefined && isCustomFieldKey(single.field) && !fieldOptions.some((o) => o.valor === single.field)
    ? [...fieldOptions, { valor: single.field, rotulo: t('carimbo_field_missing') }]
    : fieldOptions;

  return (
    <>
      <Secao titulo={t('carimbo_grid')}>
        <LinhaCampo rotulo={t('carimbo_rows')} id="pe-rows">
          <CampoNumero id="pe-rows" value={grid.rows.length} decimals={0} min={1} max={GRID_MAX_ROWS} onCommit={(v) => onChange(setGridShape(grid, v, grid.cols.length))} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('carimbo_cols')} id="pe-cols">
          <CampoNumero id="pe-cols" value={grid.cols.length} decimals={0} min={1} max={GRID_MAX_COLS} onCommit={(v) => onChange(setGridShape(grid, grid.rows.length, v))} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('carimbo_grid_line')} id="pe-gwd">
          <CampoNumero id="pe-gwd" value={grid.widthMm} decimals={2} unit="mm" min={0} onCommit={(v) => onChange({ ...grid, widthMm: v })} /> {/* units-ok: medida do carimbo em mm de papel */}
        </LinhaCampo>
      </Secao>
      {range ? (
        <Secao titulo={single ? `${t('carimbo_cell')} ${single.r + 1} × ${single.c + 1}` : t('carimbo_cells_n', { n: inRange.length })}>
          {single ? (
            <LinhaCampo rotulo={t('carimbo_content')} id="pe-content">
              <Lista id="pe-content" value={content} opcoes={[{ valor: 'empty', rotulo: t('carimbo_content_empty') }, { valor: 'text', rotulo: t('carimbo_content_text') }, { valor: 'field', rotulo: t('carimbo_content_field') }]} onChange={setContent} />
            </LinhaCampo>
          ) : null}
          {single && content === 'text' ? (
            <LinhaCampo rotulo={t('prn29_text')} id="pe-cell-text">
              <CampoTexto key={id} id="pe-cell-text" value={single.text ?? ''} onCommit={(v) => patch({ text: v || undefined })} />
            </LinhaCampo>
          ) : null}
          {single && single.field !== undefined ? (
            <>
              <LinhaCampo rotulo={t('prn29_field')} id="pe-cell-field">
                <Lista id="pe-cell-field" value={single.field} opcoes={options} onChange={(v) => patch({ field: v as StampFieldRef })} />
              </LinhaCampo>
              <NewStampField key={id} idPrefix="pe-cell" onCreated={(fid) => patch({ field: customFieldKey(fid), text: undefined })} />
              <LinhaCampo rotulo={t('prn29_field_label')} id="pe-cell-label">
                <CampoTexto key={`${id}-${single.field}`} id="pe-cell-label" value={single.label ?? ''} placeholder={single.label === '' ? '' : fieldName(single.field)} onCommit={(v) => patch({ label: v === '' ? undefined : v })} />
              </LinhaCampo>
              <div className="km-row">
                <Alternar id="pe-cell-nolabel" checked={single.label === ''} onChange={(v) => patch({ label: v ? '' : undefined })}>{t('prn29_value_only')}</Alternar>
              </div>
            </>
          ) : null}
          <LinhaCampo rotulo={t('prn29_align')} id="pe-cell-align">
            <Lista id="pe-cell-align" value={inRange[0]?.align ?? 'left'} opcoes={STAMP_ALIGNS.map((a) => ({ valor: a, rotulo: t(`prn29_align_${a}` as const) }))} onChange={(v) => patch({ align: v === 'left' ? undefined : (v as StampTextAlign) })} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('prn29_text_size')} id="pe-cell-size">
            <CampoNumero key={id} id="pe-cell-size" value={inRange[0]?.sizeMm ?? GRID_CELL_SIZE_MM} decimals={2} unit="mm" min={0.5} onCommit={(v) => patch({ sizeMm: v })} /> {/* units-ok: medida do carimbo em mm de papel */}
          </LinhaCampo>
          <div className="km-row">
            <Botao variante="small" disabled={inRange.length < 2} onClick={() => { onChange(mergeGridCells(grid, range)); onRange(range); }}>{t('carimbo_merge')}</Botao>
            <Botao variante="small" disabled={!merged} onClick={() => onChange(splitGridCells(grid, range))}>{t('carimbo_split')}</Botao>
            <Botao variante="small" disabled={!inRange.some((c) => c.field !== undefined || c.text)} onClick={() => patch({ text: undefined, field: undefined, label: undefined })}>{t('carimbo_clear')}</Botao>
          </div>
        </Secao>
      ) : null}
      <Dica>{t('carimbo_cell_hint')}</Dica>
    </>
  );
}
