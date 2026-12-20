import type { ReactElement } from 'react';
import {
  DEFAULT_DISCIPLINE,
  SECTION_LABEL_OFFSET_MM,
  SECTION_MIN_LENGTH,
  disciplinasDoProjeto,
  rotuloDaDisciplina,
  removeLastSectionJog,
  isColumn,
  sectionInvertPatch,
  sectionMarkLookOf,
  sectionPathPoints,
  setSectionSegmentLength,
  simplifySectionVertices,
  type SectionMarkLineStyle,
  type SectionMarkPlacement,
  type SectionMarkStyle,
  type SectionRole,
  type SectionView,
} from '@hestia/model';
import { elevationBackToAutoCommand } from '../editor/elevations.ts';
import { editor } from '../editor/controller.ts';
import { useUi } from '../editor/state.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { Botao, Lista, ListaSuspensa } from './kit/index.ts';
import { Check, Group, NumField, Row, TextField } from './fields.tsx';

const optional = (text: string): string | undefined => text.trim() || undefined;

const SECTION_ROLE_KEY: Record<SectionRole, keyof Dict> = {
  north: 'prb_role_north',
  south: 'prb_role_south',
  east: 'prb_role_east',
  west: 'prb_role_west',
};

/** Vista selecionada (uma só), ou null. A seleção de vistas usa o mesmo `Id[]` dos elementos. */
export function selectedView(p: { views: SectionView[] }, ids: string[]): SectionView | null {
  if (ids.length !== 1) return null;
  return p.views.find((v) => v.id === ids[0]) ?? null;
}

