/* eslint-disable max-lines */
import { useDeferredValue, useMemo, useState, type ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { contextoDaVista } from '@hestia/render';
import { joinStatus, levelFrames, quantifyLevel, viewRangeWarnings } from '@hestia/engine';
import {
  isCad,
  isComponent,
  isFurniture,
  isFloor,
  isGeneric,
  isLot,
  isOpening,
  isGuardaCorpo,
  isMass,
  isRamp,
  isRoof,
  isRoom,
  isSlab,
  isCeiling,
  isStair,
  isPool,
  isBrise,
  isPlanta,
  isEspalhamento,
  isTrepadeira,
  isTerrain,
  isTerrainRegion,
  isColumn,
  isBeam,
  isFooting,
  isPile,
  footingTypeMap,
  isCurtainType,
  isWall,
  disciplinasDoProjeto,
  planOf,
  type DetailLevel,
  type JoinKind,
  openingHeight,
  openingSill,
  wallThicknessOf,
  viewRangeOf,
  wallBaseElevation,
  wallHeight,
  wallLength,
  wallTopIssue,
  setWallTop,
  wallType,
  type Id,
  type LocationLine,
  type Opening,
  type OpeningPlane,
  type ViewRange,
  type Wall,
  wallArc,
  wallTiltOf,
  ESCALAS_DETALHAMENTO_OPCOES,
  type TipoEscalaDetalhamento,
} from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { fmtNum, t as traduz, toolLabel, useT, type Lang } from '../editor/i18n.ts';
import { abrirDialogoDeTipo } from '../editor/dialogoDeTipo.ts';
import { editViewRange, restoreViewRangeDefault } from '../editor/viewRangeActions.ts';
import { definirEscalaDetalhamentoProjeto } from '../editor/detalhamentoEscalasAcoes.ts';
import { Lista } from './kit/index.ts';
import { planViewIdDe } from '../editor/viewIdentity.ts';
import { definirDisciplinaDaPlanta, definirDisciplinaDaPlantaPadrao, renomearPlanta, rotuloDaDisciplina } from '../editor/planViewActions.ts';
import { setGridStep, setSnap, useUi } from '../editor/state.ts';
import { avisoLimiteInclinacao, grauDeRad, inclinarParedes, radDeGrau, TILT_MAX_RAD } from '../editor/wallTiltActions.ts';
import { avisoSemNivelAcima, proximoNivelAcima, setBaseNoPiso, setTopoNoPiso } from '../editor/wallFloorActions.ts';
import { Check, Group, NumField, Row, TextField } from './fields.tsx';
import { useFormat } from './useUnits.ts';
import { AnnotationProps, selectedNote } from './AnnotationProps.tsx';
import { SectionViewProps, selectedView } from './SectionViewProps.tsx';
import { LevelGraphicsGroup, SectionGraphicsGroup, View3DGroup } from './GraphicsProps.tsx';
import { LevelField } from './LevelField.tsx';
import { LevelProps } from './LevelProps.tsx';
import { OrigemEixosRow, UnderlayRow } from './ViewOptionRows.tsx';
import { ProfileRow } from './ProfileRow.tsx';
import { AlturaDaAbertura } from './OpeningHeightRows.tsx';
import { FloorProperties } from './FloorProperties.tsx';
import { RoofProperties } from './RoofProperties.tsx';
import { SlabProperties } from './SlabProperties.tsx';
import { useAdiado, useAdiadoEmSegundoPlano } from './useAdiado.ts';
import { clienteAvisosCompartilhado } from '../editor/avisosCliente.ts';
import { CeilingProperties } from './CeilingProperties.tsx';
import { StairProperties } from './StairProperties.tsx';
import { PoolProperties } from './PoolProperties.tsx';
import { BriseProperties } from './BriseProperties.tsx';
import { PlantaProperties, EspalhamentoProperties, TrepadeiraProperties } from './vegetacao/VegetacaoProperties.tsx';
import { RampProperties } from './RampProperties.tsx';
import { GuardaCorpoProperties } from './GuardaCorpoProperties.tsx';
import { MassProperties } from './MassProperties.tsx';
import { RoomProperties } from './RoomProperties.tsx';
import { TerrainProperties } from './TerrainProperties.tsx';
import { TerrainRegionProperties } from './TerrainRegionProperties.tsx';
import { LotProperties } from './LotProperties.tsx';
import { rotuloDoSitio } from './terrainPropsModel.ts';
import { AreaProfileGroups, activeAreaPlan } from './AreaPlanProperties.tsx';
import { GenericProps, selectionLabel } from './GenericProps.tsx';
import { CadProps } from './CadProps.tsx';
import { ColumnProperties } from './ColumnProperties.tsx';
import { BeamProperties } from './BeamProperties.tsx';
import { FootingProperties } from './FootingProperties.tsx';
import { PileProperties } from './PileProperties.tsx';
import { IndicadorArmaduraPropria } from './SecaoArmaduraElemento.tsx';
import { MarcaEstruturalIdentity } from './MarcaEstruturalIdentity.tsx';
import { ComponentProperties } from './ComponentProperties.tsx';
import { NovoCircuitoComSelecao } from './circuitos/NovoCircuitoComSelecao.tsx';
import { FurnitureProps } from './FurnitureProps.tsx';
import { GridProperties } from './GridProperties.tsx';
import { gradeDaSelecao } from './gridUi.ts';
import { LabelScroll } from './LabelScroll.tsx';
import { PanelHead } from './PanelHead.tsx';
import { TypeSelector } from './TypeSelector.tsx';
import { CurtainSubelementPanel } from './CurtainSubelementPanel.tsx';
import { OpeningShapeWarnings } from './OpeningShapeWarnings.tsx';
import { openingOptions, wallOptions } from './typeOptions.ts';
import { ToolTypeProps, isToolTypeKind } from './ToolTypeProps.tsx';
import { changeOpeningType } from '../editor/openingTypeActions.ts';
import { hasPlacementProperties, PlacementProperties } from './PlacementProperties.tsx';
import { usePerimeter } from '../editor/perimeter.ts';
import { PerimeterEdgePanel } from './perimeter/PerimeterEdgePanel.tsx';
import { PERIMETER_TITLE } from './perimeter/PerimeterStatus.ts';
import { FaceStudioProperties } from './faceStudio/FaceStudioProperties.tsx';



/** Valor próprio de "não vinculado" quando a seleção tem topos diferentes (o vazio já é "vários"). */
const SEM_VINCULO = '__sem_vinculo';

function common<T, K>(items: T[], get: (t: T) => K): { value: K; mixed: boolean } {
  const first = get(items[0]!);
  return { value: first, mixed: items.some((x) => get(x) !== first) };
}

function patch(ids: Id[], p: Partial<Wall> | Partial<Opening>): void {
  editor.store.exec({ type: 'updateElements', ids, patch: p });
}

/** Chaves dos rótulos da linha de localização (`LOCATION_LABEL` é um mapa PT fixo da barra de opções). */
const LOC_KEY: Record<LocationLine, Parameters<typeof traduz>[1]> = {
  wallCenter: 'prc_loc_wall_center',
  coreCenter: 'prc_loc_core_center',
  finishExterior: 'prc_loc_finish_exterior',
  finishInterior: 'prc_loc_finish_interior',
  coreExterior: 'prc_loc_core_exterior',
  coreInterior: 'prc_loc_core_interior',
};

/** Chaves dos nomes de função de camada (`FUNCTION_LABEL` de `@hestia/model` é PT fixo). */
const FN_KEY: Record<string, Parameters<typeof traduz>[1]> = {
  structure: 'prc_fn_structure',
  substrate: 'prc_fn_substrate',
  thermal: 'prc_fn_thermal',
  membrane: 'prc_fn_membrane',
  finish1: 'prc_fn_finish1',
  finish2: 'prc_fn_finish2',
};

const fnLabel = (fn: string, lang: Lang): string => traduz(lang, FN_KEY[fn] ?? 'prc_fn_structure');

function JoinRows({ wall }: { wall: Wall }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const frames = useMemo(() => levelFrames(p, wall.levelId), [p, wall.levelId]);
  const tol = p.settings.joinTolerance;
  const rows = (['a', 'b'] as const).map((end) => {
    const st = joinStatus(frames, wall.id, end, tol);
    const label = end === 'a' ? t('prc_fld_start') : t('prc_fld_end');
    if (st.kind === 'pair') {
      const partner = p.elements[st.partners[0]!.wallId];
      const partnerEnd = st.partners[0]!.end;
      const firstIsMe = !isWall(partner) || wall.order <= partner.order;
      const src = firstIsMe ? wall : partner;
      const srcEnd = firstIsMe ? end : partnerEnd;
      const cfg = srcEnd === 'a' ? src.joinStart : src.joinEnd;
      const ends = [{ wallId: wall.id, end }, ...st.partners];
      const set = (kind: JoinKind, flip: boolean, transicao: 'degrau' | 'cunha' | undefined = cfg.transicao): void => editor.store.exec({ type: 'setJoin', ends, config: transicao === 'cunha' ? { kind, flip, transicao } : { kind, flip } });
      const inclinada = !!wall.tilt || (isWall(partner) && !!partner.tilt);
      return (
        <div key={end}>
          <Row label={t('prc_fld_join_at', { label })} htmlFor={`p-join-${end}`}>
            <Lista
              id={`p-join-${end}`}
              value={cfg.kind}
              opcoes={[
                { valor: 'butt', rotulo: t('prc_join_butt') },
                { valor: 'miter', rotulo: t('prc_join_miter') },
              ]}
              onChange={(v) => set(v as JoinKind, cfg.flip)}
            />
          </Row>
          {inclinada && (
            <Row label={t('prc_fld_join_transition')} htmlFor={`p-jointr-${end}`}>
              <Lista
                id={`p-jointr-${end}`}
                value={cfg.transicao ?? 'degrau'}
                opcoes={[
                  { valor: 'degrau', rotulo: t('prc_join_tr_step') },
                  { valor: 'cunha', rotulo: t('prc_join_tr_wedge') },
                ]}
                onChange={(v) => set(cfg.kind, cfg.flip, v as 'degrau' | 'cunha')}
              />
            </Row>
          )}
          {cfg.kind !== 'miter' && (
            <Row label={t('prc_fld_flip_order')}><Check id={`p-joinflip-${end}`} checked={cfg.flip} onChange={(v) => set(cfg.kind, v)} /></Row>
          )}
        </div>
      );
    }
    const text = st.kind === 'free' ? t('prc_opt_join_free') : st.kind === 'disallowed' ? t('prc_opt_not_joined') : st.kind === 'tee' ? t('prc_opt_tee_fixed') : t('prc_msg_node_walls', { n: st.partners.length + 1 });
    return <Row key={end} label={t('prc_fld_join_at', { label })}><span className="val soft">{text}</span></Row>;
  });
  return <>{rows}</>;
}

/**
 * Restrição superior da instância no estilo Revit (ficha r17, P4): select de nível, deslocamento superior e altura.
 * Com nível de topo a altura é calculada (somente leitura); sem conexão, a "Altura desconectada" é editável e a troca
 * preserva a altura real da parede (cenário K). Exportada para o teste de componente do painel.
 */
export function WallTopFields({ walls }: { walls: Wall[] }): ReactElement {
  const { t } = useT();
  const fmt = useFormat();
  const p = useProject();
  const ids = walls.map((w) => w.id);
  const top = common(walls, (w) => w.topLevelId ?? '');
  const height = common(walls, (w) => w.height);
  const topOff = common(walls, (w) => w.topOffset);
  const calc = common(walls, (w) => wallHeight(p, w));
  const baseElevation = Math.max(...walls.map((w) => wallBaseElevation(p, w)));
  const above = p.levels.filter((l) => l.elevation > baseElevation + 1e-9);
  const current = !top.mixed && top.value ? p.levels.find((l) => l.id === top.value) : undefined;
  const currentBelow = current !== undefined && current.elevation <= baseElevation + 0.01;
  const options = current && !above.some((l) => l.id === current.id) ? [current, ...above] : above;
  const invalid = walls.map((w) => wallTopIssue(p, w)).find((issue) => issue !== null);
  const connected = !top.mixed && top.value !== '';
  const hasLevel = walls.some((w) => w.topLevelId !== null);
  const calculated = <Row label={t('prc_fld_height_calculated')} readOnly><span className={invalid ? 'val props-val-invalid' : 'val'}>{calc.mixed ? t('prc_opt_varied') : fmt('length', calc.value)}</span></Row>;
  const apply = (change: Parameters<typeof setWallTop>[2]): void => {
    const r = setWallTop(p, ids, change);
    if (!r.ok) {
      useUi.setState({ status: t(r.issue === 'below-base' ? 'prc_msg_wall_top_below_base' : 'prc_msg_wall_top_level_missing') });
      return;
    }
    editor.store.transaction('Alterar restrição superior', () => {
      for (const [id, patchWall] of Object.entries(r.patches)) editor.store.exec({ type: 'updateElements', ids: [id], patch: patchWall });
    });
  };
  return (
    <>
      <Row label={t('prc_fld_top_level')} htmlFor="p-top">
        <Lista
          id="p-top"
          value={top.mixed ? '' : top.value}
          opcoes={[
            ...(top.mixed ? [{ valor: '', rotulo: t('prc_opt_varied') }] : []),
            { valor: top.mixed ? SEM_VINCULO : '', rotulo: t('prc_opt_not_attached') },
            ...options.map((l) => ({
              valor: l.id,
              rotulo: currentBelow && l.id === current?.id ? t('prc_opt_up_to_below', { name: l.name }) : t('prc_opt_up_to', { name: l.name }),
            })),
          ]}
          onChange={(v) => { if (v || !top.mixed) apply({ topLevelId: v === SEM_VINCULO ? null : v || null }); }}
        />
      </Row>
      {connected ? (
        <>
          <Row label={t('prc_fld_top_offset')} htmlFor="p-topoff"><NumField id="p-topoff" value={topOff.value} mixed={topOff.mixed} onCommit={(v) => apply({ topLevelId: top.value, topOffset: v })} quantity="length" /></Row>
          {calculated}
        </>
      ) : !top.mixed ? (
        <Row label={t('prc_fld_height_unconnected')} htmlFor="p-height"><NumField id="p-height" value={height.value} mixed={height.mixed} onCommit={(v) => patch(ids, { height: Math.max(0.1, v) })} quantity="length" /></Row>
      ) : (
        <>
          <Row label={t('prc_fld_top_offset')} htmlFor="p-topoff"><NumField id="p-topoff" value={topOff.value} mixed={topOff.mixed} onCommit={(v) => patch(ids, { topOffset: v })} quantity="length" /></Row>
          {hasLevel && calculated}
        </>
      )}
    </>
  );
}

function WallProps({ walls }: { walls: Wall[] }): ReactElement {
  const { t, lang } = useT();
  const fmt = useFormat(); const p = useProject();
  const ids = walls.map((w) => w.id);
  const typeId = common(walls, (w) => w.typeId);
  const base = common(walls, (w) => w.baseOffset);
  const top = common(walls, (w) => w.topLevelId ?? '');
  const attachRoof = common(walls, (w) => w.attachTopToRoof ?? false);
  const attachBottom = common(walls, (w) => w.attachBottomToFloor ?? false);
  const attachTopFloor = common(walls, (w) => w.attachTopToFloor ?? false);
  const baseLigada = attachBottom.value && !attachBottom.mixed;
  const topoLigado = attachTopFloor.value && !attachTopFloor.mixed;
  const semNivelAcima = walls.some((w) => !w.topLevelId && !proximoNivelAcima(p, w.levelId));
  const loc = common(walls, (w) => w.locationLine);
  const flipped = common(walls, (w) => w.flipped);
  const noS = common(walls, (w) => w.noJoinStart);
  const noE = common(walls, (w) => w.noJoinEnd);
  const sag = common(walls, (w) => w.sag);
  const tilt = common(walls, (w) => wallTiltOf(w));
  const comments = common(walls, (w) => w.comments);
  const single = walls.length === 1 ? walls[0]! : null;
  const wt = single ? wallType(p, single) : null;
  // Quantitativos do nível inteiro (cortes entre paredes): custam mais de 1 s num pavimento grande; saem do clique e ficam em cache.
  const doNivel = useAdiado(p, `quant-paredes|${single?.levelId ?? ''}`, () => (single ? quantifyLevel(p, editor.resolved(single.levelId)).walls : []), 400);
  const q = single ? (doNivel?.find((x) => x.wallId === single.id) ?? null) : null;
  // Porta ou janela da parede cortina selecionada (clique na planta ou no 3D): o painel é o dela, não o da parede (como no Revit, onde a esquadria é um elemento próprio).
  const esquadriaSelecionada = useUi((s) => single !== null && s.subElemento?.kind === 'opening' && s.subElemento.wallId === single.id);
  if (single && esquadriaSelecionada && isCurtainType(wt ?? undefined)) return <CurtainSubelementPanel />;

  return (
    <>
      <TypeSelector
        triggerId="prop-walltype"
        label={t('prc_prop_type_wall')}
        categoryLabel={t('prc_cat_walls', { n: walls.length })}
        options={wallOptions(p, lang)}
        selectedId={typeId.mixed ? null : typeId.value}
        editDisabled={typeId.mixed}
        onSelect={(id) => patch(ids, { typeId: id })}
        onEdit={() => abrirDialogoDeTipo('wallType', typeId.value, single?.id)}
      />
      <IndicadorArmaduraPropria elemento={single} />
      {single && isCurtainType(wt ?? undefined) && <CurtainSubelementPanel />}
      <Group title={t('prc_pgrp_constraints')} stateKey="constraints">
        <LevelField ids={ids} label={t('prc_fld_base_level')} />
        <Row label={t('prc_fld_base_offset')} htmlFor="p-base"><NumField id="p-base" value={base.value} mixed={base.mixed} onCommit={(v) => patch(ids, { baseOffset: v })} quantity="length" /></Row>
        <WallTopFields walls={walls} />
        <Row label={t('prc_fld_top_to_roof')}><Check id="p-attachroof" checked={attachRoof.value} mixed={attachRoof.mixed} onChange={(v) => patch(ids, { attachTopToRoof: v })} /></Row>
        <Row label={t('prc_fld_base_to_floor')}><button id="p-base-piso" className="btn small" onClick={() => setBaseNoPiso(editor.store, ids, !baseLigada)}>{baseLigada ? t('prc_btn_detach') : t('prc_btn_attach')}</button></Row>
        <Row label={t('prc_fld_top_to_floor')}><button id="p-topo-piso" className="btn small" disabled={!topoLigado && semNivelAcima} onClick={() => { const sem = setTopoNoPiso(editor.store, ids, !topoLigado); if (sem.length) avisoSemNivelAcima(sem); }}>{topoLigado ? t('prc_btn_detach') : t('prc_btn_attach')}</button></Row>
        {topoLigado && (
          <Row label={t('prc_fld_top_level_ref')} htmlFor="p-topo-nivel">
            <Lista
              id="p-topo-nivel"
              value={top.mixed ? '' : top.value}
              opcoes={[
                ...(top.mixed ? [{ valor: '', rotulo: t('prc_opt_varied') }] : []),
                ...p.levels.map((l) => ({ valor: l.id, rotulo: t('prc_opt_up_to', { name: l.name }) })),
              ]}
              onChange={(v) => { if (v) patch(ids, { topLevelId: v }); }}
            />
          </Row>
        )}
        <ProfileRow key={ids.join(',')} walls={walls} />
        <Row label={t('prc_fld_location_line')} htmlFor="p-loc">
          <Lista
            id="p-loc"
            value={loc.mixed ? '' : loc.value}
            opcoes={[
              ...(loc.mixed ? [{ valor: '', rotulo: t('prc_opt_varied') }] : []),
              ...(Object.keys(LOC_KEY) as LocationLine[]).map((k) => ({ valor: k, rotulo: t(LOC_KEY[k]) })),
            ]}
            onChange={(v) => { if (v) patch(ids, { locationLine: v as LocationLine }); }}
          />
        </Row>
        <Row label={t('prc_fld_arc_sag')} htmlFor="p-sag"><NumField id="p-sag" value={sag.value} mixed={sag.mixed} onCommit={(v) => patch(ids, { sag: v })} quantity="length" /></Row>
        <Row label={t('prc_fld_tilt')} htmlFor="p-tilt"><NumField id="p-tilt" value={radDeGrau(tilt.value)} mixed={tilt.mixed} quantity="angle" min={-TILT_MAX_RAD} max={TILT_MAX_RAD} strictRange onInvalid={avisoLimiteInclinacao} onCommit={(v) => { const erro = inclinarParedes(editor.store, ids, grauDeRad(v)); if (erro) useUi.setState({ status: erro }); }} /></Row>
        <Row label={t('prc_fld_flip_exterior')}><Check id="p-flip" checked={flipped.value} mixed={flipped.mixed} onChange={(v) => patch(ids, { flipped: v })} /></Row>
        <Row label={t('prc_fld_no_join_start')}><Check id="p-nos" checked={noS.value} mixed={noS.mixed} onChange={(v) => patch(ids, { noJoinStart: v })} /></Row>
        <Row label={t('prc_fld_no_join_end')}><Check id="p-noe" checked={noE.value} mixed={noE.mixed} onChange={(v) => patch(ids, { noJoinEnd: v })} /></Row>
      </Group>
      <Group title={t('prc_pgrp_construction')} stateKey="construction" open={false}>
        {wt ? (
          <>
            <Row label={t('prc_fld_total_thickness')} readOnly fromType><span className="val">{fmt('smallLength', wallThicknessOf(wt))}</span></Row>
            {wt.layers.map((l, i) => (
              <div className="prow ro" key={i}>
                <span className="lbl" title={fnLabel(l.function, lang)}>{fnLabel(l.function, lang)}</span>
                <span className="val soft" title={p.materials[l.materialId]?.name}>{fmt('smallLength', l.thickness)}</span>
              </div>
            ))}
          </>
        ) : (
          <div className="hint">{t('prc_msg_select_one_wall_layers')}</div>
        )}
      </Group>
      <Group title={t('prc_pgrp_dimensions')} stateKey="dimensions" open={!!single}>
        {single ? (
          <>
            <Row label={t('prc_fld_length')}><span className="val">{fmt('length', wallLength(single))}</span></Row>
            {wallArc(single) && <Row label={t('prc_fld_axis_radius')}><span className="val">{fmt('length', wallArc(single)!.radius)}</span></Row>}
            <Row label={t('prc_fld_net_area')}><span className="val">{fmt('area', q?.netFaceArea ?? 0)}</span></Row>
            <Row label={t('prc_fld_volume')}><span className="val">{fmt('volume', q?.volume ?? 0)}</span></Row>
          </>
        ) : (
          <Row label={t('prc_fld_total_length')}><span className="val">{fmt('length', walls.reduce((s, w) => s + wallLength(w), 0))}</span></Row>
        )}
      </Group>
      {single && (
        <Group title={t('prc_pgrp_joins')} stateKey="joins">
          <JoinRows wall={single} />
        </Group>
      )}
      <Group title={t('prc_pgrp_identity')} stateKey="identity" open={false}>
        <MarcaEstruturalIdentity items={walls} fieldId="p-mark" project={p} />
        <Row label={t('prc_fld_comments')} htmlFor="p-comm"><TextField id="p-comm" value={comments.value} mixed={comments.mixed} onCommit={(v) => patch(ids, { comments: v })} /></Row>
      </Group>
    </>
  );
}

function OpeningProps({ items }: { items: Opening[] }): ReactElement {
  const { t, lang } = useT();
  const fmt = useFormat(); const p = useProject();
  const ids = items.map((o) => o.id);
  const kinds = new Set(items.map((o) => o.kind));
  const kind = kinds.size === 1 ? items[0]!.kind : null;
  const typeId = common(items, (o) => o.typeId);
  const single = items.length === 1 ? items[0]! : null;
  const type = single ? p.openingTypes[single.typeId] : null;
  const host = single ? p.elements[single.hostId] : null;
  const hand = common(items, (o) => o.flipHand);
  const facing = common(items, (o) => o.flipFacing);
  const mark = common(items, (o) => o.mark);
  const plane = common(items, (o) => o.plano);
  return (
    <>
      <TypeSelector
        triggerId="prop-opentype"
        label={t('prc_prop_type_opening')}
        categoryLabel={kind === 'door' ? t('prc_cat_doors', { n: items.length }) : kind === 'window' ? t('prc_cat_windows', { n: items.length }) : t('prc_cat_openings', { n: items.length })}
        options={kind ? openingOptions(p, kind, lang) : []}
        favoriteIds={p.settings.favoriteOpeningTypes ?? []}
        selectedId={typeId.mixed ? null : typeId.value}
        disabled={!kind}
        editDisabled={typeId.mixed}
        onSelect={(id) => changeOpeningType(editor.store, ids, id, (m) => useUi.setState({ status: m }))}
        onEdit={() => useUi.setState({ dialog: 'openingType', dialogArg: typeId.value })}
      />
      {single ? <OpeningShapeWarnings p={p} openingId={single.id} /> : null}
      <Group title={t('prc_pgrp_constraints')} stateKey="constraints">
        {single && (
          <>
            <Row label={t('prc_fld_distance_from_start')} htmlFor="p-off"><NumField id="p-off" value={single.offset} onCommit={(v) => patch(ids, { offset: v })} quantity="length" /></Row>
            <Row label={t('prc_fld_sill')} htmlFor="p-sill">
              <NumField id="p-sill" value={type ? openingSill(type, single) : 0} onCommit={(v) => patch(ids, { sillOverride: v })} quantity="length" min={0} onInvalid={() => useUi.setState({ status: { key: 'prc_msg_invalid_sill', args: { v: fmtNum(0.9, 2, lang) } } })} onValid={() => { const st = useUi.getState().status; if (typeof st !== 'string' && st.key === 'prc_msg_invalid_sill') useUi.setState({ status: { key: 'prc_msg_ready' } }); }} />
            </Row>
            {single.sillOverride !== null && (
              <div className="prow"><span /><button className="chiplink" onClick={() => patch(ids, { sillOverride: null })}>{t('prc_btn_use_type_sill')}</button></div>
            )}
            <AlturaDaAbertura ids={ids} abertura={single} tipo={type ?? null} />
          </>
        )}
        {items.some((o) => { const h = p.elements[o.hostId]; return !!h && isWall(h) && !!h.tilt; }) && (
          <Row label={t('prc_fld_opening_plane')} htmlFor="p-plane">
            <Lista
              id="p-plane"
              value={plane.mixed ? '' : plane.value ?? ''}
              opcoes={[
                { valor: '', rotulo: t('prc_opt_plane_default') },
                { valor: 'vertical', rotulo: t('prc_opt_plane_vertical') },
                { valor: 'inclinado', rotulo: t('prc_opt_plane_inclined') },
              ]}
              onChange={(v) => editor.store.exec({ type: 'setOpeningPlane', ids, plano: v === '' ? null : (v as OpeningPlane) })}
            />
          </Row>
        )}
        <Row label={t('prc_fld_flip_hand')} htmlFor="p-hand"><Check id="p-hand" checked={hand.value} mixed={hand.mixed} onChange={(v) => patch(ids, { flipHand: v })} /></Row>
        <Row label={t('prc_fld_flip_facing')} htmlFor="p-facing"><Check id="p-facing" checked={facing.value} mixed={facing.mixed} onChange={(v) => patch(ids, { flipFacing: v })} /></Row>
        {single && (
          <Row label={t(single.kind === 'window' ? 'prc_fld_sill_stone' : 'prc_fld_threshold_stone')} htmlFor="p-stone-ov">
            <Lista
              id="p-stone-ov"
              value={(() => {
                const v = single.kind === 'window' ? single.sillStoneEnabled : single.thresholdEnabled;
                return v === true ? 'on' : v === false ? 'off' : '';
              })()}
              opcoes={[
                { valor: '', rotulo: t('prc_opt_stone_default') },
                { valor: 'on', rotulo: t('prc_opt_stone_on') },
                { valor: 'off', rotulo: t('prc_opt_stone_off') },
              ]}
              onChange={(v) => {
                const val = v === 'on' ? true : v === 'off' ? false : undefined;
                patch(ids, single.kind === 'window' ? { sillStoneEnabled: val } : { thresholdEnabled: val });
              }}
            />
          </Row>
        )}
      </Group>
      <Group title={t('prc_pgrp_dimensions')} stateKey="dimensions" open={!!single}>
        {type && single && (
          <>
            <Row label={t('prc_fld_width')} readOnly fromType><span className="val">{fmt('length', type.width)}</span></Row>
            <Row label={t('prc_fld_height')} readOnly fromType={single.heightOverride == null}><span className="val">{fmt('length', openingHeight(type, single))}</span></Row>
            <Row label={t('prc_fld_host')} readOnly><span className="val soft">{host && isWall(host) ? p.wallTypes[host.typeId]?.name ?? '' : ''}</span></Row>
          </>
        )}
      </Group>
      <Group title={t('prc_pgrp_identity')} stateKey="identity" open={false}>
        <Row label={t('prc_fld_mark')} htmlFor="p-omark"><TextField id="p-omark" value={mark.value} mixed={mark.mixed} onCommit={(v) => patch(ids, { mark: v })} /></Row>
      </Group>
    </>
  );
}

/**
 * Intervalo de vista do nível ativo (decisão 0013 §5): cotas relativas ao nível, direção, restaurar padrão e avisos.
 * Cada edição é um comando; se o comando recusar (ordem topo ≥ corte ≥ base ≥ profundidade), a mensagem aparece e nada é gravado.
 * Keyed por nível na chamada: trocar de nível zera a mensagem de erro.
 */
function ViewRangeGroup({ levelId }: { levelId: Id }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const range = viewRangeOf(p, levelId);
  // Classificar o nível resolve pisos, lajes e telhados do projeto: fica fora do clique e em cache por projeto.
  const warnings = useAdiadoEmSegundoPlano(p, `avisos-vista|${levelId}|${JSON.stringify(range)}`, () => viewRangeWarnings(p, levelId, range, contextoDaVista(p, levelId), lang), () => { const c = clienteAvisosCompartilhado('vista'); return c.disponivel ? c.vista(p, levelId, range, lang) : null; }) ?? [];
  const [error, setError] = useState<string | null>(null);
  const edit = (patch: Partial<ViewRange>): void => setError(editViewRange(editor.store, levelId, patch).error);
  return (
    <Group title={t('prc_pgrp_view_range')} stateKey="view-range">
      <Row label={t('prc_fld_top')} htmlFor="vr-top"><NumField id="vr-top" value={range.top} quantity="length" onCommit={(v) => edit({ top: v })} /></Row>
      <Row label={t('prc_fld_cut_plane')} htmlFor="vr-cut"><NumField id="vr-cut" value={range.cut} quantity="length" onCommit={(v) => edit({ cut: v })} /></Row>
      <Row label={t('prc_fld_bottom')} htmlFor="vr-bottom"><NumField id="vr-bottom" value={range.bottom} quantity="length" onCommit={(v) => edit({ bottom: v })} /></Row>
      <Row label={t('prc_fld_depth')} htmlFor="vr-depth"><NumField id="vr-depth" value={range.depth} quantity="length" onCommit={(v) => edit({ depth: v })} /></Row>
      <Row label={t('prc_fld_view_direction')} htmlFor="vr-dir">
        <Lista
          id="vr-dir"
          value={range.direction}
          opcoes={[
            { valor: 'down', rotulo: t('prc_opt_view_down') },
            { valor: 'up', rotulo: t('prc_opt_view_up_ceiling') },
          ]}
          onChange={(v) => edit({ direction: v as ViewRange['direction'] })}
        />
      </Row>
      {error && <div className="vr-error" role="alert">{error}</div>}
      <div className="prow"><span /><button className="btn small" onClick={() => setError(restoreViewRangeDefault(editor.store, levelId).error)}>{t('prc_btn_restore_view_range')}</button></div>
      {warnings.length === 0 ? (
        <div className="hint">{t('prc_msg_no_elements_outside_range')}</div>
      ) : (
        warnings.map((w) => (
          <div className="prow" key={`${w.category}-${w.kind}`}>
            <span className="vr-msg">{w.message}</span>
            {/* Seleciona os elementos afetados (mesmo nível da vista). Os ocultos não são desenhados: aparecem só nas propriedades. */}
            <button className="chiplink" onClick={() => useUi.setState({ selection: w.ids })}>{t('prc_btn_select')}</button>
          </div>
        ))
      )}
    </Group>
  );
}

function ViewProps(): ReactElement {
  const { t, lang } = useT();
  const fmt = useFormat(); const p = useProject();
  // Só os campos que esta vista de propriedades lê: o `previewTick` da órbita não re-renderiza o painel (WP-A1).
  const s = useUi(useShallow((u) => ({
    view: u.view,
    levelId: u.levelId,
    sectionId: u.sectionId,
    planKind: u.planKind,
    areaPlanId: u.areaPlanId,
    planViewId: u.planViewId,
    showGrid: u.showGrid,
    gridStep: u.gridStep,
    showUnderlay: u.showUnderlay,
    wallHeight: u.options.wallHeight,
  })));
  const lvl = p.levels.find((l) => l.id === s.levelId);
  const section = s.view === 'section' ? p.views.find((v) => v.id === s.sectionId) : undefined;
  // A planta de cobertura mostra as mesmas propriedades da de piso do nível; só o nome do tipo muda.
  const roof = s.view === 'plan' && s.planKind === 'roof';
  const areaPlan = s.view === 'plan' && s.planKind === 'area' ? activeAreaPlan(p, s.areaPlanId) : undefined;
  const activePlanViewId = planViewIdDe(s);
  const resolvedPlan = activePlanViewId ? planOf(p, s.levelId, activePlanViewId) : undefined;
  const disciplinePlan = resolvedPlan && !resolvedPlan.isDefault ? resolvedPlan : undefined;
  const opcoesDeDisciplina = disciplinasDoProjeto(p).map((d) => ({ valor: d.id, rotulo: rotuloDaDisciplina(p, lang, d.id) }));
  const title = s.view === 'plan'
    ? disciplinePlan ? `${disciplinePlan.name} · ${lvl?.name ?? ''}` : areaPlan ? `${areaPlan.name} · ${lvl?.name ?? ''}` : `${roof ? t('prc_view_roof_plan') : t('prc_view_plan')} · ${lvl?.name ?? ''}`
    : s.view === 'section' ? `${section?.kind === 'elevation' ? t('prc_view_elevation') : t('prc_view_section')} · ${section?.name ?? ''}` : t('prc_view_3d');
  const kindLabel = s.view === 'plan' ? (areaPlan ? t('prc_view_area_plan') : roof ? t('prc_view_roof_plan') : t('prc_view_floor_plan')) : s.view === 'section' ? (section?.kind === 'elevation' ? t('prc_view_elevation') : t('prc_view_section')) : t('prc_view_3d');
  return (
    <>
      <div className="rv-stick">
        <div className="rv-head"><b>{kindLabel}</b><span>{title}</span></div>
      </div>
      <Group title={t('prc_pgrp_view')} stateKey="view">
        {disciplinePlan && (
          <>
            <Row label={t('prd_fld_name')} htmlFor="v-plan-name">
              <TextField id="v-plan-name" value={disciplinePlan.name} onCommit={(v) => { if (v.trim()) renomearPlanta(editor.store, disciplinePlan.planId!, v); }} />
            </Row>
            <Row label={t('prd_fld_discipline')} htmlFor="v-plan-discipline">
              <Lista
                id="v-plan-discipline"
                value={disciplinePlan.discipline}
                opcoes={opcoesDeDisciplina}
                onChange={(v) => definirDisciplinaDaPlanta(editor.store, disciplinePlan.planId!, v)}
              />
            </Row>
            <div className="prow"><span /><button className="chiplink" disabled={disciplinePlan.discipline === 'arquitetura'} onClick={() => definirDisciplinaDaPlanta(editor.store, disciplinePlan.planId!, 'arquitetura')}>{t('prd_btn_restore_discipline')}</button></div>
          </>
        )}
        {!disciplinePlan && s.view === 'plan' && s.planKind === 'floor' && (
          <>
            <Row label={t('prd_fld_discipline')} htmlFor="v-level-discipline">
              <Lista
                id="v-level-discipline"
                value={lvl?.discipline ?? 'arquitetura'}
                opcoes={opcoesDeDisciplina}
                onChange={(v) => definirDisciplinaDaPlantaPadrao(editor.store, s.levelId, v)}
              />
            </Row>
            <div className="prow"><span /><button className="chiplink" disabled={lvl?.discipline === undefined} onClick={() => definirDisciplinaDaPlantaPadrao(editor.store, s.levelId, undefined)}>{t('prd_btn_restore_discipline')}</button></div>
          </>
        )}
        <Row label={t('prc_fld_level')} htmlFor="v-level">
          <Lista
            id="v-level"
            value={s.levelId}
            opcoes={p.levels.map((l) => ({ valor: l.id, rotulo: l.name }))}
            onChange={(v) => editor.selectLevel(v, s.planKind)}
          />
        </Row>
        <Row label={t('prc_fld_elevation')}><span className="val">{fmt('length', lvl?.elevation ?? 0)}</span></Row>
        <Row label={t('prc_fld_grid')}><Check id="v-grid" checked={s.showGrid} onChange={(v) => setSnap({ grid: v })} /></Row>
        <Row label={t('prc_fld_grid_step')} htmlFor="v-grid-step">
          <Lista
            id="v-grid-step"
            value={String(s.gridStep)}
            opcoes={[
              { valor: '0', rotulo: t('prc_opt_automatic') },
              ...GRID_STEPS.map((g) => ({ valor: String(g), rotulo: fmt('length', g) })),
            ]}
            onChange={(v) => setGridStep(Number(v))}
          />
        </Row>
        <Row label={t('prc_fld_underlay')}><Check id="v-under" checked={s.showUnderlay} onChange={(v) => useUi.setState({ showUnderlay: v })} /></Row>
        <UnderlayRow /><OrigemEixosRow />
        <Row label={t('prc_fld_debug_joins')}><Check id="v-debugjoins" checked={p.settings.debugJoins} onChange={(v) => editor.store.exec({ type: 'setSettings', patch: { debugJoins: v } })} /></Row>
        <Row label={t('prc_fld_detail_level')} htmlFor="v-detail">
          <Lista
            id="v-detail"
            value={p.settings.detail}
            opcoes={[
              { valor: 'coarse', rotulo: t('prc_opt_coarse') },
              { valor: 'medium', rotulo: t('prc_opt_medium') },
              { valor: 'fine', rotulo: t('prc_opt_fine') },
            ]}
            onChange={(v) => editor.store.exec({ type: 'setSettings', patch: { detail: v as DetailLevel } })}
          />
        </Row>
        <div className="prow"><span /><button className="chiplink" onClick={() => useUi.setState({ dialog: 'levels' })}>{t('prc_btn_edit_levels')}</button></div>
      </Group>
      {areaPlan ? <AreaProfileGroups key={`ap-${areaPlan.id}`} plan={areaPlan} /> : null}
      {s.view === 'plan' && <ViewRangeGroup key={`vr-${s.levelId}`} levelId={s.levelId} />}
      {s.view === 'plan' && <LevelGraphicsGroup key={`lg-${s.levelId}-${planViewIdDe(s) ?? ''}`} levelId={s.levelId} planViewId={planViewIdDe(s)} />}
      {s.view === '3d' && <View3DGroup />}
      {s.view === 'section' && <SectionGraphicsGroup />}
      {s.view === 'section' && section ? <SectionViewProps view={section} /> : null}
      <Group title={t('prc_pgrp_project_defaults')} stateKey="project-defaults" open={false}>
        <Row label={t('prc_fld_join_tolerance')} htmlFor="v-jt"><NumField id="v-jt" value={p.settings.joinTolerance} quantity="smallLength" min={0.1} onCommit={(v) => editor.store.exec({ type: 'setSettings', patch: { joinTolerance: v } })} /></Row>
        <Row label={t('prc_fld_wall_height')} htmlFor="v-wh"><NumField id="v-wh" value={s.wallHeight} quantity="length" onCommit={(v) => useUi.setState({ options: { ...useUi.getState().options, wallHeight: v } })} /></Row>
        <Row label={t('det031_escala_projeto_titulo')}><span className="val soft">{t('det031_escalas_titulo')}</span></Row>
        {([
          ['elevacao', 'det031_escala_tipo_elevacao'],
          ['corte', 'det031_escala_tipo_corte'],
          ['forma', 'det031_escala_tipo_forma'],
          ['ganchos', 'det031_escala_tipo_ganchos'],
          ['planta', 'det031_escala_tipo_planta'],
        ] as readonly [TipoEscalaDetalhamento, 'det031_escala_tipo_elevacao' | 'det031_escala_tipo_corte' | 'det031_escala_tipo_forma' | 'det031_escala_tipo_ganchos' | 'det031_escala_tipo_planta'][]).map(([tipo, chave]) => {
          const atual = p.detalhamentoEscalas?.[tipo];
          const opcoes = [
            { valor: 'padrao', rotulo: t('det031_escala_projeto_padrao') },
            ...(atual !== undefined && !(ESCALAS_DETALHAMENTO_OPCOES as readonly number[]).includes(atual) ? [{ valor: String(atual), rotulo: `1:${atual}` }] : []),
            ...ESCALAS_DETALHAMENTO_OPCOES.map((k) => ({ valor: String(k), rotulo: `1:${k}` })),
          ];
          return (
            <Row key={tipo} label={t(chave)} htmlFor={`v-esc-${tipo}`}>
              <Lista id={`v-esc-${tipo}`} value={atual !== undefined ? String(atual) : 'padrao'} opcoes={opcoes} onChange={(v) => { definirEscalaDetalhamentoProjeto(editor.store, tipo, v === 'padrao' ? undefined : Number(v)); }} />
            </Row>
          );
        })}
        <Row label={t('det031_cortes_laje')} htmlFor="v-cortes-laje"><Check id="v-cortes-laje" checked={p.settings.cortesDeLaje === true} onChange={(v) => editor.store.exec({ type: 'setSettings', patch: { cortesDeLaje: v || undefined } })} /></Row>
        <div className="prow"><span /><button className="chiplink" onClick={() => useUi.setState({ dialog: 'units' })}>{t('prc_btn_units')}</button><button className="chiplink" onClick={() => useUi.setState({ dialog: 'dimensions' })}>{t('prc_btn_dimensions')}</button></div>
      </Group>
      <div className="hint">{t('prc_hint_select_a')}<em>{t('prc_hint_type')}</em>{t('prc_hint_b')}<em>{t('prc_hint_instance')}</em>{t('prc_hint_c')}</div>
    </>
  );
}

/** Intervalos de grade oferecidos (m), além do automático pelo zoom. */
const GRID_STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5];

