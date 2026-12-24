/**
 * Armadura superior própria de uma escada (ou rampa), no topo de "Editar tipo" aberto a partir do elemento: "usar a do
 * tipo" ou a própria, gravada no elemento. No painel de propriedades só aparece o indicador.
 */
import type { ReactElement } from 'react';
import { escadaEmLequeOuCurva, isStair, type ArmaduraApoioSuperiorEscada, type Id, type Stair } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { abrirDialogoDeTipo } from '../../editor/dialogoDeTipo.ts';
import { useT } from '../../editor/i18n.ts';
import { patchStairs } from '../../editor/stairActions.ts';
import { Botao, Segmentado } from '../kit/index.ts';
import { CamposNegativa } from './CamposNegativa.tsx';
import { FamilyHint, FamilyRow, FamilySection } from './familia/index.ts';

const gravar = (stair: Stair, valor: ArmaduraApoioSuperiorEscada | undefined): void => patchStairs(editor.store, [stair.id], { armaduraApoioSuperior: valor });

export function ExcecaoNegativaDoElemento({ elementoId, typeId }: { elementoId?: Id | null; typeId: string }): ReactElement | null {
  const { t } = useT();
  const p = useProject();
  const el = elementoId ? p.elements[elementoId] : undefined;
  if (!el || !isStair(el) || el.typeId !== typeId || escadaEmLequeOuCurva(el)) return null;
  const propria = el.armaduraApoioSuperior !== undefined;
  return (
    <FamilySection id="neg-excecao" title={t('arm_elem_excecao_titulo')} defaultOpen={propria}>
      <FamilyRow label={t('det031_neg_titulo')}>
        <Segmentado<'tipo' | 'propria'>
          value={propria ? 'propria' : 'tipo'}
          ariaLabel={t('det031_neg_titulo')}
          opcoes={[
            { valor: 'tipo', rotulo: t('arm_elem_usar_tipo_curto'), titulo: t('arm_elem_usar_tipo') },
            { valor: 'propria', rotulo: t('arm_elem_propria_curta'), titulo: t('arm_elem_propria') },
          ]}
          onChange={(v) => gravar(el, v === 'tipo' ? undefined : structuredClone(p.stairTypes[el.typeId]?.armaduraApoioSuperior ?? {}))}
        />
      </FamilyRow>
      {propria ? <CamposNegativa idPrefix="neg-el" value={el.armaduraApoioSuperior} onChange={(v) => gravar(el, v)} /> : null}
      <FamilyHint tone="faint">{t(propria ? 'arm_elem_dica_propria' : 'arm_elem_dica_tipo')}</FamilyHint>
    </FamilySection>
  );
}

/** Indicador de uma linha no painel, o mesmo dos elementos com armadura própria. */
export function IndicadorNegativaPropria({ elemento }: { elemento: Stair | null }): ReactElement | null {
  const { t } = useT();
  if (!elemento || elemento.armaduraApoioSuperior === undefined) return null;
  return (
    <div className="prop-arm-propria">
      <Botao variante="small" onClick={() => abrirDialogoDeTipo('stairType', elemento.typeId, elemento.id)}>
        {t('arm_elem_indicador')}
      </Botao>
    </div>
  );
}
