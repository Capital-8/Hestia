import { useState, type ReactElement } from 'react';
import { PARTIAL_STRUCTURES, PLAN_VISUAL_STYLES, VISUAL_STYLES, disciplinasDoProjeto, planGraphicsOf, sectionGraphicsOf, ventoDoProjeto, type DetailLevel, type Discipline, type Id, type VentoCena, type View3DSettings, type ViewGraphics } from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { editPlanGraphics, editSectionGraphics, editView3dAtual, restorePlanGraphicsDefault, restoreSectionGraphicsDefault, restoreView3DDefaultAtual, type LevelGraphicsPatch, type SectionGraphicsPatch, type View3DPatch } from '../editor/graphicsActions.ts';
import { rotuloDaDisciplina } from '../editor/planViewActions.ts';
import { planDialogTarget } from '../editor/viewIdentity.ts';
import { useUi } from '../editor/state.ts';
import { view3dSettingsOf } from '../editor/vista3dSalva.ts';
import { CaixaCorteProps } from './CaixaCorteProps.tsx';
import { Check, Group, NumField, Row } from './fields.tsx';
import { Alternar, LinhaCampo, Lista, Segmentado } from './kit/index.ts';
import { categoriesInGroups, categoryLabel, detailLabel, partialLabel, PLAN_SCALES, visualStyleLabel } from './graphicsLabels.ts';
import { VIEW3D_DEFAULT_BACKGROUND } from './view3dColor.ts';

/** Ordem dos níveis de detalhe na lista (do automático ao fino). */
const DETAILS: readonly (DetailLevel | 'byScale')[] = ['byScale', 'coarse', 'medium', 'fine'];

/**
 * Gráficos da planta do nível (decisão 0015 §3): escala, detalhe, estilo visual e exibição parcial. Recusas aparecem aqui.
 * `planViewId` (decisão 0060): a planta de disciplina ativa; ausente = a planta padrão do nível (grava em `Level.graphics`).
 */
