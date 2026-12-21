import { useMemo, type ReactElement } from 'react';
import { quantifySlabs, slabRiseAt } from '@hestia/engine';
import { functionLabels, slabArea, slabTypeThickness, type Id, type Project, type Slab } from '@hestia/model';
import { ringPerimeter } from '@hestia/tools';
import { editor, useProject } from '../editor/controller.ts';
import { toolLabel, useT } from '../editor/i18n.ts';
import { abrirDialogoDeTipo } from '../editor/dialogoDeTipo.ts';
import { Group, NumField, Row, TextField } from './fields.tsx';
import { useFormat } from './useUnits.ts';
import { LevelField } from './LevelField.tsx';
import { OutlineGroup } from './OutlineGroup.tsx';
import { TypeSelector } from './TypeSelector.tsx';
import { IndicadorArmaduraPropria } from './SecaoArmaduraElemento.tsx';
import { slabOptions } from './typeOptions.ts';
import { registrarTipoLajeEstruturalEscolhido } from '../editor/lajeEstrutural.ts';



/** Valor comum a todos os selecionados, ou `mixed` quando divergem. */
function common<T, K>(items: T[], get: (t: T) => K): { value: K; mixed: boolean } {
  const first = get(items[0]!);
  return { value: first, mixed: items.some((x) => get(x) !== first) };
}

function patch(ids: Id[], p: Partial<Slab>): void {
  editor.store.exec({ type: 'updateElements', ids, patch: p });
}

/** Troca só o percentual, mantendo a origem e a direção de cada laje com inclinação. Um passo de desfazer. */
function setPercent(slabs: Slab[], percent: number, label: string): void {
  editor.store.transaction(label, () => {
    for (const s of slabs) if (s.slope) editor.store.exec({ type: 'updateElements', ids: [s.id], patch: { slope: { ...s.slope, percent } } });
  });
}

/** Área real da face superior: a área em planta vezes sqrt(1 + g²), com g o gradiente do caimento (percentual / 100). */
export const realArea = (s: Slab, planArea: number = slabArea(s)): number => {
  const g = (s.slope?.percent ?? 0) / 100;
  return planArea * Math.sqrt(1 + g * g);
};

/** Área em planta resolvida (com as aberturas de escada) de cada laje; a que não resolve cai na área crua. */
export function resolvedPlanAreas(p: Project, slabs: Slab[]): Map<Id, number> {
  const levels = [...new Set(slabs.map((s) => s.levelId))];
  return new Map(levels.flatMap((levelId) => quantifySlabs(p, levelId).slabs.map((q) => [q.slabId, q.planArea] as const)));
}

/** Variação da cota do topo ao longo do contorno (m): zero sem inclinação. */
export const topVariation = (s: Slab): number => {
  if (!s.slope) return 0;
  const rises = s.boundary.map((q) => slabRiseAt(s.slope, q));
  return Math.max(...rises) - Math.min(...rises);
};