/** Propriedades de uma marca de corte/elevação: identidade, geometria, aparência e associação com paredes. */
export function SectionViewProps({ view }: { view: SectionView }): ReactElement {
  const { t, lang } = useT();
  const update = (patch: Partial<Omit<SectionView, 'id'>>): void => {
    const err = editor.updateView(view.id, patch);
    if (err) useUi.setState({ status: err });
  };
  const setMark = (patch: Partial<SectionMarkStyle>): void => update({ mark: { ...view.mark, ...patch } });
  const kind = view.kind === 'elevation' ? t('prb_view_elevation') : view.kind === 'columnSection' ? t('prb_view_column_section') : t('prb_view_section');
  const colunas = Object.values(editor.project.elements).filter(isColumn);
  const lineStyle: SectionMarkLineStyle = view.mark?.lineStyle ?? (view.kind === 'elevation' ? 'continuous' : 'dash-dot');
  const placement: SectionMarkPlacement = view.mark?.placement ?? (view.kind === 'elevation' ? 'middle' : 'both');
  const offset = view.mark?.labelOffsetMm ?? SECTION_LABEL_OFFSET_MM;
  const refs = view.refs?.a || view.refs?.b;
  // Trechos da linha (início → vértices → fim), cada um com o comprimento editável no painel.
  const pontos = sectionPathPoints(view.a, view.b, view.vertices);
  const trechos = pontos.slice(1).map((q, i) => Math.hypot(q.x - pontos[i]!.x, q.y - pontos[i]!.y));
  // Comprimento digitado de um trecho: o trecho muda e o resto da linha acompanha; um passo de desfazer.
  const editSegment = (i: number, len: number): void => {
    const r = setSectionSegmentLength(view.a, view.b, view.vertices, i, len);
    if (!r) return;
    const vertices = simplifySectionVertices(r.a, r.b, r.vertices);
    update({ a: r.a, b: r.b, vertices: vertices.length > 0 ? vertices : undefined, refs: r.movedB && view.refs ? { ...view.refs, b: undefined } : view.refs });
  };
  const setA = (x: number, y: number): void => {
    const a = { x, y };
    const next = simplifySectionVertices(a, view.b, view.vertices);
    update({ a, ...(view.vertices ? { vertices: next.length > 0 ? next : undefined } : {}), refs: view.refs ? { ...view.refs, a: undefined } : undefined });
  };
  const setB = (x: number, y: number): void => {
    const b = { x, y };
    const next = simplifySectionVertices(view.a, b, view.vertices);
    update({ b, ...(view.vertices ? { vertices: next.length > 0 ? next : undefined } : {}), refs: view.refs ? { ...view.refs, b: undefined } : undefined });
  };
  // Disciplina da vista (como a planta de disciplina): ausente = predefinida, sem mudar arquivo antigo.
  const disciplina = view.discipline ?? DEFAULT_DISCIPLINE;
  const opcoesDeDisciplina = disciplinasDoProjeto(editor.project).map((d) => ({ valor: d.id, rotulo: rotuloDaDisciplina(editor.project, lang, d.id) }));
  const parent = view.dependentOf ? editor.project.views.find((v) => v.id === view.dependentOf) : undefined;

  return (
    <>
      <Group title={t('prb_pgrp_identity')}>
        <Row label={t('prb_fld_type')}><span className="val">{kind}</span></Row>
        {parent ? <Row label={t('prb_fld_dependent_of')}><span className="val">{parent.name}</span></Row> : null}
        <Row label={t('prd_fld_discipline')} htmlFor="sv-discipline">
          <ListaSuspensa
            id="sv-discipline"
            value={disciplina}
            ariaLabel={t('prd_fld_discipline')}
            opcoes={opcoesDeDisciplina}
            onChange={(v) => update({ discipline: v })}
          />
        </Row>
        {view.discipline !== undefined ? (
          <div className="prow">
            <span />
            <Botao variante="small" onClick={() => update({ discipline: undefined })}>{t('prd_btn_restore_discipline')}</Botao>
          </div>
        ) : null}
        {view.kind === 'elevation' && view.role ? <Row label={t('prb_fld_role')}><span className="val">{t(SECTION_ROLE_KEY[view.role])}</span></Row> : null}
        {view.kind === 'elevation' && view.role ? (
          <Row label={t('prb_fld_elevation_mode')}>
            <span className="val">{view.auto ? t('prb_val_elevation_auto') : t('prb_val_elevation_manual')}</span>
            {!view.auto && elevationBackToAutoCommand(editor.project, view.id) ? (
              <button className="btn" type="button" onClick={() => { editor.backToAutoElevation(view.id); }}>{t('prb_btn_back_to_auto')}</button>
            ) : null}
          </Row>
        ) : null}
        {view.kind === 'elevation' ? (
          <Row label={t('prb_fld_auto_elevations')} htmlFor="sv-auto-elev">
            <Check id="sv-auto-elev" checked={editor.project.settings.autoElevations !== false} onChange={(v) => editor.store.exec({ type: 'setSettings', patch: { autoElevations: v } })} />
          </Row>
        ) : null}
        <Row label={t('prb_fld_name')} htmlFor="sv-name">
          <TextField id="sv-name" value={view.name} onCommit={(v) => update({ name: v.trim() })} />
        </Row>
        <Row label={t('prb_fld_number')} htmlFor="sv-number">
          <TextField id="sv-number" value={view.number ?? ''} placeholder={t('prb_ph_example_a')} onCommit={(v) => update({ number: optional(v) })} />
        </Row>
        <Row label={t('prb_fld_title')} htmlFor="sv-title">
          <TextField id="sv-title" value={view.title ?? ''} placeholder={t('prb_ph_title_on_sheet')} onCommit={(v) => update({ title: optional(v) })} />
        </Row>
        <Row label={t('prb_fld_label')} htmlFor="sv-label">
          <TextField id="sv-label" value={view.label ?? ''} placeholder={t('prb_ph_mark_text')} onCommit={(v) => update({ label: optional(v) })} />
        </Row>
      </Group>

      {parent ? null : (
        <Group title={t('prb_pgrp_geometry')}>
          {view.kind === 'columnSection' ? (
            <>
              <Row label={t('str_fld_linked_column')} htmlFor="sv-column">
                <ListaSuspensa
                  id="sv-column"
                  value={view.columnId ?? ''}
                  ariaLabel={t('str_fld_linked_column')}
                  opcoes={colunas.map((c) => ({ valor: c.id, rotulo: c.mark || c.id }))}
                  onChange={(v) => update({ columnId: v })}
                />
              </Row>
            </>
          ) : (
            <>
              <Row label={t('prb_fld_depth')} htmlFor="sv-depth">
                <NumField id="sv-depth" value={view.depth} min={0.01} quantity="length" onCommit={(v) => update({ depth: v })} />
              </Row>
              {view.vertices && view.vertices.length > 0 ? (
                <Row label={t('prb_fld_segments')}>
                  <span className="val">{view.vertices.length + 1}</span>
                  <Botao variante="small" onClick={() => { const next = simplifySectionVertices(view.a, view.b, removeLastSectionJog(view.vertices)); update({ vertices: next.length > 0 ? next : undefined }); }}>{t('prb_btn_remove_jog')}</Botao>
                </Row>
              ) : null}
              {trechos.map((len, i) => (
                <Row key={i} label={`${t('prb_fld_segment')} ${i + 1}`} htmlFor={`sv-seg-${i}`}>
                  <NumField id={`sv-seg-${i}`} value={len} min={SECTION_MIN_LENGTH} quantity="length" onCommit={(v) => editSegment(i, v)} />
                </Row>
              ))}
              <Row label={t('prb_fld_start_x')} htmlFor="sv-ax">
                <NumField id="sv-ax" value={view.a.x} quantity="length" onCommit={(v) => setA(v, view.a.y)} />
              </Row>
              <Row label={t('prb_fld_start_y')} htmlFor="sv-ay">
                <NumField id="sv-ay" value={view.a.y} quantity="length" onCommit={(v) => setA(view.a.x, v)} />
              </Row>
              <Row label={t('prb_fld_end_x')} htmlFor="sv-bx">
                <NumField id="sv-bx" value={view.b.x} quantity="length" onCommit={(v) => setB(v, view.b.y)} />
              </Row>
              <Row label={t('prb_fld_end_y')} htmlFor="sv-by">
                <NumField id="sv-by" value={view.b.y} quantity="length" onCommit={(v) => setB(view.b.x, v)} />
              </Row>
              <Row label={t('prb_fld_direction')}>
                <button className="btn" type="button" onClick={() => update(sectionInvertPatch(view))}>{t('prb_btn_invert_direction')}</button>
              </Row>
            </>
          )}
        </Group>
      )}

      <Group title={t('prb_pgrp_mark')}>
        <Row label={t('prb_fld_visible')} htmlFor="sv-visible">
          <Check id="sv-visible" checked={view.mark?.visible !== false} onChange={(v) => setMark({ visible: v })} />
        </Row>
        <Row label={t('prb_fld_arrows')} htmlFor="sv-arrows">
          <Check id="sv-arrows" checked={view.mark?.showArrow !== false} onChange={(v) => setMark({ showArrow: v })} />
        </Row>
        <Row label={t('prb_fld_label_on_mark')} htmlFor="sv-showlabel">
          <Check id="sv-showlabel" checked={view.mark?.showLabel !== false} onChange={(v) => setMark({ showLabel: v })} />
        </Row>
        <Row label={t('prb_fld_position')} htmlFor="sv-placement">
          <Lista
            id="sv-placement"
            value={placement}
            ariaLabel={t('prb_fld_position')}
            opcoes={[
              { valor: 'both', rotulo: t('prb_opt_both_ends') },
              { valor: 'start', rotulo: t('prb_opt_start_only') },
              { valor: 'end', rotulo: t('prb_opt_end_only') },
              { valor: 'middle', rotulo: t('prb_opt_middle') },
            ]}
            onChange={(v) => setMark({ placement: v as SectionMarkPlacement })}
          />
        </Row>
        <Row label={t('prb_fld_line_style')} htmlFor="sv-linestyle">
          <Lista
            id="sv-linestyle"
            value={lineStyle}
            ariaLabel={t('prb_fld_line_style')}
            opcoes={[
              { valor: 'dash-dot', rotulo: t('prb_opt_dash_dot') },
              { valor: 'continuous', rotulo: t('prb_opt_continuous') },
              { valor: 'dashed', rotulo: t('prb_opt_dashed') },
            ]}
            onChange={(v) => setMark({ lineStyle: v as SectionMarkLineStyle })}
          />
        </Row>
        <Row label={t('prb_fld_arrow_mm')} htmlFor="sv-arrow">
          <NumField id="sv-arrow" value={sectionMarkLookOf(view.kind, view.mark).arrowMm / 1000} min={0.0005} max={0.02} quantity="smallLength" onCommit={(v) => setMark({ arrowMm: v * 1000 })} />
        </Row>
        <Row label={t('prb_fld_text_mm')} htmlFor="sv-text">
          <NumField id="sv-text" value={sectionMarkLookOf(view.kind, view.mark).textMm / 1000} min={0.001} max={0.02} quantity="smallLength" onCommit={(v) => setMark({ textMm: v * 1000 })} />
        </Row>
        <Row label={t('prb_fld_offset_x')} htmlFor="sv-offx">
          <NumField id="sv-offx" value={offset.x / 1000} quantity="smallLength" onCommit={(v) => setMark({ labelOffsetMm: { ...offset, x: v * 1000 } })} />
        </Row>
        <Row label={t('prb_fld_offset_y')} htmlFor="sv-offy">
          <NumField id="sv-offy" value={offset.y / 1000} quantity="smallLength" onCommit={(v) => setMark({ labelOffsetMm: { ...offset, y: v * 1000 } })} />
        </Row>
      </Group>

      <Group title={t('prb_pgrp_association')}>
        <Row label={t('prb_fld_end_a')}><span className="val">{view.refs?.a ? t('prb_opt_attached_to_wall') : t('ramp_shape_free')}</span></Row>
        <Row label={t('prb_fld_end_b')}><span className="val">{view.refs?.b ? t('prb_opt_attached_to_wall') : t('ramp_shape_free')}</span></Row>
        {refs ? (
          <Row label={t('prb_fld_references')}>
            <button className="btn" type="button" onClick={() => update({ refs: undefined })}>{t('prb_btn_detach_refs')}</button>
          </Row>
        ) : null}
      </Group>
    </>
  );
}