export function LevelGraphicsGroup({ levelId, planViewId }: { levelId: Id; planViewId?: Id }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const target = { levelId, planId: planViewId };
  const g = planGraphicsOf(p, levelId, planViewId);
  const [error, setError] = useState<string | null>(null);
  const edit = (patch: LevelGraphicsPatch): void => setError(editPlanGraphics(editor.store, target, patch).error);
  const hidden = categoriesInGroups().filter((c) => !g.overrides[c].visible);
  const isPreset = PLAN_SCALES.includes(g.scale);
  const opcoesEscala = [
    ...(isPreset ? [] : [{ valor: '', rotulo: t('prd_opt_other_scale') }]),
    ...PLAN_SCALES.map((n) => ({ valor: String(n), rotulo: `1:${n}` })),
  ];
  const opcoesDetalhe = DETAILS.map((k) => ({ valor: k, rotulo: detailLabel(k, lang) }));
  const opcoesEstilo = PLAN_VISUAL_STYLES.map((k) => ({ valor: k, rotulo: visualStyleLabel(k, lang) }));
  const opcoesParcial = PARTIAL_STRUCTURES.map((k) => ({ valor: k, rotulo: partialLabel(k, lang) }));
  return (
    <Group title={t('prd_pgrp_view_graphics')} open={false}>
      <Row label={t('scale')} htmlFor="lg-scale">
        <span className="prow-par">
          <Lista id="lg-scale" value={isPreset ? String(g.scale) : ''} opcoes={opcoesEscala} onChange={(v) => v && edit({ scale: Number(v) })} ariaLabel={t('prd_aria_plan_scale')} />
          <span className="val soft">1:</span>
          <NumField id="lg-scale-free" value={g.scale} decimals={0} min={1} width={64} onCommit={(v) => edit({ scale: v })} />
        </span>
      </Row>
      <Row label={t('prd_fld_detail')} htmlFor="lg-detail">
        <Lista id="lg-detail" value={g.detail} opcoes={opcoesDetalhe} onChange={(v) => edit({ detail: v as ViewGraphics['detail'] })} />
      </Row>
      <Row label={t('prd_fld_visual_style')} htmlFor="lg-style">
        <Lista id="lg-style" value={g.style} opcoes={opcoesEstilo} onChange={(v) => edit({ style: v as ViewGraphics['style'] })} />
      </Row>
      <Row label={t('prd_fld_partial_structure')} htmlFor="lg-partial">
        <Lista id="lg-partial" value={g.partialStructure} opcoes={opcoesParcial} onChange={(v) => edit({ partialStructure: v as ViewGraphics['partialStructure'] })} />
      </Row>
      <Row label={t('prd_fld_thin_lines_screen')}><Check id="lg-thin" checked={g.thinLines === true} onChange={(x) => edit({ thinLines: x })} /></Row>
      <Row label={t('arm_prop_chamadas')}><Check id="lg-arm-calls" checked={g.showArmaduraChamadas !== false} onChange={(x) => edit({ showArmaduraChamadas: x })} /></Row>
      <Row label={t('prd_fld_elevation_lines')}><Check id="lg-elev-lines" checked={g.elevationLines !== false} onChange={(x) => edit({ elevationLines: x })} /></Row>
      <Row label={t('prd_fld_plates_plan')}>
        <Segmentado
          ariaLabel={t('prd_fld_plates_plan')}
          value={g.modoPlaca ?? 'deitada'}
          opcoes={[
            { valor: 'deitada', rotulo: t('prd_opt_plates_flat') },
            { valor: 'codigo', rotulo: t('prd_opt_plates_code') },
          ]}
          onChange={(v) => edit({ modoPlaca: v as 'deitada' | 'codigo' })}
        />
      </Row>
      <div className="hint">{t('prd_msg_plot_keeps_line_weights')}</div>
      {error && <div className="vr-error" role="alert">{error}</div>}
      <div className="prow"><span /><button className="btn small" onClick={() => useUi.setState({ dialog: 'graphicsVisibility', dialogArg: planDialogTarget(levelId, planViewId) })}>{t('prd_btn_visibility_graphics')}</button></div>
      <div className="prow"><span /><button className="btn small" onClick={() => setError(restorePlanGraphicsDefault(editor.store, target).error)}>{t('prd_btn_restore_default')}</button></div>
      {hidden.length > 0 ? (
        <div className="hint">{t('prd_msg_hidden_in_view', { list: hidden.map((c) => categoryLabel(c, lang).toLowerCase()).join(', ') })}</div>
      ) : null}
    </Group>
  );
}

