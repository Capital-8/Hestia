import type { ReactElement } from 'react';
import { OPENING_SHAPE_KINDS, type OpeningShapeKind } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Alternar, Aviso, CampoNumero, Dica, LinhaCampo, Lista } from '../../../kit/index.ts';
import { PolygonPointsEditor } from '../PolygonPointsEditor.tsx';
import { ShapePreview } from '../ShapePreview.tsx';
import { shapeGeometry } from '../shapePreview.ts';
import { shapeVerdictOf, verdictMark, verdictMessageKey } from '../shapeVerdict.ts';
import { shapeIssueKey, shapeIssues, shapeKindKey, shapeKindOf, storedShape, withPolygonSymmetric, withShapeKind, withShapeNumber } from '../openingTypeShape.ts';
import type { PanelProps } from './panelKit.tsx';

/**
 * Forma do vão: seletor (retangular, arcos, círculo, empena, trapézio, ferradura, polígono), os parâmetros de cada forma
 * (`OPENING_SHAPE_PARAMS`), a validação ao vivo com a mensagem de cada problema e a prévia 2D com cotas e a esquadria recuada.
 * Retangular tira o campo `shape` do tipo: o tipo fica igual ao que era sem forma. Com problema, o diálogo bloqueia o salvar.
 */
export function ShapePanel({ d, onChange }: PanelProps): ReactElement {
  const { t } = useT();
  const kind = shapeKindOf(d);
  const shape = storedShape(d);
  const issues = shapeIssues(d);
  const g = shapeGeometry(d);
  const verdict = shapeVerdictOf(d, kind);
  return (
    <>
      <LinhaCampo rotulo={t('dsh_kind')} id="op-shape-kind">
        <Lista id="op-shape-kind" value={kind} onChange={(v) => onChange(withShapeKind(d, v as OpeningShapeKind))} opcoes={OPENING_SHAPE_KINDS.map((k) => {
          const v = shapeVerdictOf(d, k);
          const mark = verdictMark(v.verdict);
          return { valor: k, rotulo: `${t(shapeKindKey(k))}${mark ? ` (${mark.icon} ${t(mark.key)})` : ''}` };
        })} />
      </LinhaCampo>
      {kind !== 'rect' ? <Dica>{t('dsh_tilt_hint')}</Dica> : null}
      {verdictMessageKey(verdict.verdict) ? (
        <p className="hint op-shape-compat" id="op-shape-compat" data-verdict={verdict.verdict} data-rule={verdict.rule}>
          {verdictMark(verdict.verdict)?.icon} {t(verdictMessageKey(verdict.verdict)!)} <span className="op-shape-compat-why" lang="pt">{verdict.reason}</span>
        </p>
      ) : null}
      {shape && 'rise' in shape ? (
        <LinhaCampo rotulo={t('dsh_f_rise')} id="op-shape-rise">
          <CampoNumero id="op-shape-rise" value={shape.rise} quantity="smallLength" min={0.01} invalid={issues.length > 0} onCommit={(v) => onChange(withShapeNumber(d, 'rise', v))} />
        </LinhaCampo>
      ) : null}
      {shape?.kind === 'horseshoe' ? (
        <LinhaCampo rotulo={t('dsh_f_neck')} id="op-shape-neck">
          <CampoNumero id="op-shape-neck" value={shape.neck} quantity="smallLength" min={0.01} invalid={issues.length > 0} onCommit={(v) => onChange(withShapeNumber(d, 'neck', v))} />
        </LinhaCampo>
      ) : null}
      {shape?.kind === 'trapezoid' ? (
        <>
          <LinhaCampo rotulo={t('dsh_f_top')} id="op-shape-top">
            <CampoNumero id="op-shape-top" value={shape.topWidth} quantity="smallLength" min={0.01} invalid={issues.length > 0} onCommit={(v) => onChange(withShapeNumber(d, 'topWidth', v))} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dsh_f_base')} id="op-shape-base">
            <CampoNumero id="op-shape-base" value={shape.baseWidth ?? null} quantity="smallLength" min={0.01} placeholder={t('dsh_f_base_tip')} title={t('dsh_f_base_tip')} onCommit={(v) => onChange(withShapeNumber(d, 'baseWidth', v))} onClear={() => onChange(withShapeNumber(d, 'baseWidth', undefined))} />
          </LinhaCampo>
        </>
      ) : null}
      {shape?.kind === 'polygon' ? (
        <LinhaCampo rotulo={t('dsh_f_symmetric')} id="op-shape-sym">
          <Alternar id="op-shape-sym" checked={shape.symmetric === true} onChange={(v) => onChange(withPolygonSymmetric(d, v))} />
        </LinhaCampo>
      ) : null}
      {kind !== 'rect' ? <Dica>{t('dsh_dims_hint')}</Dica> : null}
      {issues.length > 0 ? (
        <Aviso nivel="erro">
          <ul className="op-shape-issues" id="op-shape-issues">
            {issues.map((code) => <li key={code} data-issue={code}>{t(shapeIssueKey(code))}</li>)}
          </ul>
        </Aviso>
      ) : kind !== 'rect' ? (
        <p className="hint op-shape-valid" id="op-shape-valid">{t('dsh_valid')}</p>
      ) : null}
      {g.frameFallsBack && issues.length === 0 ? <Aviso nivel="aviso">{t('dsh_frame_rect')}</Aviso> : null}
      <ShapePreview d={d} onChange={onChange} />
      {shape?.kind === 'polygon' ? <PolygonPointsEditor d={d} onChange={onChange} /> : null}
    </>
  );
}
