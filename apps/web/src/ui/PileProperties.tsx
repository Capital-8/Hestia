import type { ReactElement } from 'react';
import { findPileType, pileElevationSpan, pileTypeMap, type Id, type Pile } from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { abrirDialogoDeTipo } from '../editor/dialogoDeTipo.ts';
import { Group, NumField, Row, TextField } from './fields.tsx';
import { useFormat } from './useUnits.ts';
import { LevelField } from './LevelField.tsx';
import { TypeSelector } from './TypeSelector.tsx';
import { IndicadorArmaduraPropria } from './SecaoArmaduraElemento.tsx';
import { MarcaEstruturalIdentity } from './MarcaEstruturalIdentity.tsx';
import { DadosPecaEstrutural } from './DadosPecaEstrutural.tsx';
import { pileOptions } from './typeOptions.ts';

function common<T, K>(items: T[], get: (t: T) => K): { value: K; mixed: boolean } {
  const first = get(items[0]!);
  return { value: first, mixed: items.some((x) => get(x) !== first) };
}

function patch(ids: Id[], p: Partial<Pile>): void {
  editor.store.exec({ type: 'updateElements', ids, patch: p });
}

export function PileProperties({ items }: { items: Pile[] }): ReactElement {
  const { t } = useT();
  const fmt = useFormat();
  const p = useProject();
  const ids = items.map((x) => x.id);
  const typeId = common(items, (x) => x.typeId);
  const length = common(items, (x) => x.length);
  const topOffset = common(items, (x) => x.topOffset ?? 0);
  const rotation = common(items, (x) => x.rotation);
  const mark = common(items, (x) => x.mark ?? '');
  const comments = common(items, (x) => x.comments);
  const single = items.length === 1 ? items[0]! : null;
  const tipoResumo = typeId.mixed ? null : (pileTypeMap(p)[typeId.value] ?? findPileType(p, typeId.value));
  const tipo = single ? (pileTypeMap(p)[single.typeId] ?? findPileType(p, single.typeId)) : null;
  const span = single ? pileElevationSpan(p, single) : null;
  const rotDeg = Math.round(((rotation.value * 180) / Math.PI) * 10) / 10;
  const tipoNome = tipoResumo ? tipoResumo.name : t('prd_opt_varied');
  const material = tipoResumo ? (p.materials[tipoResumo.materialId]?.name ?? tipoResumo.materialId) : t('prd_opt_varied');
  const dimensoes = tipoResumo
    ? [
      { rotulo: t('str_fld_diameter'), valor: fmt('length', tipoResumo.radiusM * 2) },
      { rotulo: t('str_fld_pile_length'), valor: fmt('length', length.value) },
    ]
    : [];

  return (
    <>
      <TypeSelector
        triggerId="prop-piletype"
        label={t('str_prop_type_pile')}
        categoryLabel={t('str_cat_piles')}
        options={pileOptions(p)}
        selectedId={typeId.mixed ? null : typeId.value}
        editDisabled={typeId.mixed}
        onSelect={(id) => patch(ids, { typeId: id })}
        onEdit={() => abrirDialogoDeTipo('pileType', typeId.value, single?.id)}
      />
      <IndicadorArmaduraPropria elemento={single} />
      <DadosPecaEstrutural
        idPrefix="pile"
        nome={mark.value}
        nomeMisto={mark.mixed}
        onNome={(v) => patch(ids, { mark: v })}
        tipoNome={tipoNome}
        material={material}
        dimensoes={dimensoes}
        regrasTipo={tipoResumo?.armadura?.length ?? 0}
        regrasProprias={single?.armadura !== undefined ? single.armadura.length : null}
      />
      <Group title={t('prd_pgrp_constraints')}>
        <LevelField ids={ids} label={t('egs_csv_col_nivel')} />
        <Row label={t('str_fld_pile_length')} htmlFor="pile-length">
          <NumField id="pile-length" value={length.value} mixed={length.mixed} quantity="length" min={0.05} onCommit={(v) => patch(ids, { length: v })} />
        </Row>
        <Row label={t('str_fld_pile_top_offset')} htmlFor="pile-topoff">
          <NumField id="pile-topoff" value={topOffset.value} mixed={topOffset.mixed} quantity="length" onCommit={(v) => patch(ids, { topOffset: v })} />
        </Row>
        <Row label={t('str_fld_rotation')} htmlFor="pile-rot">
          <NumField id="pile-rot" value={rotDeg} mixed={rotation.mixed} suffix="°" decimals={1} onCommit={(deg) => patch(ids, { rotation: (deg * Math.PI) / 180 })} />
        </Row>
      </Group>
      <Group title={t('prd_pgrp_dimensions')}>
        {single && tipo && span ? (
          <>
            <Row label={t('str_fld_diameter')}><span className="val">{`Ø ${(tipo.radiusM * 2).toFixed(2)} m`}</span></Row>
            <Row label={t('str_fld_pile_length')}><span className="val">{`${span.length.toFixed(2)} m`}</span></Row>
          </>
        ) : null}
      </Group>
      <Group title={t('prd_pgrp_identity')} open={false}>
        <MarcaEstruturalIdentity items={items} fieldId="pile-mark" project={p} />
        <Row label={t('prd_fld_comments')} htmlFor="pile-comm"><TextField id="pile-comm" value={comments.value} mixed={comments.mixed} onCommit={(v) => patch(ids, { comments: v })} /></Row>
      </Group>
    </>
  );
}