/** Gráficos do corte/elevação (decisão 0015 §3): os mesmos controles da planta, guardados no projeto. */
export function SectionGraphicsGroup(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const g = sectionGraphicsOf(p);
  const [error, setError] = useState<string | null>(null);
  const edit = (patch: SectionGraphicsPatch): void => setError(editSectionGraphics(editor.store, patch).error);
  const hidden = categoriesInGroups().filter((c) => !g.overrides[c].visible);
  const isPreset = PLAN_SCALES.includes(g.scale);
  const opcoesEscala = [
    ...(isPreset ? [] : [{ valor: '', rotulo: t('prd_opt_other_scale') }]),
    ...PLAN_SCALES.map((n) => ({ valor: String(n), rotulo: `1:${n}` })),
  ];
  const opcoesDetalhe = DETAILS.map((k) => ({ valor: k, rotulo: detailLabel(k, lang) }));
  const opcoesEstilo = PLAN_VISUAL_STYLES.map((k) => ({ valor: k, rotulo: visualStyleLabel(k, lang) }));
  const opcoesParcial = PARTIAL_STRUCTURES.map((k) => ({ valor: k, rotulo: partialLabel(k, lang) }));
  return (
    <Group title={t('prd_pgrp_view_graphics')} open={false}>
      <Row label={t('scale')} htmlFor="sg-scale">
        <span className="prow-par">
          <Lista id="sg-scale" value={isPreset ? String(g.scale) : ''} opcoes={opcoesEscala} onChange={(v) => v && edit({ scale: Number(v) })} ariaLabel={t('prd_aria_section_scale')} />
          <span className="val soft">1:</span>
          <NumField id="sg-scale-free" value={g.scale} decimals={0} min={1} width={64} onCommit={(v) => edit({ scale: v })} />
        </span>
      </Row>
      <Row label={t('prd_fld_detail')} htmlFor="sg-detail">
        <Lista id="sg-detail" value={g.detail} opcoes={opcoesDetalhe} onChange={(v) => edit({ detail: v as ViewGraphics['detail'] })} />
      </Row>
      <Row label={t('prd_fld_visual_style')} htmlFor="sg-style">
        <Lista id="sg-style" value={g.style} opcoes={opcoesEstilo} onChange={(v) => edit({ style: v as ViewGraphics['style'] })} />
      </Row>
      <Row label={t('prd_fld_partial_structure')} htmlFor="sg-partial">
        <Lista id="sg-partial" value={g.partialStructure} opcoes={opcoesParcial} onChange={(v) => edit({ partialStructure: v as ViewGraphics['partialStructure'] })} />
      </Row>
      <Row label={t('prd_fld_thin_lines_screen')}><Check id="sg-thin" checked={g.thinLines === true} onChange={(x) => edit({ thinLines: x })} /></Row>
      <Row label={t('arm_prop_chamadas')}><Check id="sg-arm-calls" checked={g.showArmaduraChamadas !== false} onChange={(x) => edit({ showArmaduraChamadas: x })} /></Row>
      <div className="hint">{t('prd_msg_plot_keeps_line_weights')}</div>
      {error && <div className="vr-error" role="alert">{error}</div>}
      <div className="prow"><span /><button className="btn small" onClick={() => useUi.setState({ dialog: 'graphicsVisibility', dialogArg: 'section' })}>{t('prd_btn_visibility_graphics')}</button></div>
      <div className="prow"><span /><button className="btn small" onClick={() => setError(restoreSectionGraphicsDefault(editor.store).error)}>{t('prd_btn_restore_default')}</button></div>
      {hidden.length > 0 ? (
        <div className="hint">{t('prd_msg_hidden_in_view', { list: hidden.map((c) => categoryLabel(c, lang).toLowerCase()).join(', ') })}</div>
      ) : null}
    </Group>
  );
}

/** Cor de fundo do 3D: campo de cor que grava ao sair (cada escolha de cor seria um passo de desfazer). */
function BackgroundField({ value, onCommit }: { value: string; onCommit: (v: string) => void }): ReactElement {
  const { t } = useT();
  const [draft, setDraft] = useState(value);
  return (
    <input
      id="v3-bg"
      type="color"
      className="input"
      value={draft}
      aria-label={t('prd_aria_3d_background')}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
    />
  );
}

