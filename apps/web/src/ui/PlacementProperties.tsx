import type { ReactElement } from 'react';
import { wallModeOf, wallModePatch, type WallMode } from './wallModes.ts';
import { LINE_STYLE_FINA, areaPlanOf, DEFAULT_FOOTING_TYPES, isOpeningDimRef, isWallDimRef, type LocationLine } from '@hestia/model';
import { gravarFormaUltima } from '../editor/formaUltima.ts';
import { DEFAULT_RAMP_OPTIONS, effectiveWallBaseLevel, roofAutoOffset, stairTypeForShape, temVigasNoNivel, type ToolId } from '@hestia/tools';
import { editor, useProject } from '../editor/controller.ts';
import { clearDimOverride, setDimOverride, useUi } from '../editor/state.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { Check, Group, NumField, Row, TextField } from './fields.tsx';
import { Lista, ListaSuspensa } from './kit/index.ts';
import { ROOM_DEFAULT_COLOR } from './roomColor.ts';
import { LineLengthField } from './LineStyleFields.tsx';
import { FootingEccentricityRows, StructuralAnchorCard, footingPresetOffset, matchingFootingPreset } from './footingEccentricity.tsx';
import { useFormat } from './useUnits.ts';
import { OPENING_OPTIONS, WALL_OPTIONS, sessionChoice } from './dialogs/dimensionSettingsModel.ts';
import { RampLevelsFields, rampLevelsValue } from './RampLevelsFields.tsx';
import { abrirCaixaDeTexto } from './dialogs/TextDialog.tsx';
import { stairRunFields, stairShapeOptions } from './stairRunFields.ts';
import { VegetacaoColocarProps } from './vegetacao/VegetacaoColocarProps.tsx';
import { TuboProperties } from './TuboProperties.tsx';
import { BandejaProperties } from './BandejaProperties.tsx';
import { PecaLinhaProperties } from './PecaLinhaProperties.tsx';
import { GradeAmbienteProperties } from './GradeAmbienteProperties.tsx';
import { ProfundidadeVistaCampo } from './ProfundidadeVistaCampo.tsx';
import { avisoLimiteInclinacao, grauDeRad, radDeGrau, TILT_MAX_RAD } from '../editor/wallTiltActions.ts';

const PLACE_TOOLS = new Set<ToolId>(['wall', 'door', 'window', 'floor', 'slab', 'slope', 'ceiling', 'roof', 'roofextrusion', 'stair', 'stairrun', 'ramp', 'railing', 'brise', 'room', 'roomsep', 'dimension', 'text', 'spotElevation', 'spotCoordinate', 'revisionCloud', 'northArrow', 'tag', 'detailLine', 'section', 'column', 'beam', 'footing', 'pile', 'tubo', 'duto', 'eletroduto', 'bandeja', 'pecaLinha', 'gradeAmbiente', 'planta', 'pincel', 'trepadeira']);

/** Linha de localização da parede: mesma lista de `LOCATION_LABEL`, traduzida pelo dicionário. */
const LOCATION_KEY: Record<LocationLine, keyof Dict> = {
  wallCenter: 'pra_loc_wall_center',
  coreCenter: 'pra_loc_core_center',
  finishExterior: 'pra_loc_finish_exterior',
  finishInterior: 'pra_loc_finish_interior',
  coreExterior: 'pra_loc_core_exterior',
  coreInterior: 'pra_loc_core_interior',
};

export function hasPlacementProperties(tool: ToolId): boolean {
  return PLACE_TOOLS.has(tool);
}

