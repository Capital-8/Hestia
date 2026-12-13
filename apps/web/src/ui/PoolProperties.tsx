import { useMemo, type ReactElement } from 'react';
import { poolDefaultMepPoints, poolTypeOf, type Id, type Pool, type PoolInternal, type PoolShape } from '@hestia/model';
import { poolQuantities } from '@hestia/engine';
import { editor, useProject } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { duplicatePoolType, editPoolType, patchPools } from '../editor/poolActions.ts';
import { Alternar, Botao, CampoNumero, CampoTexto, Lista, LinhaCampo, Secao } from './kit/index.ts';
import type { OpcaoSeletor } from './kit/index.ts';

/** Campos comuns de uma seleção, com `mixed` quando os valores diferem. */
function comum<T, K>(items: readonly T[], get: (x: T) => K): { value: K; mixed: boolean } {
  const values = items.map(get);
  return { value: values[0]!, mixed: values.some((v) => v !== values[0]) };
}

const FORMAS: PoolShape[] = ['rect', 'lshape', 'oval', 'circle', 'free'];

/**
 * Propriedades da piscina (item 4): tipo duplicável, forma e medidas editáveis, profundidade/espessura/revestimentos do
 * tipo, elementos internos e pontos MEP. Só o kit de UI; cada alteração é um passo de desfazer.
 */