/** Propriedades de uma ou mais lajes selecionadas (tipo, deslocamento, inclinação, marca, áreas e camadas). */
export function SlabProperties({ slabs }: { slabs: Slab[] }): ReactElement {
  const { t, lang } = useT();
  const fnLabels = functionLabels(lang);
  const fmt = useFormat();
  const p = useProject();
  const ids = slabs.map((s) => s.id);
  const typeId = common(slabs, (s) => s.typeId);
  const offset = common(slabs, (s) => s.heightOffset);
  const percent = common(slabs, (s) => s.slope?.percent ?? null);
  const hasSlope = slabs.some((s) => s.slope !== null);
  const marca = common(slabs, (s) => s.marca ?? '');
  const comments = common(slabs, (s) => s.comments);
  const single = slabs.length === 1 ? slabs[0]! : null;
  const type = typeId.mixed ? null : p.slabTypes[typeId.value];
  const slabKey = slabs.map((s) => `${s.id}:${s.levelId}`).join(',');
  // A lista `slabs` é nova a cada render do painel; a chave por ids/níveis é o que identifica a seleção (senão o memo nunca valeria).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resolved = useMemo(() => resolvedPlanAreas(p, slabs), [p, slabKey]);
  const planOf = (x: Slab): number => resolved.get(x.id) ?? slabArea(x);
  const planArea = slabs.reduce((s, x) => s + planOf(x), 0);
  const trueArea = slabs.reduce((s, x) => s + realArea(x, planOf(x)), 0);
  const perimeter = slabs.reduce((s, x) => s + ringPerimeter(x.boundary), 0);

  return (
    <>
      <TypeSelector
        triggerId="prop-slabtype"
        label={t('prd_prop_type_slab')}
        categoryLabel={t('prd_cat_slabs', { n: slabs.length })}
        options={slabOptions(p)}
        selectedId={typeId.mixed ? null : typeId.value}
        editDisabled={typeId.mixed}
        onSelect={(id) => { patch(ids, { typeId: id }); registrarTipoLajeEstruturalEscolhido(id); }}
        onEdit={() => abrirDialogoDeTipo('slabType', typeId.value, single?.id)}
      />
      <IndicadorArmaduraPropria elemento={single} />
      <Group title={t('prd_pgrp_constraints')}>
        <LevelField ids={ids} />
        <Row label={t('prd_fld_top_offset')} htmlFor="p-soff">
          <NumField id="p-soff" value={offset.value} mixed={offset.mixed} onCommit={(v) => patch(ids, { heightOffset: v })} quantity="length" />
        </Row>
      </Group>
      <Group title={t('prd_pgrp_slope')}>
        <Row label={t('prd_fld_slope_percent')} htmlFor="p-slope">
          <NumField id="p-slope" value={(percent.value ?? 0) / 100} mixed={percent.mixed} disabled={!hasSlope} onCommit={(v) => setPercent(slabs, v * 100, t('prd_undo_change_slope'))} quantity="slope" />
        </Row>
        {single?.slope ? (
          <>
            <Row label={t('prd_fld_top_variation')}><span className="val">{fmt('smallLength', topVariation(single))}</span></Row>
            <div className="row">
              <button className="btn small danger" onClick={() => patch(ids, { slope: null })}>{t('prd_btn_remove_slope')}</button>
            </div>
          </>
        ) : (
          <div className="hint">{hasSlope ? t('prd_msg_select_one_slab_variation') : t('prd_msg_no_slope_hint', { slope: toolLabel('slope', lang) })}</div>
        )}
      </Group>
      <OutlineGroup elements={slabs} />
      <Group title={t('prd_pgrp_construction')} open={false}>
        {type ? (
          <>
            <Row label={t('prd_fld_total_thickness')} readOnly fromType><span className="val">{fmt('smallLength', slabTypeThickness(type))}</span></Row>
            {type.layers.map((l, i) => (
              <div className="prow ro" key={i}>
                <span className="lbl" title={fnLabels[l.function]}>{fnLabels[l.function]}</span>
                <span className="val soft" title={p.materials[l.materialId]?.name}>{fmt('smallLength', l.thickness)}</span>
              </div>
            ))}
          </>
        ) : (
          <div className="hint">{t('prd_msg_select_slabs_layers')}</div>
        )}
      </Group>
      <Group title={t('prd_pgrp_dimensions')}>
        {single ? (
          <>
            <Row label={t('prd_fld_plan_area')}><span className="val">{fmt('area', planOf(single))}</span></Row>
            <Row label={t('prd_fld_real_area')}><span className="val">{fmt('area', realArea(single, planOf(single)))}</span></Row>
            <Row label={t('prd_fld_perimeter')}><span className="val">{fmt('length', ringPerimeter(single.boundary))}</span></Row>
            <Row label={t('prd_fld_holes')}><span className="val">{single.holes.length}</span></Row>
          </>
        ) : (
          <>
            <Row label={t('prd_fld_plan_area')}><span className="val">{fmt('area', planArea)}</span></Row>
            <Row label={t('prd_fld_real_area')}><span className="val">{fmt('area', trueArea)}</span></Row>
            <Row label={t('prd_fld_perimeter_total')}><span className="val">{fmt('length', perimeter)}</span></Row>
          </>
        )}
      </Group>
      <Group title={t('prd_pgrp_identity')} open={false}>
        <Row label={t('prd_fld_mark')} htmlFor="p-smark"><TextField id="p-smark" value={marca.value} mixed={marca.mixed} onCommit={(v) => patch(ids, { marca: v })} /></Row>
        <Row label={t('prd_fld_comments')} htmlFor="p-scomm"><TextField id="p-scomm" value={comments.value} mixed={comments.mixed} onCommit={(v) => patch(ids, { comments: v })} /></Row>
      </Group>
    </>
  );
}