/** Gráficos do modelo 3D (decisão 0015 §3): estilo, parcial, sombras, arestas, sol e fundo. Sombras e arestas são da vista. */
export function View3DGroup(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const view3dViewId = useUi((s) => (s.view === '3d' ? (s.view3dViewId ?? null) : null));
  const v = view3dSettingsOf(p, view3dViewId);
  const [error, setError] = useState<string | null>(null);
  const edit = (patch: View3DPatch): void => setError(editView3dAtual(editor.store, view3dViewId, patch).error);
  const hidden = categoriesInGroups().filter((c) => !v.overrides[c].visible);
  const opcoesDisciplina = [
    { valor: '', rotulo: t('prd_discipline_all') },
    ...disciplinasDoProjeto(p).map((d) => ({ valor: d.id, rotulo: rotuloDaDisciplina(p, lang, d.id) })),
  ];
  const opcoesEstilo = VISUAL_STYLES.map((k) => ({ valor: k, rotulo: visualStyleLabel(k, lang) }));
  const opcoesParcial = PARTIAL_STRUCTURES.map((k) => ({ valor: k, rotulo: partialLabel(k, lang) }));
  const vento = ventoDoProjeto(p);
  const setVento = (patch: Partial<VentoCena>): void => {
    editor.store.transaction(t('veg_undo_wind'), () => editor.store.exec({ type: 'setVento', vento: patch }, t('veg_undo_wind')));
  };
  return (
    <Group title={t('prd_pgrp_3d_graphics')}>
      <Row label={t('prd_fld_discipline')} htmlFor="v3-discipline">
        <Lista id="v3-discipline" value={v.discipline ?? ''} opcoes={opcoesDisciplina} onChange={(x) => edit({ discipline: x ? (x as Discipline) : undefined })} />
      </Row>
      <div className="prow"><span /><button className="chiplink" disabled={v.discipline === undefined} onClick={() => edit({ discipline: undefined })}>{t('prd_btn_restore_discipline')}</button></div>
      <Row label={t('prd_fld_visual_style')} htmlFor="v3-style">
        <Lista id="v3-style" value={v.style} opcoes={opcoesEstilo} onChange={(x) => edit({ style: x as View3DSettings['style'] })} />
      </Row>
      <Row label={t('prd_fld_partial_display')} htmlFor="v3-partial">
        <Lista id="v3-partial" value={v.partialStructure} opcoes={opcoesParcial} onChange={(x) => edit({ partialStructure: x as View3DSettings['partialStructure'] })} />
      </Row>
      <Row label={t('prd_fld_shadows')}><Check id="v3-shadows" checked={v.shadows} onChange={(x) => edit({ shadows: x })} /></Row>
      <Row label={t('prd_fld_edges')}><Check id="v3-edges" checked={v.edges} onChange={(x) => edit({ edges: x })} /></Row>
      <Row label={t('prd_fld_show_levels')}><Check id="v3-levels" checked={v.showLevels !== false} onChange={(x) => edit({ showLevels: x })} /></Row>
      <CaixaCorteProps viewId={view3dViewId} />
      <Row label={t('prd_fld_sun_azimuth')} htmlFor="v3-az"><NumField id="v3-az" value={(v.sunAzimuth * Math.PI) / 180} quantity="angle" min={0} max={2 * Math.PI} onCommit={(x) => edit({ sunAzimuth: (x * 180) / Math.PI })} /></Row>
      <Row label={t('prd_fld_sun_elevation')} htmlFor="v3-el"><NumField id="v3-el" value={(v.sunElevation * Math.PI) / 180} quantity="angle" min={0} max={Math.PI / 2} onCommit={(x) => edit({ sunElevation: (x * 180) / Math.PI })} /></Row>
      <Row label={t('prd_fld_background')}>
        <span className="numwrap">
          <Check id="v3-bg-theme" checked={v.background === null} onChange={(x) => edit({ background: x ? null : VIEW3D_DEFAULT_BACKGROUND })}>{t('prd_opt_theme_default')}</Check>
          {v.background !== null && <BackgroundField key={v.background} value={v.background} onCommit={(x) => edit({ background: x })} />}
        </span>
      </Row>
      <LinhaCampo rotulo={t('veg_wind_section')} id="v3-veg-wind-live">
        <Alternar
          id="v3-veg-wind-live"
          checked={vento.previaAoVivo}
          onChange={(v) => setVento({ previaAoVivo: v })}
        >
          {t('veg_wind_live_preview')}
        </Alternar>
      </LinhaCampo>
      {error && <div className="vr-error" role="alert">{error}</div>}
      <div className="prow"><span /><button className="btn small" onClick={() => useUi.setState({ dialog: 'graphicsVisibility', dialogArg: '3d' })}>{t('prd_btn_visibility_graphics')}</button></div>
      <div className="prow"><span /><button className="btn small" onClick={() => setError(restoreView3DDefaultAtual(editor.store, view3dViewId).error)}>{t('prd_btn_restore_default')}</button></div>
      {hidden.length > 0 ? (
        <div className="hint">{t('prd_msg_hidden_in_3d', { list: hidden.map((c) => categoryLabel(c, lang).toLowerCase()).join(', ') })}</div>
      ) : null}
    </Group>
  );
}
