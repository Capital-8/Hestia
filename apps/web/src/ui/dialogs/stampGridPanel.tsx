import { useEffect, useRef, type ReactElement } from 'react';
import {
  GRID_CELL_SIZE_MM,
  GRID_MAX_COLS,
  GRID_MAX_ROWS,
  STAMP_ALIGNS,
  cellsInRange,
  customFieldKey,
  gridCellAt,
  isCustomFieldKey,
  patchGridCells,
  setGridCount,
  type GridRange,
  type ProjectStampField,
  type StampFieldRef,
  type StampGridCell,
  type StampGridEl,
  type StampTextAlign,
} from '@hestia/model';
import { stampFieldLabel } from '@hestia/render';
import { useT } from '../../editor/i18n.ts';
import type { GridAction } from '../../editor/stampCellActions.ts';
import { CELL_FILL_COLOR, CELL_TEXT_COLOR } from '../../editor/stampFieldDrop.ts';
import { Alternar, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, type OpcaoSeletor } from '../kit/index.ts';
import { NewStampField } from './StampFields.tsx';

interface Props {
  grid: StampGridEl;
  /** Faixa de células selecionada (já expandida), ou null. */
  range: GridRange | null;
  actions: readonly GridAction[];
  fieldOptions: readonly OpcaoSeletor[];
  fields: readonly ProjectStampField[];
  onChange: (next: StampGridEl) => void;
  onAction: (action: GridAction) => void;
}

type Content = 'empty' | 'text' | 'field' | NonNullable<StampGridCell['special']>;

/** Cor da célula: grava quando o seletor fecha (não a cada movimento dentro dele). */
function ColorField({ id, value, fallback, onCommit }: { id: string; value: string | undefined; fallback: string; onCommit: (v: string) => void }): ReactElement {
  const ref = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = (): void => commit.current(el.value);
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, []);
  useEffect(() => {
    if (ref.current) ref.current.value = value ?? fallback;
  }, [value, fallback]);
  return <input ref={ref} id={id} type="color" className="pr29-color" defaultValue={value ?? fallback} />;
}