/** Configurações de colocação ligadas ao mesmo ToolOptions que as ferramentas leem ao criar cada elemento. */
export function PlacementProperties({ tool }: { tool: ToolId }): ReactElement {
  const p = useProject();
  const format = useFormat();
  const { t } = useT();
  const levelId = useUi((s) => s.levelId);
  const planKind = useUi((s) => s.planKind);
  const areaPlanId = useUi((s) => s.areaPlanId);
  const areaPlan = planKind === 'area' && areaPlanId ? areaPlanOf(p, areaPlanId) : undefined;
  // Na planta de área, as anotações ficam na vista; a frase abaixo já reflete o destino real.
  const targetName = areaPlan
    ? t('pra_msg_area_plan_target', { name: areaPlan.name })
    : t('pra_msg_active_level_target', { name: p.levels.find((l) => l.id === levelId)?.name ?? t('pra_msg_current_level') });
  const o = useUi((s) => s.options);
  const dimOverrides = useUi((s) => s.dimOverrides);
  // Restrição superior só oferece níveis acima da base efetiva (nível da planta + deslocamento da base).
  // Restrição da base: a escolhida aqui (vale na planta e no 3D) ou, sem escolha, o nível do plano de trabalho.
  const view3d = useUi((s) => s.view === '3d');
  const nivelPlano = view3d && o.plano3d?.modo === 'outroNivel' && o.plano3d.nivelId ? o.plano3d.nivelId : levelId;
  const nivelBase = effectiveWallBaseLevel(o, p, nivelPlano);
  const baseElevation = (p.levels.find((l) => l.id === nivelBase)?.elevation ?? 0) + (o.wallBaseOffset ?? 0);
  const levelsAboveBase = p.levels.filter((l) => l.elevation > baseElevation + 1e-9);
  const currentTop = o.wallTopLevelId ? p.levels.find((l) => l.id === o.wallTopLevelId) : undefined;
  const topOptions = currentTop && !levelsAboveBase.some((l) => l.id === currentTop.id) ? [currentTop, ...levelsAboveBase] : levelsAboveBase;
  const topBelowBase = (l: { elevation: number }): boolean => l.elevation <= baseElevation + 0.01;
  // Troca rápida das cotas: vale só para a sessão ('' volta ao padrão do projeto).
  const chooseDim = (key: string, v: string): void => (isWallDimRef(v) || isOpeningDimRef(v) ? setDimOverride(key, v) : clearDimOverride(key));
  const set = (patch: Partial<typeof o>): void => useUi.setState((s) => ({ options: { ...s.options, ...patch } }));
  const setStairRun = (patch: Partial<NonNullable<typeof o.stairRun>>): void => set({ stairRun: { ...(o.stairRun ?? { shape: 'straight', width: 1.2, turn: 'left' }), ...patch } });
  const setStair = (patch: Partial<NonNullable<typeof o.stair>>): void => set({ stair: { ...(o.stair ?? {}), ...patch } });
  const setRamp = (patch: Partial<NonNullable<typeof o.ramp>>): void => set({ ramp: { ...(o.ramp ?? DEFAULT_RAMP_OPTIONS), ...patch } });

  return (
    <>
      {(tool === 'planta' || tool === 'pincel' || tool === 'trepadeira') && <VegetacaoColocarProps tool={tool} />}
      {tool === 'tubo' && <TuboProperties />}
      {tool === 'duto' && <TuboProperties duto />}
      {tool === 'eletroduto' && <TuboProperties eletrico />}
      {tool === 'bandeja' && <BandejaProperties />}
      {tool === 'pecaLinha' && <PecaLinhaProperties />}
      {tool === 'gradeAmbiente' && <GradeAmbienteProperties />}
      {(tool === 'tubo' || tool === 'duto' || tool === 'eletroduto' || tool === 'ligar' || tool === 'pecaLinha' || tool === 'component') && <ProfundidadeVistaCampo />}
      {tool === 'wall' && (
        <Group title={t('pra_pgrp_placement_wall')}>
          <Row label={t('pra_fld_form')} htmlFor="place-wall-shape"><Lista id="place-wall-shape" ariaLabel={t('pra_fld_form')} value={wallModeOf(o)} onChange={(v) => set(wallModePatch(v as WallMode))} opcoes={[{ valor: 'line', rotulo: t('pra_opt_line') }, { valor: 'arc', rotulo: t('pra_opt_arc_3_points') }, { valor: 'arcCenter', rotulo: t('pro_pm_shape_arc_center') }, { valor: 'arcTangent', rotulo: t('pro_pm_shape_arc_tangent') }, { valor: 'rect', rotulo: t('pra_opt_rectangle') }, { valor: 'polygonIn', rotulo: t('pro_shape_poly_in') }, { valor: 'polygonOut', rotulo: t('pro_shape_poly_out') }, { valor: 'circle', rotulo: t('pro_shape_circle') }, { valor: 'ellipse', rotulo: t('pro_shape_ellipse') }, { valor: 'spline', rotulo: t('pro_shape_spline') }]} /></Row>
          {wallModeOf(o) === 'polygonIn' || wallModeOf(o) === 'polygonOut' ? <Row label={t('pro_poly_sides')} htmlFor="place-wall-sides"><NumField id="place-wall-sides" value={o.wallPolygonSides ?? 6} decimals={0} min={3} max={64} onCommit={(v) => set({ wallPolygonSides: Math.min(64, Math.max(3, Math.round(v))) })} /></Row> : null}
          {wallModeOf(o) === 'ellipse' || wallModeOf(o) === 'spline' ? <Row label={t('pro_fit_tol')} htmlFor="place-wall-fittol"><NumField id="place-wall-fittol" value={o.wallFitTol ?? 0.005} quantity="smallLength" min={0.001} onCommit={(v) => set({ wallFitTol: Math.min(0.05, Math.max(0.001, v)) })} /></Row> : null}
          <Row label={t('prc_fld_tilt')} htmlFor="place-wall-tilt"><NumField id="place-wall-tilt" value={radDeGrau(o.wallTilt ?? 0)} quantity="angle" min={-TILT_MAX_RAD} max={TILT_MAX_RAD} strictRange onInvalid={avisoLimiteInclinacao} onCommit={(v) => set({ wallTilt: grauDeRad(v) })} /></Row>
          <Row label={t('pra_fld_base_level')}><ListaSuspensa id="place-wall-base-level" ariaLabel={t('pra_fld_base_level')} value={o.wallBaseLevelId ?? ''} opcoes={[{ valor: '', rotulo: `${t('pra_msg_active_level')} (${p.levels.find((l) => l.id === nivelPlano)?.name ?? ''})` }, ...p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))]} onChange={(v) => set({ wallBaseLevelId: v || null })} /></Row>
          <Row label={t('pra_fld_base_offset')} htmlFor="place-wall-base"><NumField id="place-wall-base" value={o.wallBaseOffset ?? 0} quantity="length" onCommit={(v) => set({ wallBaseOffset: v })} /></Row>
          <Row label={t('pra_fld_top_level')} htmlFor="place-wall-top"><Lista id="place-wall-top" ariaLabel={t('pra_fld_top_level')} value={o.wallTopLevelId ?? ''} onChange={(v) => set({ wallTopLevelId: v || null })} opcoes={[{ valor: '', rotulo: t('pra_opt_by_height') }, ...topOptions.map((l) => ({ valor: l.id, rotulo: topBelowBase(l) ? t('prc_opt_up_to_below', { name: l.name }) : t('pra_opt_up_to', { name: l.name }) }))]} /></Row>
          {o.wallTopLevelId ? <Row label={t('pra_fld_top_offset')} htmlFor="place-wall-topoff"><NumField id="place-wall-topoff" value={o.wallTopOffset ?? 0} quantity="length" onCommit={(v) => set({ wallTopOffset: v })} /></Row> : <Row label={t('pra_fld_height')} htmlFor="place-wall-height"><NumField id="place-wall-height" value={o.wallHeight} quantity="length" min={0.1} onCommit={(v) => set({ wallHeight: v })} /></Row>}
          <Row label={t('pra_fld_location_line')} htmlFor="place-wall-location"><Lista id="place-wall-location" ariaLabel={t('pra_fld_location_line')} value={o.locationLine} onChange={(v) => set({ locationLine: v as LocationLine })} opcoes={Object.keys(LOCATION_KEY).map((key) => ({ valor: key, rotulo: t(LOCATION_KEY[key as LocationLine]) }))} /></Row>
          <Row label={t('pra_fld_flip_exterior')}><Check id="place-wall-flipped" checked={o.wallFlipped ?? false} onChange={(v) => set({ wallFlipped: v })} /></Row>
          <Row label={t('pra_fld_chain')}><Check id="place-wall-chain" checked={o.chain} onChange={(v) => set({ chain: v })} /></Row>
        </Group>
      )}
      {(tool === 'door' || tool === 'window') && (
        <Group title={tool === 'door' ? t('pra_pgrp_placement_door') : t('pra_pgrp_placement_window')}>
          <Row label={t('pra_fld_flip_hand')}><Check id="place-open-hand" checked={o.openingFlipHand ?? false} onChange={(v) => set({ openingFlipHand: v })} /></Row>
          <Row label={t('pra_fld_flip_facing')}><Check id="place-open-facing" checked={o.openingFlipFacing ?? false} onChange={(v) => set({ openingFlipFacing: v })} /></Row>
          <Row label={t('pra_fld_facing')} htmlFor="place-open-facing-mode"><Lista id="place-open-facing-mode" ariaLabel={t('pra_fld_facing')} value={o.openingFacingMode ?? 'cursor'} onChange={(v) => set({ openingFacingMode: v as NonNullable<typeof o.openingFacingMode> })} opcoes={[{ valor: 'cursor', rotulo: t('pra_opt_by_cursor') }, { valor: 'fixed', rotulo: t('pra_opt_manual') }]} /></Row>
          <Row label={t('pra_fld_open')} htmlFor="place-open-toward"><Lista id="place-open-toward" ariaLabel={t('pra_fld_open')} value={o.openingToward ?? 'cursor'} onChange={(v) => set({ openingToward: v as NonNullable<typeof o.openingToward> })} opcoes={[{ valor: 'cursor', rotulo: t('pra_opt_toward_cursor') }, { valor: 'away', rotulo: t('pra_opt_away_from_cursor') }]} /></Row>
          <Row label={t('pra_fld_anchor')} htmlFor="place-open-anchor"><Lista id="place-open-anchor" ariaLabel={t('pra_fld_anchor')} value={o.openingAnchor ?? 'center'} onChange={(v) => set({ openingAnchor: v as NonNullable<typeof o.openingAnchor> })} opcoes={[{ valor: 'center', rotulo: t('pra_opt_center') }, { valor: 'hinge', rotulo: t('pra_opt_hinge_jamb') }, { valor: 'latch', rotulo: t('pra_opt_latch_jamb') }]} /></Row>
          <Row label={t('pra_fld_corner_clearance')} htmlFor="place-open-clear"><NumField id="place-open-clear" value={o.openingClear ?? 0.1} quantity="smallLength" min={0} onCommit={(v) => set({ openingClear: v })} /></Row>
          <Row label={t('pra_fld_dim_wall')} htmlFor="place-open-dim-wall"><Lista id="place-open-dim-wall" ariaLabel={t('pra_fld_dim_wall')} value={sessionChoice(dimOverrides, 'opening:wall')} onChange={(v) => chooseDim('opening:wall', v)} opcoes={[{ valor: '', rotulo: t('pra_opt_project_default') }, ...WALL_OPTIONS.map((x) => ({ valor: x.value, rotulo: x.label }))]} /></Row>
          <Row label={t('pra_fld_dim_opening')} htmlFor="place-open-dim-self"><Lista id="place-open-dim-self" ariaLabel={t('pra_fld_dim_opening')} value={sessionChoice(dimOverrides, 'opening:opening')} onChange={(v) => chooseDim('opening:opening', v)} opcoes={[{ valor: '', rotulo: t('pra_opt_project_default') }, ...OPENING_OPTIONS.map((x) => ({ valor: x.value, rotulo: x.label }))]} /></Row>
          <Row label={t('pra_fld_opening_tags')}><Check id="place-open-tags" checked={p.settings.showOpeningTags === true} onChange={(v) => editor.store.exec({ type: 'setSettings', patch: { showOpeningTags: v } })} /></Row>
          <Row label={t('pra_fld_tag_on_place')}><Check id="place-open-tag-place" checked={o.openingTagOnPlace !== false} onChange={(v) => set({ openingTagOnPlace: v })} /></Row>
          <Row label={t('tg_undo_marks')}><Check id="place-open-automarks" checked={p.settings.autoMarks !== false} onChange={(v) => editor.store.exec({ type: 'setSettings', patch: { autoMarks: v } })} /></Row>
          {(() => { const typeId = tool === 'door' ? o.doorTypeId : o.windowTypeId; const type = p.openingTypes[typeId]; return <Row label={t('pra_fld_sill')} htmlFor="place-opening-sill"><NumField id="place-opening-sill" value={o.openingSillOverride ?? type?.sill ?? 0} placeholder={type ? t('pra_ph_sill_from_type', { value: format('length', type.sill) }) : undefined} onCommit={(v) => set({ openingSillOverride: v })} onClear={() => set({ openingSillOverride: null })} quantity="length" min={0} /></Row>; })()}
          <div className="hint">{t('pra_msg_opening_placement_hint')}</div>
        </Group>
      )}
      {tool === 'floor' && (
        <Group title={t('pra_pgrp_placement_floor')}>
          <Row label={t('pra_fld_top_offset')} htmlFor="place-floor-offset"><NumField id="place-floor-offset" value={o.floorOffset} quantity="length" onCommit={(v) => set({ floorOffset: v })} /></Row>
          <Row label={t('pra_fld_pick_walls')}><Check id="place-floor-pick-walls" checked={o.outlinePickWalls === true} onChange={(v) => set({ outlinePickWalls: v })} /></Row>
        </Group>
      )}
      {(tool === 'slab' || tool === 'slope') && (
        <Group title={tool === 'slope' ? t('pra_pgrp_placement_slope') : t('pra_pgrp_placement_slab')}>
          {tool === 'slab' && <>
            <Row label={t('pra_fld_top_offset')} htmlFor="place-slab-offset"><NumField id="place-slab-offset" value={o.slabOffset} quantity="length" onCommit={(v) => set({ slabOffset: v })} /></Row>
            <Row label={t('pra_fld_pick_walls')}><Check id="place-slab-pick-walls" checked={o.outlinePickWalls === true} onChange={(v) => set({ outlinePickWalls: v })} /></Row>
            {(() => {
              const hasBeams = temVigasNoNivel(p, levelId);
              const dividir = hasBeams && o.slabSplitByBeams !== false;
              return (
                <>
                  <Row label={t('pro_slab_split_beams')}><Check id="place-slab-split-beams" checked={dividir} disabled={!hasBeams} onChange={(v) => set({ slabSplitByBeams: v, ...(v ? {} : { slabClickSpan: false }) })} /></Row>
                  <Row label={t('pro_slab_click_span')}><Check id="place-slab-click-span" checked={dividir && o.slabClickSpan === true} disabled={!dividir} onChange={(v) => set({ slabClickSpan: v })} /></Row>
                </>
              );
            })()}
          </>}
          <Row label={t('pra_fld_slope_percent')} htmlFor="place-slab-slope"><NumField id="place-slab-slope" value={o.slabSlopePercent / 100} quantity="slope" onCommit={(v) => set({ slabSlopePercent: v * 100 })} /></Row>
        </Group>
      )}
      {tool === 'ceiling' && (
        <Group title={t('pra_pgrp_placement_ceiling')}>
          <Row label={t('pra_fld_top_elevation')} htmlFor="place-ceiling-offset"><NumField id="place-ceiling-offset" value={o.ceilingOffset ?? 2.6} quantity="length" onCommit={(v) => set({ ceilingOffset: v })} /></Row>
          <Row label={t('pra_fld_pick_walls')}><Check id="place-ceiling-pick-walls" checked={o.outlinePickWalls === true} onChange={(v) => set({ outlinePickWalls: v })} /></Row>
        </Group>
      )}
      {(tool === 'roof' || tool === 'roofextrusion') && (
        <Group title={t('pra_pgrp_placement_roof')}>
          <Row label={t('pra_fld_inclination')} htmlFor="place-roof-slope"><NumField id="place-roof-slope" value={(o.roofSlope ?? 30) / 100} quantity="slope" min={0.001} onCommit={(v) => set({ roofSlope: v * 100 })} /></Row>
          <Row label={t('pra_fld_eave_overhang')} htmlFor="place-roof-overhang"><NumField id="place-roof-overhang" value={o.roofOverhang ?? 0.5} quantity="length" min={0} onCommit={(v) => set({ roofOverhang: v })} /></Row>
          <Row label={t('pra_fld_eave_elevation')} htmlFor="place-roof-offset"><NumField id="place-roof-offset" value={o.roofOffset ?? roofAutoOffset(p, levelId)} quantity="length" onCommit={(v) => set({ roofOffset: v })} /></Row>
          {tool === 'roof' && <Row label={t('pra_fld_pick_walls')}><Check id="place-roof-pick-walls" checked={o.outlinePickWalls === true} onChange={(v) => set({ outlinePickWalls: v })} /></Row>}
          <div className="prow"><span /><button className="btn small" onClick={() => set({ roofOffset: null })}>{t('pra_btn_auto_elevation')}</button></div>
        </Group>
      )}
      {tool === 'stair' && (
        <Group title={t('pra_pgrp_placement_stair')}>
          <Row label={t('pra_fld_top_level_stair')} htmlFor="place-stair-top"><Lista id="place-stair-top" ariaLabel={t('pra_fld_top_level_stair')} value={o.stair?.topLevelId ?? ''} onChange={(v) => setStair({ topLevelId: v || null })} opcoes={[{ valor: '', rotulo: t('pra_opt_level_above') }, ...p.levels.filter((l) => l.id !== levelId).map((l) => ({ valor: l.id, rotulo: t('pra_opt_up_to', { name: l.name }) }))]} /></Row>
          <Row label={t('pra_fld_base_offset')} htmlFor="place-stair-base"><NumField id="place-stair-base" value={o.stair?.baseOffset ?? 0} quantity="length" onCommit={(v) => setStair({ baseOffset: v })} /></Row>
          <Row label={t('pra_fld_top_offset')} htmlFor="place-stair-topoff"><NumField id="place-stair-topoff" value={o.stair?.topOffset ?? 0} quantity="length" onCommit={(v) => setStair({ topOffset: v })} /></Row>
          {!(o.stair?.topLevelId ?? p.levels.some((l) => l.elevation > (p.levels.find((x) => x.id === levelId)?.elevation ?? 0))) && <Row label={t('pra_fld_height')} htmlFor="place-stair-height"><NumField id="place-stair-height" value={o.stair?.height ?? 2.8} quantity="length" min={0.1} onCommit={(v) => setStair({ height: v })} /></Row>}
        </Group>
      )}
      {tool === 'stairrun' && (() => {
        const run = o.stairRun ?? { shape: 'straight' as const, width: 1.2, turn: 'left' as const };
        const fields = stairRunFields(run.shape);
        return (
          <Group title={t('pra_pgrp_placement_stair_run')}>
            <Row label={t('pra_fld_form')} htmlFor="place-run-shape"><Lista id="place-run-shape" ariaLabel={t('pra_fld_form')} value={run.shape} onChange={(v) => { const shape = v as NonNullable<typeof o.stairRun>['shape']; setStairRun({ shape, typeId: stairTypeForShape(p, shape, run.typeId) ?? undefined }); gravarFormaUltima('stairRun', shape); }} opcoes={stairShapeOptions(t('stair_shape_free')).map((s) => ({ valor: s.value, rotulo: s.label }))} /></Row>
            {fields.width && <Row label={t('pra_fld_width')} htmlFor="place-run-width"><NumField id="place-run-width" value={run.width} quantity="length" min={0.4} onCommit={(v) => setStairRun({ width: v })} /></Row>}
            {fields.landing && <Row label={t('pra_fld_landing_depth')} htmlFor="place-run-landing"><NumField id="place-run-landing" value={run.landingDepth ?? null} placeholder={t('pra_ph_width')} quantity="length" min={0.1} onCommit={(v) => setStairRun({ landingDepth: v })} onClear={() => setStairRun({ landingDepth: undefined })} /></Row>}
            {fields.turn && <Row label={t('pra_fld_turn')} htmlFor="place-run-turn"><Lista id="place-run-turn" ariaLabel={t('pra_fld_turn')} value={run.turn} onChange={(v) => setStairRun({ turn: v as 'left' | 'right' })} opcoes={[{ valor: 'left', rotulo: t('pra_opt_left') }, { valor: 'right', rotulo: t('pra_opt_right') }]} /></Row>}
            {/* units-ok: varredura da escada em graus (valor gravado em graus) */}
            {fields.spiral && <><Row label={t('pra_fld_inner_radius')} htmlFor="place-run-inner"><NumField id="place-run-inner" value={run.spiralInner ?? 0.1} quantity="length" min={0.05} onCommit={(v) => setStairRun({ spiralInner: v })} /></Row><Row label={t('pra_fld_outer_radius')} htmlFor="place-run-outer"><NumField id="place-run-outer" value={run.spiralOuter ?? 1} quantity="length" min={0.2} onCommit={(v) => setStairRun({ spiralOuter: v })} /></Row><Row label={t('pra_fld_sweep')} htmlFor="place-run-sweep"><NumField id="place-run-sweep" value={((run.spiralSweep ?? 360) * Math.PI) / 180} quantity="angle" min={(30 * Math.PI) / 180} max={(720 * Math.PI) / 180} onCommit={(v) => setStairRun({ spiralSweep: (v * 180) / Math.PI })} /></Row></>}
          </Group>
        );
      })()}
      {tool === 'ramp' && (
        <Group title={t('pra_pgrp_placement_ramp')}>
          <RampLevelsFields project={p} levelId={levelId} idPrefix="place-ramp" value={rampLevelsValue(o.ramp ?? DEFAULT_RAMP_OPTIONS)} onChange={setRamp} Field={Row} />
        </Group>
      )}
      {tool === 'brise' && (
        <Group title={t('brise_placement')}>
          <Row label={t('brise_target_level')} htmlFor="place-brise-level">
            <span className="val">{p.levels.find((l) => l.id === levelId)?.name ?? t('pra_msg_active_level')}</span>
          </Row>
        </Group>
      )}
      {tool === 'railing' && (
        <Group title={t('gc6b_placement')}>
          <Row label={t('gc6b_target_level')} htmlFor="place-railing-level">
            <span className="val">{p.levels.find((l) => l.id === levelId)?.name ?? t('pra_msg_active_level')}</span>
          </Row>
          <div className="hint">{t('gc6b_cota_relative')}</div>
        </Group>
      )}
      {tool === 'column' && (
        <Group title={t('tool_column')}>
          <Row label={t('str_opt_col_mode')} htmlFor="place-col-mode">
            <Lista id="place-col-mode" ariaLabel={t('str_opt_col_mode')} value={o.columnMode ?? 'vertical'} onChange={(v) => set({ columnMode: v as 'vertical' | 'slanted' })} opcoes={[{ valor: 'vertical', rotulo: t('str_opt_col_vertical') }, { valor: 'slanted', rotulo: t('str_opt_col_slanted') }]} />
          </Row>
          <Row label={t('str_opt_col_height')} htmlFor="place-col-depth-mode">
            <Lista id="place-col-depth-mode" ariaLabel={t('str_opt_col_height')} value={o.columnDepthMode ?? 'height'} onChange={(v) => set({ columnDepthMode: v as 'depth' | 'height' })} opcoes={[{ valor: 'height', rotulo: t('str_opt_col_height') }, { valor: 'depth', rotulo: t('str_opt_col_depth') }]} />
          </Row>
          <Row label={t('pra_fld_base_offset')} htmlFor="place-col-base">
            <NumField id="place-col-base" value={o.columnBaseOffset ?? 0} quantity="length" onCommit={(v) => set({ columnBaseOffset: v })} />
          </Row>
          <Row label={t('pra_fld_top_level')} htmlFor="place-col-top">
            <Lista id="place-col-top" ariaLabel={t('pra_fld_top_level')} value={o.columnTopLevelId ?? ''} onChange={(v) => set({ columnTopLevelId: v || null })} opcoes={[{ valor: '', rotulo: t('pra_opt_by_height') }, ...p.levels.filter((l) => l.id !== levelId).map((l) => ({ valor: l.id, rotulo: t('pra_opt_up_to', { name: l.name }) }))]} />
          </Row>
          {o.columnTopLevelId ? (
            <Row label={t('pra_fld_top_offset')} htmlFor="place-col-topoff">
              <NumField id="place-col-topoff" value={o.columnTopOffset ?? 0} quantity="length" onCommit={(v) => set({ columnTopOffset: v })} />
            </Row>
          ) : (
            <Row label={t('pra_fld_height')} htmlFor="place-col-height">
              <NumField id="place-col-height" value={o.columnHeight ?? 2.8} quantity="length" min={0.1} onCommit={(v) => set({ columnHeight: v })} />
            </Row>
          )}
          <Row label={t('str_fld_rotation')} htmlFor="place-col-rot">
            <NumField id="place-col-rot" value={o.columnRotation ?? 0} quantity="angle" onCommit={(v) => set({ columnRotation: v })} />
          </Row>
          <Row label={t('str_fld_anchor_point')}>
            <StructuralAnchorCard
              kind="column"
              activePreset={o.columnAnchor ?? 'center'}
              onSelect={(preset) => set({ columnAnchor: preset })}
            />
          </Row>
        </Group>
      )}
      {tool === 'beam' && (
        <Group title={t('tool_beam')}>
          <Row label={t('str_fld_justify')} htmlFor="place-beam-just">
            <Lista id="place-beam-just" ariaLabel={t('str_fld_justify')} value={o.beamJustify ?? 'center'} onChange={(v) => set({ beamJustify: v as typeof o.beamJustify })} opcoes={[{ valor: 'center', rotulo: t('str_just_center') }, { valor: 'left', rotulo: t('str_just_left') }, { valor: 'right', rotulo: t('str_just_right') }]} />
          </Row>
          <div className="hint">{t('str_hint_beam_space')}</div>
          <Row label={t('str_fld_z_offset')} htmlFor="place-beam-zoff">
            <NumField id="place-beam-zoff" value={o.beamZOffset ?? 0} quantity="length" onCommit={(v) => set({ beamZOffset: v })} />
          </Row>
          <Row label={t('pra_fld_chain')} htmlFor="place-beam-chain">
            <Check id="place-beam-chain" checked={o.chain} onChange={(v) => set({ chain: v })} />
          </Row>
        </Group>
      )}
      {tool === 'pile' && (
        <Group title={t('str_prop_type_pile')}>
          <Row label={t('str_fld_pile_length')} htmlFor="place-pile-length">
            <NumField id="place-pile-length" value={o.pileLengthM ?? 4} quantity="length" min={0.05} onCommit={(v) => set({ pileLengthM: v })} />
          </Row>
          <Row label={t('str_fld_pile_top_offset')} htmlFor="place-pile-topoff">
            <NumField id="place-pile-topoff" value={o.pileTopOffset ?? 0} quantity="length" onCommit={(v) => set({ pileTopOffset: v })} />
          </Row>
        </Group>
      )}
      {tool === 'footing' && (
        <Group title={t('tool_footing')}>
          <Row label={t('str_opt_foot_mode')} htmlFor="place-ft-mode">
            <Lista id="place-ft-mode" ariaLabel={t('str_opt_foot_mode')} value={o.footingMode ?? 'free'} onChange={(v) => set({ footingMode: v as 'free' | 'atColumns' })} opcoes={[{ valor: 'free', rotulo: t('str_opt_foot_free') }, { valor: 'atColumns', rotulo: t('str_opt_foot_at_cols') }]} />
          </Row>
          <Row label={t('str_fld_height_offset')} htmlFor="place-ft-offset">
            <NumField id="place-ft-offset" value={o.footingHeightOffset ?? 0} quantity="length" onCommit={(v) => set({ footingHeightOffset: v })} />
          </Row>
          <Row label={t('str_fld_rotation')} htmlFor="place-ft-rot">
            <NumField id="place-ft-rot" value={o.footingRotation ?? 0} quantity="angle" onCommit={(v) => set({ footingRotation: v })} />
          </Row>
          <FootingEccentricityRows
            idPrefix="place-ft"
            eccentric={Boolean(o.footingEccentric)}
            ex={o.footingEccentricityX ?? 0}
            ey={o.footingEccentricityY ?? 0}
            activePreset={o.footingEccentric
              ? matchingFootingPreset(
                p,
                o.footingTypeId ?? DEFAULT_FOOTING_TYPES[0]!.id,
                null,
                o.footingRotation ?? 0,
                o.footingEccentricityX ?? 0,
                o.footingEccentricityY ?? 0,
              )
              : 'center'}
            onModeChange={(ecc) => set(ecc ? { footingEccentric: true } : { footingEccentric: false, footingEccentricityX: 0, footingEccentricityY: 0 })}
            onExChange={(v) => set({ footingEccentric: Math.hypot(v, o.footingEccentricityY ?? 0) > 1e-6 || Boolean(o.footingEccentric), footingEccentricityX: v })}
            onEyChange={(v) => set({ footingEccentric: Math.hypot(o.footingEccentricityX ?? 0, v) > 1e-6 || Boolean(o.footingEccentric), footingEccentricityY: v })}
            onPreset={(preset) => {
              const ftId = o.footingTypeId ?? DEFAULT_FOOTING_TYPES[0]!.id;
              const off = footingPresetOffset(p, ftId, null, o.footingRotation ?? 0, preset);
              set({
                footingEccentric: preset !== 'center',
                footingEccentricityX: off.eccentricityX,
                footingEccentricityY: off.eccentricityY,
              });
            }}
          />
        </Group>
      )}
      {tool === 'room' && (
        <Group title={t('pra_pgrp_placement_room')}>
          <Row label={t('pra_fld_level')} htmlFor="place-room-level"><Lista id="place-room-level" ariaLabel={t('pra_fld_level')} value={levelId} onChange={(v) => useUi.setState({ levelId: v, selection: [] })} opcoes={p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))} /></Row>
          <Row label={t('pra_fld_name')} htmlFor="place-room-name"><TextField id="place-room-name" value={o.roomName ?? ''} placeholder={t('pra_opt_automatic')} onCommit={(v) => set({ roomName: v })} /></Row>
          <Row label={t('pra_fld_number')} htmlFor="place-room-number"><TextField id="place-room-number" value={o.roomNumber ?? ''} placeholder={t('pra_opt_automatic')} onCommit={(v) => set({ roomNumber: v })} /></Row>
          <Row label={t('pra_fld_base_offset')} htmlFor="place-room-offset"><NumField id="place-room-offset" value={o.roomHeightOffset ?? 0} quantity="length" onCommit={(v) => set({ roomHeightOffset: v })} /></Row>
          <Row label={t('pra_fld_ceiling_height')} htmlFor="place-room-height"><NumField id="place-room-height" value={o.roomCeilingHeight ?? 2.8} quantity="length" min={0.1} onCommit={(v) => set({ roomCeilingHeight: v })} /></Row>
          <Row label={t('pra_fld_finish_floor_long')} htmlFor="place-room-floor"><TextField id="place-room-floor" value={o.roomFloorFinish ?? ''} onCommit={(v) => set({ roomFloorFinish: v })} /></Row>
          <Row label={t('pra_fld_finish_wall_long')} htmlFor="place-room-wall"><TextField id="place-room-wall" value={o.roomWallFinish ?? ''} onCommit={(v) => set({ roomWallFinish: v })} /></Row>
          <Row label={t('pra_fld_finish_ceiling_long')} htmlFor="place-room-ceiling"><TextField id="place-room-ceiling" value={o.roomCeilingFinish ?? ''} onCommit={(v) => set({ roomCeilingFinish: v })} /></Row>
          <Row label={t('pra_fld_color')}><input id="place-room-color" type="color" aria-label={t('pra_aria_room_color')} value={o.roomColor ?? ROOM_DEFAULT_COLOR} onChange={(e) => set({ roomColor: e.target.value })} /></Row>
        </Group>
      )}
      {tool === 'text' && (
        <Group title={t('pra_pgrp_placement_text')}>
          <Row label={t('pra_fld_text_height')} htmlFor="place-text-height">{/* units-ok: altura do texto em mm de papel */}<NumField id="place-text-height" value={o.textHeight ?? 2.5} unit="mm" min={0.1} onCommit={(v) => set({ textHeight: v })} /></Row>
          <Row label={t('pra_fld_rotation')} htmlFor="place-text-rotation">{/* units-ok: rotação do texto em graus */}<NumField id="place-text-rotation" value={o.textRotation ?? 0} unit="°" onCommit={(v) => set({ textRotation: v })} /></Row>
          <div className="prow"><span /><button type="button" className="btn small" onClick={abrirCaixaDeTexto}>{t('pra_btn_text_box')}</button></div>
          <div className="hint">{t('pra_msg_text_placement_hint')}</div>
        </Group>
      )}
      {tool === 'detailLine' && (
        <Group title={t('pra_pgrp_detail_line')}>
          <Row label={t('pra_fld_form')} htmlFor="place-dl-shape">
            <Lista id="place-dl-shape" ariaLabel={t('pra_fld_form')} value={o.detailLineShape ?? 'line'} onChange={(v) => set({ detailLineShape: v as typeof o.detailLineShape })} opcoes={[{ valor: 'line', rotulo: t('pro_pm_shape_line') }, { valor: 'rect', rotulo: t('pro_pm_shape_rect') }, { valor: 'poly-inscribed', rotulo: t('pro_pm_shape_poly_in') }, { valor: 'poly-circumscribed', rotulo: t('pro_pm_shape_poly_circ') }, { valor: 'circle', rotulo: t('pro_pm_shape_circle') }, { valor: 'arc', rotulo: t('pro_pm_shape_arc3') }, { valor: 'arc-center', rotulo: t('pro_pm_shape_arc_center') }, { valor: 'arc-tangent', rotulo: t('pro_pm_shape_arc_tangent') }, { valor: 'ellipse', rotulo: t('pro_pm_shape_ellipse') }]} />
          </Row>
          {o.detailLineShape === 'poly-inscribed' || o.detailLineShape === 'poly-circumscribed' ? <Row label={t('pro_poly_sides')} htmlFor="place-dl-sides"><NumField id="place-dl-sides" value={o.detailLinePolygonSides ?? 6} decimals={0} min={3} max={64} onCommit={(v) => set({ detailLinePolygonSides: Math.min(64, Math.max(3, Math.round(v))) })} /></Row> : null}
          <LineLengthField p={p} id="place-dl-len" styleId={o.detailLineStyleId ?? LINE_STYLE_FINA} showLength={o.detailLineShowLength} onShowLength={(v) => set({ detailLineShowLength: v })} />
        </Group>
      )}
      {tool === 'tag' && (
        <Group title={t('pra_pgrp_tag')}>
          <Row label={t('pra_fld_orientation')}>
            <Lista ariaLabel={t('pra_fld_orientation')} value={o.tagOrientation ?? 'horizontal'} onChange={(v) => set({ tagOrientation: v as typeof o.tagOrientation })} opcoes={[{ valor: 'horizontal', rotulo: t('pra_opt_horizontal') }, { valor: 'vertical', rotulo: t('pra_opt_vertical') }]} />
          </Row>
          <Check id="place-tag-leader" checked={o.tagLeader !== false} onChange={(v) => set({ tagLeader: v })}>{t('pra_fld_show_leader')}</Check>
        </Group>
      )}
      {['room', 'roomsep', 'dimension', 'text', 'spotElevation', 'spotCoordinate', 'revisionCloud', 'northArrow', 'tag', 'detailLine', 'section'].includes(tool) && (
        <Group title={tool === 'room' ? t('pra_pgrp_placement_room') : tool === 'roomsep' ? t('pra_pgrp_placement_room_sep') : tool === 'dimension' ? t('pra_pgrp_placement_dimension') : tool === 'text' ? t('pra_pgrp_placement_text') : tool === 'section' ? t('pra_pgrp_placement_section') : tool === 'tag' ? t('pra_pgrp_tag') : t('pra_pgrp_detail_line')}>
          <div className="hint">{t('pra_msg_annotation_target_hint', { target: targetName })}</div>
        </Group>
      )}
      {!['room', 'roomsep', 'dimension', 'text', 'spotElevation', 'spotCoordinate', 'revisionCloud', 'northArrow', 'tag', 'detailLine', 'section', 'railing', 'planta', 'pincel', 'trepadeira'].includes(tool) && (
        <Group title={t('pra_pgrp_level_identity')} open={false}>
          <Row label={t('pra_fld_level')} htmlFor="place-level"><Lista id="place-level" ariaLabel={t('pra_fld_level')} value={levelId} onChange={(v) => useUi.setState({ levelId: v, selection: [] })} opcoes={p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))} /></Row>
          <Row label={t('pra_fld_mark')} htmlFor="place-mark"><TextField id="place-mark" value={o.placementMark ?? ''} onCommit={(v) => set({ placementMark: v })} /></Row>
          {tool !== 'door' && tool !== 'window' ? <Row label={t('pra_fld_comments')} htmlFor="place-comments"><TextField id="place-comments" value={o.placementComments ?? ''} onCommit={(v) => set({ placementComments: v })} /></Row> : null}
        </Group>
      )}
    </>
  );
}
