import type { ReactElement } from 'react';
import { openingCasing, type OpeningType, type WrapMode } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Alternar, CampoNumero, Dica, LinhaCampo, Lista } from '../../../kit/index.ts';
import { alternarAcabamento, alternarSidelight, alternarTransom, hasAuthoredComposition } from '../../openingTypeForm.ts';
import { usePanelKit, type PanelProps } from './panelKit.tsx';

/** Bandeira superior e bandeiras laterais; cada um só aparece quando a tabela de suporte da família o aceita. */
export function TransomRows({ d, onChange, support }: PanelProps): ReactElement {
  const { t } = useT();
  const { set } = usePanelKit(d, onChange);
  // Com módulos editados, bandeira e laterais são células da composição: os campos antigos não valem mais.
  if ((support.transom || support.sidelights) && hasAuthoredComposition(d)) {
    return <Dica>{t('dlo_h_edit_in_modules')}</Dica>;
  }
  return (
    <>
      {support.transom ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_transom')} id="op-transom">
            <Alternar id="op-transom" checked={d.transom !== undefined} onChange={(v) => onChange(alternarTransom(d, v))} />
          </LinhaCampo>
          {d.transom !== undefined ? (
            <LinhaCampo rotulo={t('dlo_f_transom_height')} id="op-transom-h">
              <CampoNumero id="op-transom-h" value={d.transom.height} quantity="smallLength" onCommit={(v) => set({ transom: { height: v, fixed: d.transom?.fixed !== false } })} />
            </LinhaCampo>
          ) : null}
        </>
      ) : null}
      {support.sidelights ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_sidelight_left')} id="op-side-left">
            <Alternar id="op-side-left" checked={d.sidelights?.left === true} onChange={(v) => onChange(alternarSidelight(d, 'left', v))} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_sidelight_right')} id="op-side-right">
            <Alternar id="op-side-right" checked={d.sidelights?.right === true} onChange={(v) => onChange(alternarSidelight(d, 'right', v))} />
          </LinhaCampo>
          {d.sidelights !== undefined ? (
            <LinhaCampo rotulo={t('dlo_f_sidelight_width')} id="op-side-w">
              <CampoNumero id="op-side-w" value={d.sidelights.width} quantity="smallLength" onCommit={(v) => set({ sidelights: { left: d.sidelights?.left, right: d.sidelights?.right, width: v } })} />
            </LinhaCampo>
          ) : null}
        </>
      ) : null}
    </>
  );
}

/** Ângulos de abertura em planta e no 3D: só nas famílias que giram (tabela de suporte: `angle`). */
export function AngleRows({ d, onChange, support }: PanelProps): ReactElement | null {
  const { t } = useT();
  const k = usePanelKit(d, onChange);
  if (!support.angle) return null;
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_angle2d')} id="op-a2">
        <CampoNumero id="op-a2" value={(k.angle2d * Math.PI) / 180} quantity="angle" onCommit={(v) => k.setField('angle2d', (v * 180) / Math.PI, k.angle2dFallback)} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_angle3d')} id="op-a3">
        <CampoNumero id="op-a3" value={(k.angle3d * Math.PI) / 180} quantity="angle" onCommit={(v) => k.setField('angle3d', (v * 180) / Math.PI, k.angle3dFallback)} />
      </LinhaCampo>
    </>
  );
}

/** Alizar (liga/desliga e medidas). O alizar do tipo vale para as duas faces da parede. */
export function CasingRows({ d, onChange, support }: PanelProps): ReactElement | null {
  const { t } = useT();
  const { set } = usePanelKit(d, onChange);
  if (!support.casing) return null;
  const cas = openingCasing(d);
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_casing')} id="ot-ac-al">
        <Alternar id="ot-ac-al" checked={cas !== null} onChange={(v) => onChange(alternarAcabamento(d, 'casing', v))} />
      </LinhaCampo>
      {cas ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_casing_width')} id="ot-ac-alw">
            <CampoNumero id="ot-ac-alw" value={cas.width} quantity="smallLength" onCommit={(v) => set({ casing: { ...cas, width: v } })} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_casing_thickness')} id="ot-ac-ale">
            <CampoNumero id="ot-ac-ale" value={cas.thickness} quantity="smallLength" onCommit={(v) => set({ casing: { ...cas, thickness: v } })} />
          </LinhaCampo>
        </>
      ) : null}
    </>
  );
}

type Lado = 'exterior' | 'interior';

/** O retorno do acabamento em um lado: null = segue o tipo de parede ('inherit'), senão se há retorno naquele lado. */
export function retornoNoLado(closure: OpeningType['closure'], lado: Lado): boolean | null {
  if (closure === 'inherit') return null;
  return closure === 'both' || closure === lado;
}

/** Fechamento resultante de ligar/desligar o retorno de um lado; com 'inherit' o outro lado parte de "sem retorno". */
export function fechamentoComLado(closure: OpeningType['closure'], lado: Lado, ligado: boolean): OpeningType['closure'] {
  const outro: Lado = lado === 'exterior' ? 'interior' : 'exterior';
  const outroLigado = closure !== 'inherit' && (closure === 'both' || closure === outro);
  const ext = lado === 'exterior' ? ligado : outroLigado;
  const int = lado === 'interior' ? ligado : outroLigado;
  const modo: WrapMode = ext && int ? 'both' : ext ? 'exterior' : int ? 'interior' : 'none';
  return modo;
}

/** Seletor do retorno do acabamento de um lado da parede (Seguir a parede / Com retorno / Sem retorno). */
export function ClosureSideRow({ d, onChange, lado }: Pick<PanelProps, 'd' | 'onChange'> & { lado: Lado }): ReactElement {
  const { t } = useT();
  const atual = retornoNoLado(d.closure, lado);
  const valor = atual === null ? 'inherit' : atual ? 'on' : 'off';
  const id = lado === 'exterior' ? 'op-clos-ext' : 'op-clos-int';
  return (
    <LinhaCampo rotulo={t('dlo_f_closure')} id={id}>
      <Lista
        id={id}
        value={valor}
        onChange={(v) => onChange({ ...d, closure: v === 'inherit' ? 'inherit' : fechamentoComLado(d.closure, lado, v === 'on') })}
        opcoes={[
          { valor: 'inherit', rotulo: t('dlo_o_closure_follow') },
          { valor: 'on', rotulo: t('dlo_o_closure_on') },
          { valor: 'off', rotulo: t('dlo_o_closure_off') },
        ]}
      />
    </LinhaCampo>
  );
}