export function PoolProperties({ pools }: { pools: Pool[] }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const ids = pools.map((x) => x.id);
  const single = pools.length === 1 ? pools[0]! : null;
  const typeId = comum(pools, (x) => x.typeId);
  const shape = comum(pools, (x) => x.shape);
  const type = single ? poolTypeOf(p.poolTypes, single.typeId) : poolTypeOf(p.poolTypes, typeId.value);
  const params = single?.params ?? {};
  const width = params.width ?? type.defaultWidth;
  const length = params.length ?? type.defaultLength;
  const radius = params.radius ?? Math.min(width, length) / 2;
  const rx = params.rx ?? width / 2;
  const ry = params.ry ?? length / 2;
  const legWidth = params.legWidth ?? Math.min(width, length) / 3;
  const qty = useMemo(() => (single ? poolQuantities(p).find((q) => q.poolId === single.id) ?? null : null), [p, single]);
  const typeOptions: OpcaoSeletor[] = Object.entries(p.poolTypes ?? {}).map(([id, tp]) => ({ valor: id, rotulo: tp.name }));
  const shapeOptions: OpcaoSeletor[] = FORMAS.map((s) => ({ valor: s, rotulo: shapeLabel(t, s) }));
  const internals = single ? (single.internals ?? type.defaultInternals ?? []) : [];
  const has = (kind: PoolInternal['kind']): boolean => internals.some((i) => i.kind === kind);

  const patch = (value: Partial<Pool>): void => patchPools(editor.store, ids, value);
  const patchType = (value: Partial<typeof type>): void => {
    if (single) editPoolType(editor.store, single.id, value as Record<string, unknown>);
  };
  const setInternal = (kind: PoolInternal['kind'], on: boolean): void => {
    if (!single) return;
    const next = internals.filter((i) => i.kind !== kind);
    if (on) next.push(defaultInternal(kind, type.depth));
    patch({ internals: next });
  };

  return (
    <>
      <Secao titulo={t('pro_pool_section')} estadoId="pool.principal">
        <LinhaCampo rotulo={t('pro_pool_type')}>
          <Lista value={typeId.value} opcoes={typeOptions} onChange={(v) => { if (v !== typeId.value) patch({ typeId: v }); }} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_shape')}>
          <Lista value={shape.value} opcoes={shapeOptions} onChange={(v) => {
            const s = v as PoolShape;
            if (s !== shape.value) patch({ shape: s, ...(s === 'free' ? { boundary: single ? undefined : undefined } : {}) });
          }} />
        </LinhaCampo>
        {shape.value !== 'circle' && shape.value !== 'free' ? (
          <LinhaCampo rotulo={t('pro_pool_width')} unidade="m">
            <CampoNumero quantity="length" value={width} onCommit={(v) => patch({ params: { ...params, width: v } })} />
          </LinhaCampo>
        ) : null}
        {shape.value !== 'circle' && shape.value !== 'free' ? (
          <LinhaCampo rotulo={t('pro_pool_length')} unidade="m">
            <CampoNumero quantity="length" value={length} onCommit={(v) => patch({ params: { ...params, length: v } })} />
          </LinhaCampo>
        ) : null}
        {shape.value === 'lshape' ? (
          <LinhaCampo rotulo={t('pro_pool_leg')} unidade="m">
            <CampoNumero quantity="length" value={legWidth} onCommit={(v) => patch({ params: { ...params, legWidth: v } })} />
          </LinhaCampo>
        ) : null}
        {shape.value === 'circle' ? (
          <LinhaCampo rotulo={t('pro_pool_radius')} unidade="m">
            <CampoNumero quantity="length" value={radius} onCommit={(v) => patch({ params: { ...params, radius: v } })} />
          </LinhaCampo>
        ) : null}
        {shape.value === 'oval' ? (
          <>
            <LinhaCampo rotulo={t('pro_pool_rx')} unidade="m">
              <CampoNumero quantity="length" value={rx} onCommit={(v) => patch({ params: { ...params, rx: v } })} />
            </LinhaCampo>
            <LinhaCampo rotulo={t('pro_pool_ry')} unidade="m">
              <CampoNumero quantity="length" value={ry} onCommit={(v) => patch({ params: { ...params, ry: v } })} />
            </LinhaCampo>
          </>
        ) : null}
        <LinhaCampo rotulo={t('pro_pool_mark')}>
          <CampoTexto value={comum(pools, (x) => x.mark).mixed ? '' : (single?.mark ?? '')} mixed={comum(pools, (x) => x.mark).mixed} onCommit={(v) => patch({ mark: v })} ariaLabel={t('pro_pool_mark')} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_comments')}>
          <CampoTexto value={comum(pools, (x) => x.comments).mixed ? '' : (single?.comments ?? '')} mixed={comum(pools, (x) => x.comments).mixed} onCommit={(v) => patch({ comments: v })} ariaLabel={t('pro_pool_comments')} />
        </LinhaCampo>
        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <Botao variante="small" onClick={() => {
            const nome = `${type.name} (${t('pro_pool_copy')})`;
            duplicatePoolType(editor.store, ids[0]!, nome);
          }}>{t('pro_pool_duplicate_type')}</Botao>
        </div>
      </Secao>
      <Secao titulo={t('pro_pool_type_section')} estadoId="pool.tipo" recolhivel>
        <LinhaCampo rotulo={t('pro_pool_depth')} unidade="m">
          <CampoNumero quantity="length" value={type.depth} min={0.2} max={5} onCommit={(v) => patchType({ depth: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_box')} unidade="m">
          <CampoNumero quantity="length" value={type.boxThickness} min={0.05} max={1} onCommit={(v) => patchType({ boxThickness: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_edge_width')} unidade="m">
          <CampoNumero quantity="length" value={type.edgeWidth} min={0} max={2} onCommit={(v) => patchType({ edgeWidth: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_water_drop')} unidade="m">
          <CampoNumero quantity="length" value={type.waterDrop} min={0} max={1} onCommit={(v) => patchType({ waterDrop: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_floor_mat')}>
          <CamposMaterial value={type.floorMaterialId} onChange={(v) => patchType({ floorMaterialId: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_wall_mat')}>
          <CamposMaterial value={type.wallMaterialId} onChange={(v) => patchType({ wallMaterialId: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_edge_mat')}>
          <CamposMaterial value={type.edgeMaterialId} onChange={(v) => patchType({ edgeMaterialId: v })} />
        </LinhaCampo>
      </Secao>
      <Secao titulo={t('pro_pool_internals')} estadoId="pool.internos" recolhivel>
        {(['steps', 'beach', 'bench', 'slope'] as const).map((kind) => (
          <Alternar key={kind} checked={has(kind)} onChange={(v) => setInternal(kind, v)}>
            {t(kind === 'steps' ? 'pro_pool_internal_steps' : kind === 'beach' ? 'pro_pool_internal_beach' : kind === 'bench' ? 'pro_pool_internal_bench' : 'pro_pool_internal_slope')}
          </Alternar>
        ))}
      </Secao>
      <Secao titulo={t('pro_pool_quantities')} estadoId="pool.quantidades" recolhivel>
        <LinhaCampo rotulo={t('pro_pool_water_volume')} unidade="m³">{<span>{qty ? qty.waterVolume.toFixed(2) : '—'}</span>}</LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_lining_area')} unidade="m²">{<span>{qty ? qty.liningArea.toFixed(2) : '—'}</span>}</LinhaCampo>
        <LinhaCampo rotulo={t('pro_pool_edge_perimeter')} unidade="m">{<span>{qty ? qty.edgePerimeter.toFixed(2) : '—'}</span>}</LinhaCampo>
      </Secao>
      <Secao titulo={t('pro_pool_mep')} estadoId="pool.mep" recolhivel>
        {single ? (
          <>
            {(['skimmer', 'return', 'drain', 'light'] as const).map((k) => (
              <LinhaCampo key={k} rotulo={t(k === 'skimmer' ? 'pro_pool_mep_skimmer' : k === 'return' ? 'pro_pool_mep_return' : k === 'drain' ? 'pro_pool_mep_drain' : 'pro_pool_mep_light')}>
                <Alternar checked={(single.mepPoints ?? []).some((m) => m.kind === k)} onChange={(v) => {
                  const cur = single.mepPoints ?? poolDefaultMepPoints(single, type);
                  const def = poolDefaultMepPoints(single, type).find((m) => m.kind === k) ?? { id: k, kind: k, at: { x: 0, y: 0 }, z: 0 };
                  patch({ mepPoints: v ? [...cur.filter((m) => m.kind !== k), def] : cur.filter((m) => m.kind !== k) });
                }}>{t('pro_pool_mep_optional')}</Alternar>
              </LinhaCampo>
            ))}
          </>
        ) : <span>{t('pro_pool_mep_multi')}</span>}
      </Secao>
    </>
  );
}

function shapeLabel(t: (k: keyof Dict) => string, s: PoolShape): string {
  return t(s === 'rect' ? 'pro_pool_shape_rect' : s === 'lshape' ? 'pro_pool_shape_l' : s === 'oval' ? 'pro_pool_shape_oval' : s === 'circle' ? 'pro_pool_shape_circle' : 'pro_pool_shape_free');
}

function defaultInternal(kind: PoolInternal['kind'], depth: number): PoolInternal {
  const base = { id: kind, kind } as PoolInternal;
  if (kind === 'steps') return { ...base, width: 1.5, length: 0.3, depth: Math.min(0.18, depth / 6), steps: 3 };
  if (kind === 'beach') return { ...base, width: 2.5, length: 1.2, depth: 0.3 };
  if (kind === 'bench') return { ...base, width: 1.8, length: 0.45, depth: 0.35 };
  return { ...base, width: 3, length: 4, depth: depth * 0.5, deepDepth: depth };
}

/** Lista de materiais do projeto. */
function CamposMaterial({ value, onChange }: { value: Id; onChange: (id: Id) => void }): ReactElement {
  const p = useProject();
  const opts: OpcaoSeletor[] = Object.entries(p.materials).map(([id, m]) => ({ valor: id, rotulo: m.name }));
  return <Lista value={value} opcoes={opts} onChange={onChange} ajustar />;
}
