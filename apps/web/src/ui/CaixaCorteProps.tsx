import { useState, type ReactElement } from 'react';
import { posicaoDaFace, posicionarFace, type CaixaCorte, type FaceDaCaixa, type Id } from '@hestia/model';
import { ajustarCaixaASelecao, caixaDoModelo, caixaGravada, gravarCaixa, ligarCaixa } from '../editor/caixaCorte3d.ts';
import { useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Check, NumField, Row } from './fields.tsx';
import { useUnits } from './useUnits.ts';

const FACES = [
  ['zMax', 'cc_top'],
  ['zMin', 'cc_bottom'],
  ['xMin', 'cc_left'],
  ['xMax', 'cc_right'],
  ['yMin', 'cc_front'],
  ['yMax', 'cc_back'],
] as const satisfies readonly (readonly [FaceDaCaixa, string])[];

/** Caixa de corte nas propriedades da vista 3D: liga, distâncias de cada face, giro e ajuste. */
export function CaixaCorteProps({ viewId }: { viewId: Id | null }): ReactElement {
  const { t } = useT();
  const p = useProject();
  const selecao = useUi((s) => s.selection);
  const [erro, setErro] = useState<string | null>(null);
  const caixa = caixaGravada(p, viewId);
  const units = useUnits();
  const gravar = (c: CaixaCorte): void => setErro(gravarCaixa(viewId, c));
  // O campo mostra a precisão do projeto: confirmar sem mudar o texto não troca o valor completo pelo arredondado.
  const mudou = (novo: number, atual: number, casas: number): boolean => Math.abs(novo - atual) >= 0.5 * 10 ** -casas;
  const casasM = units.length.decimals;
  const casasG = units.angle.decimals;
  return (
    <>
      <Row label={t('cc_title')}><Check id="v3-section-box" checked={caixa?.ativa === true} onChange={(x) => setErro(ligarCaixa(viewId, x))} /></Row>
      {caixa?.ativa && (
        <>
          {FACES.map(([face, chave]) => (
            <Row key={face} label={t(chave)} htmlFor={`v3-box-${face}`}>
              <NumField
                id={`v3-box-${face}`} value={posicaoDaFace(caixa, face)} quantity="length" fixedDecimals decimals={casasM}
                onCommit={(x) => { if (mudou(x, posicaoDaFace(caixa, face), casasM + 1)) gravar(posicionarFace(caixa, face, x)); }}
              />
            </Row>
          ))}
          <Row label={t('cc_rotation')} htmlFor="v3-box-rot">
            <NumField
              id="v3-box-rot" value={(caixa.giro * Math.PI) / 180} quantity="angle" fixedDecimals decimals={casasG}
              onCommit={(x) => { if (mudou((x * 180) / Math.PI, caixa.giro, casasG + 1)) gravar({ ...caixa, giro: (x * 180) / Math.PI }); }}
            />
          </Row>
          <div className="prow">
            <span />
            <button className="btn small" disabled={selecao.length === 0} onClick={() => setErro(ajustarCaixaASelecao(viewId, selecao))}>{t('cc_fit_selection')}</button>
          </div>
          <div className="prow">
            <span />
            <button className="btn small" onClick={() => { const c = caixaDoModelo(caixa.giro); if (c) gravar(c); }}>{t('cc_fit_model')}</button>
          </div>
        </>
      )}
      {erro && <div className="vr-error" role="alert">{erro}</div>}
    </>
  );
}
