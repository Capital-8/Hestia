/**
 * Armadura superior própria de uma escada (ou rampa), no topo de "Editar tipo" aberto a partir do elemento: "usar a do
 * tipo" ou a própria, gravada no elemento. No painel de propriedades só aparece o estado, no vínculo com a armadura.
 */
import type { ReactElement } from 'react';
import { escadaEmLequeOuCurva, isRamp, isStair, rampaReta, usoDaNegativa, type ArmaduraApoioSuperiorEscada, type Id, type Ramp, type Stair } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { patchRamps } from '../../editor/rampActions.ts';
import { patchStairs } from '../../editor/stairActions.ts';
import { Segmentado } from '../kit/index.ts';
import { CamposNegativa } from './CamposNegativa.tsx';
import { FamilyHint, FamilyRow, FamilySection } from './familia/index.ts';

const gravar = (el: Stair | Ramp, armaduraApoioSuperior: ArmaduraApoioSuperiorEscada | undefined): void =>
  isRamp(el) ? patchRamps(editor.store, [el.id], { armaduraApoioSuperior }) : patchStairs(editor.store, [el.id], { armaduraApoioSuperior });

export function ExcecaoNegativaDoElemento({ elementoId, typeId }: { elementoId?: Id | null; typeId: string }): ReactElement | null {
  const { t } = useT();
  const p = useProject();
  const el = elementoId ? p.elements[elementoId] : undefined;
  if (!el || !(isStair(el) || isRamp(el)) || el.typeId !== typeId) return null;
  if (isStair(el) ? escadaEmLequeOuCurva(el) : !rampaReta(el)) return null;
  const propria = el.armaduraApoioSuperior !== undefined;
  return (
    <FamilySection id="neg-excecao" title={t('arm_elem_excecao_titulo')} defaultOpen={propria}>
      <FamilyRow label={t('arm_titulo')}>
        <Segmentado<'tipo' | 'propria'>
          value={propria ? 'propria' : 'tipo'}
          ariaLabel={t('det031_neg_titulo')}
          opcoes={[
            { valor: 'tipo', rotulo: t('arm_elem_usar_tipo_curto'), titulo: t('arm_elem_usar_tipo') },
            { valor: 'propria', rotulo: t('arm_elem_propria_curta'), titulo: t('arm_elem_propria') },
          ]}
          onChange={(v) => gravar(el, v === 'tipo' ? undefined : structuredClone((isRamp(el) ? p.rampTypes : p.stairTypes)[el.typeId]?.armaduraApoioSuperior ?? {}))}
        />
      </FamilyRow>
      {propria ? <CamposNegativa idPrefix="neg-el" value={el.armaduraApoioSuperior} onChange={(v) => gravar(el, v)} usos={usoDaNegativa(p, el.id)} /> : null}
      <FamilyHint tone="faint">{t(propria ? 'arm_elem_dica_propria' : 'arm_elem_dica_tipo')}</FamilyHint>
    </FamilySection>
  );
}