/** Painel do quadro: ações visíveis, conteúdo e formatação das células selecionadas. */
export function StampGridPanel({ grid, range, actions, fieldOptions, fields, onChange, onAction }: Props): ReactElement {
  const { t, lang } = useT();
  const inRange = range ? cellsInRange(grid, range) : [];
  const single: StampGridCell | null = range && inRange.length === 1 ? gridCellAt(grid, range.r0, range.c0) : null;
  const head = inRange[0];
  const id = single ? `${grid.id}-${single.r}-${single.c}` : grid.id;

  const patch = (change: Partial<StampGridCell>): void => {
    if (range) onChange(patchGridCells(grid, range, change));
  };
  const content: Content = !single ? 'empty' : single.special ?? (single.field !== undefined ? 'field' : single.text ? 'text' : 'empty');
  const setContent = (v: string): void => {
    const none = { text: undefined, field: undefined, label: undefined, special: undefined };
    if (v === 'field') patch({ ...none, field: single?.field ?? 'project', label: single?.label });
    else if (v === 'text') patch({ ...none, text: single?.text || t('carimbo_text_default') });
    else if (v === 'empty') patch(none);
    else patch({ ...none, special: v as NonNullable<StampGridCell['special']> });
  };
  const fieldName = (k: StampFieldRef): string => stampFieldLabel(k, lang, fields) || t('carimbo_field_missing');
  const options = single?.field !== undefined && isCustomFieldKey(single.field) && !fieldOptions.some((o) => o.valor === single.field)
    ? [...fieldOptions, { valor: single.field, rotulo: t('carimbo_field_missing') }]
    : fieldOptions;
  const contents: OpcaoSeletor[] = [
    { valor: 'empty', rotulo: t('carimbo_content_empty') },
    { valor: 'text', rotulo: t('carimbo_content_text') },
    { valor: 'field', rotulo: t('carimbo_content_field') },
    ...(['logo', 'signature', 'revisions'] as const).map((s) => ({ valor: s, rotulo: t(`se31_special_${s}` as const) })),
  ];

  return (
    <>
      {range ? (
        <Secao titulo={single ? `${t('carimbo_cell')} ${single.r + 1} × ${single.c + 1}` : t('carimbo_cells_n', { n: inRange.length })}>
          {single ? (
            <LinhaCampo rotulo={t('carimbo_content')} id="pe-content">
              <Lista id="pe-content" value={content} opcoes={contents} onChange={setContent} />
            </LinhaCampo>
          ) : null}
          {single && content === 'text' ? (
            <LinhaCampo rotulo={t('prn29_text')} id="pe-cell-text">
              <CampoTexto key={id} id="pe-cell-text" value={single.text ?? ''} onCommit={(v) => patch({ text: v || undefined })} />
            </LinhaCampo>
          ) : null}
          {single && content === 'field' && single.field !== undefined ? (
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
          <div className="km-row">
            <Alternar id="pe-cell-bold" checked={inRange.every((c) => c.bold)} mixed={inRange.some((c) => c.bold) && !inRange.every((c) => c.bold)} onChange={(v) => patch({ bold: v || undefined })}>{t('se31_bold')}</Alternar>
          </div>
          <LinhaCampo rotulo={t('prn29_align')} id="pe-cell-align">
            <Lista id="pe-cell-align" value={head?.align ?? 'left'} opcoes={STAMP_ALIGNS.map((a) => ({ valor: a, rotulo: t(`prn29_align_${a}` as const) }))} onChange={(v) => patch({ align: v === 'left' ? undefined : (v as StampTextAlign) })} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('prn29_text_size')} id="pe-cell-size">
            <CampoNumero key={id} id="pe-cell-size" value={head?.sizeMm ?? GRID_CELL_SIZE_MM} decimals={2} unit="mm" min={0.5} onCommit={(v) => patch({ sizeMm: v })} /> {/* units-ok: medida do carimbo em mm de papel */}
          </LinhaCampo>
          <LinhaCampo rotulo={t('se31_color')} id="pe-cell-color">
            <ColorField id="pe-cell-color" value={head?.color} fallback={CELL_TEXT_COLOR} onCommit={(v) => patch({ color: v })} />
            <Botao variante="small" aria-label={t('se31_default_color')} title={t('se31_default_color')} disabled={!inRange.some((c) => c.color)} onClick={() => patch({ color: undefined })}>×</Botao>
          </LinhaCampo>
          <LinhaCampo rotulo={t('se31_fill')} id="pe-cell-fill">
            <ColorField id="pe-cell-fill" value={head?.fill} fallback={CELL_FILL_COLOR} onCommit={(v) => patch({ fill: v })} />
            <Botao variante="small" aria-label={t('se31_no_fill')} title={t('se31_no_fill')} disabled={!inRange.some((c) => c.fill)} onClick={() => patch({ fill: undefined })}>×</Botao>
          </LinhaCampo>
          <div className="km-row">
            <Botao variante="small" disabled={!inRange.some((c) => c.field !== undefined || c.text || c.special)} onClick={() => patch({ text: undefined, field: undefined, label: undefined, special: undefined })}>{t('carimbo_clear')}</Botao>
          </div>
        </Secao>
      ) : null}
      {actions.length > 0 ? (
        <Secao titulo={t('se31_actions')}>
          {([['row', 'carimbo_rows'], ['col', 'carimbo_cols'], ['cells', 'se31_cells']] as const).map(([group, title]) => (
            <div key={group} role="group" aria-label={t(title)}>
              <h4 className="pr29-group">{t(title)}</h4>
              <div className="pr29-actions">
                {actions.filter((a) => a.group === group).map((a) => (
                  <Botao key={a.key} variante="small" data-action={a.key} disabled={a.disabled} onClick={() => onAction(a)}>{t(a.label)}</Botao>
                ))}
              </div>
            </div>
          ))}
        </Secao>
      ) : null}
      <Secao titulo={t('carimbo_grid')}>
        <LinhaCampo rotulo={t('carimbo_rows')} id="pe-rows">
          <CampoNumero id="pe-rows" value={grid.rows.length} decimals={0} min={1} max={GRID_MAX_ROWS} onCommit={(v) => onChange(setGridCount(grid, v, grid.cols.length))} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('carimbo_cols')} id="pe-cols">
          <CampoNumero id="pe-cols" value={grid.cols.length} decimals={0} min={1} max={GRID_MAX_COLS} onCommit={(v) => onChange(setGridCount(grid, grid.rows.length, v))} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('carimbo_grid_line')} id="pe-gwd">
          <CampoNumero id="pe-gwd" value={grid.widthMm} decimals={2} unit="mm" min={0} onCommit={(v) => onChange({ ...grid, widthMm: v })} /> {/* units-ok: medida do carimbo em mm de papel */}
        </LinhaCampo>
      </Secao>
      <Dica>{t('carimbo_cell_hint')}</Dica>
    </>
  );
}