export function Properties(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  // O corpo pesado do painel lê a seleção num desenho de prioridade baixa: o clique/caixa responde sem esperá-lo (custa 1 commit; a faixa não é adiada).
  const sel = useDeferredValue(useUi((s) => s.selection));
  // Na planta de área, cotas/textos vivem em `plan.annotations`; no corte/elevação, em `SectionView.annotations`: a
  // seleção precisa procurar na vista certa, não no nível.
  const planId = useUi((s) => (s.planKind === 'area' ? s.areaPlanId : (planViewIdDe(s) ?? null)));
  const sectionId = useUi((s) => (s.view === 'section' ? s.sectionId : null));
  const note = selectedNote(p, useUi((s) => s.levelId), sel, planId, sectionId);
  const view = selectedView(p, sel);
  const els = sel.map((id) => p.elements[id]).filter((e) => !!e);
  const walls = els.filter(isWall);
  const ops = els.filter(isOpening);
  const floors = els.filter(isFloor);
  const slabs = els.filter(isSlab);
  const ceilings = els.filter(isCeiling);
  const roofs = els.filter(isRoof);
  const stairs = els.filter(isStair);
  const ramps = els.filter(isRamp);
  const railings = els.filter(isGuardaCorpo);
  const massas = els.filter(isMass);
  const rooms = els.filter(isRoom), generics = els.filter(isGeneric), cads = els.filter(isCad);
  const terrains = els.filter(isTerrain), regions = els.filter(isTerrainRegion), lots = els.filter(isLot);
  const components = els.filter(isComponent);
  const furnitures = els.filter(isFurniture);
  const columns = els.filter(isColumn);
  const beams = els.filter(isBeam);
  const footings = els.filter(isFooting);
  const footingBlocks = footings.filter((f) => footingTypeMap(p)[f.typeId]?.shape === 'blocoEstaca');
  const footingsIsoladas = footings.length - footingBlocks.length;
  const piles = els.filter(isPile);
  const pools = els.filter(isPool);
  const brises = els.filter(isBrise);
  const plantas = els.filter(isPlanta);
  const espalhamentos = els.filter(isEspalhamento);
  const trepadeiras = els.filter(isTrepadeira);
  // Grade é do projeto, não elemento: a seleção dela é um id que não está em `elements`.
  const grade = gradeDaSelecao(p, sel);
  const count = walls.length + ops.length + floors.length + slabs.length + ceilings.length + roofs.length + stairs.length + ramps.length + pools.length + railings.length + brises.length + plantas.length + espalhamentos.length + trepadeiras.length + massas.length + rooms.length + generics.length + cads.length + columns.length + beams.length + footings.length + piles.length + components.length + furnitures.length + terrains.length + regions.length + lots.length;
  const kinds = [walls, ops, floors, slabs, ceilings, roofs, stairs, ramps, pools, railings, brises, plantas, espalhamentos, trepadeiras, massas, rooms, generics, cads, columns, beams, footings, piles, components, furnitures, terrains, regions, lots].filter((g) => g.length > 0).length;
  const labelComponentes = components.length > 0 && components.length === count ? (components.length > 1 ? 'Componentes' : 'Componente') : null;
  const tool = useUi((s) => s.tool);
  const placing = count === 0 && hasPlacementProperties(tool);
  const activeView = useUi((s) => s.view);
  const perim = usePerimeter();
  // Nível selecionado no 3D: só ocupa o painel quando não há elementos na seleção nem ferramenta em colocação.
  const selectedLevel = useUi((s) => s.selectedLevel);
  const nivelSelecionado = count === 0 && !placing ? p.levels.find((l) => l.id === selectedLevel) : undefined;
  const panelLabel = activeView === 'face' ? t('pro_fp_studio_pick_title') : perim.active ? PERIMETER_TITLE[perim.target] : placing ? t('prc_msg_placing_tool', { tool: toolLabel(tool, lang) }) : nivelSelecionado ? t('prc_msg_level_name', { name: nivelSelecionado.name }) : labelComponentes ?? rotuloDoSitio({ terrains: terrains.length, regions: regions.length, lots: lots.length, outros: count - terrains.length - regions.length - lots.length }, lang) ?? selectionLabel({ walls: walls.length, ops: ops.length, floors: floors.length, slabs: slabs.length, ceilings: ceilings.length, roofs: roofs.length, stairs: stairs.length, ramps: ramps.length, rooms: rooms.length, generics: generics.length, cads: cads.length, columns: columns.length, beams: beams.length, footings: footingsIsoladas, footingBlocks: footingBlocks.length, piles: piles.length, furnitures: furnitures.length, grade, view }, lang);
  return (
    <aside className="side" aria-label={t('properties_title')}>
      <PanelHead panel="props" name={t('properties_title')} closeLabel={t('prc_aria_close_properties')} extra={<span className="props-panel-label">{panelLabel}</span>}>
        {t('properties_title')}
      </PanelHead>
      <LabelScroll>
        <NovoCircuitoComSelecao ids={sel} alvo={editor.store} />
        {activeView === 'face' ? <FaceStudioProperties />
          : perim.active ? <PerimeterEdgePanel />
          : kinds === 1 && walls.length > 0 ? <WallProps walls={walls} />
          : kinds === 1 && ops.length > 0 ? <OpeningProps items={ops} />
          : kinds === 1 && floors.length > 0 ? <FloorProperties floors={floors} />
          : kinds === 1 && slabs.length > 0 ? <SlabProperties slabs={slabs} />
          : kinds === 1 && ceilings.length > 0 ? <CeilingProperties ceilings={ceilings} />
          : kinds === 1 && roofs.length > 0 ? <RoofProperties roofs={roofs} />
          : kinds === 1 && stairs.length > 0 ? <StairProperties stairs={stairs} />
          : kinds === 1 && ramps.length > 0 ? <RampProperties ramps={ramps} />
          : kinds === 1 && pools.length > 0 ? <PoolProperties pools={pools} />
          : kinds === 1 && railings.length > 0 ? <GuardaCorpoProperties railings={railings} />
          : kinds === 1 && brises.length > 0 ? <BriseProperties brises={brises} />
          : kinds === 1 && plantas.length > 0 ? <PlantaProperties plantas={plantas} />
          : kinds === 1 && espalhamentos.length > 0 ? <EspalhamentoProperties itens={espalhamentos} />
          : kinds === 1 && trepadeiras.length > 0 ? <TrepadeiraProperties itens={trepadeiras} />
          : kinds === 1 && massas.length > 0 ? <MassProperties massas={massas} />
          : kinds === 1 && rooms.length > 0 ? <RoomProperties rooms={rooms} />
          : kinds === 1 && generics.length > 0 ? <GenericProps items={generics} />
          : kinds === 1 && cads.length > 0 ? <CadProps items={cads} />
          : kinds === 1 && terrains.length > 0 ? <TerrainProperties terrains={terrains} />
          : kinds === 1 && regions.length > 0 ? <TerrainRegionProperties regions={regions} />
          : kinds === 1 && lots.length > 0 ? <LotProperties lots={lots} />
          : kinds === 1 && columns.length > 0 ? <ColumnProperties items={columns} />
          : kinds === 1 && beams.length > 0 ? <BeamProperties items={beams} />
          : kinds === 1 && footings.length > 0 ? <FootingProperties items={footings} />
          : kinds === 1 && piles.length > 0 ? <PileProperties items={piles} />
          : kinds === 1 && components.length > 0 ? <ComponentProperties ids={components.map((c) => c.id)} />
          : kinds === 1 && furnitures.length > 0 ? <FurnitureProps items={furnitures} />
          : grade ? <GridProperties grid={grade} />
          : note ? <AnnotationProps dim={note.dim} text={note.text} line={note.line} region={note.region} tag={note.tag} spot={note.spot} revisionCloud={note.revisionCloud} symbol={note.symbol} section={note.section} planId={planId} sectionId={sectionId} />
          : view ? <SectionViewProps view={view} />
          : nivelSelecionado ? <LevelProps />
          : count > 0 ? (
          <div className="hint">{t('prc_msg_mixed_selection')}</div>
        ) : (
          <>
            {isToolTypeKind(tool) && <ToolTypeProps tool={tool} />}
            {placing ? <PlacementProperties tool={tool} /> : <ViewProps />}
          </>
        )}
      </LabelScroll>
      <div className="rv-foot">
        <button type="button" className="link" onClick={() => useUi.setState({ dialog: 'shortcuts' })}>{t('prc_btn_properties_help')}</button>
        {/* Edições já valem ao sair do campo; o botão só tira o foco do campo que ainda está aberto. */}
        <button type="button" className="apply" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>{t('prc_btn_apply')}</button>
      </div>
    </aside>
  );
}
