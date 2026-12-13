import type { ReactElement } from 'react';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Segmentado } from './kit/index.ts';

/**
 * Opções do Anexar topo (Revit: Attach Top/Base): alterna entre anexar o topo e a base da parede/pilar escolhido.
 * Fica num arquivo próprio, como as demais barras de opções, para a barra principal não importar o kit direto.
 */
export function AttachRoofOptionsBar(): ReactElement {
  const { t } = useT();
  const attachKind = useUi((s) => s.options.attachKind ?? 'top');
  return (
    <Segmentado
      value={attachKind}
      opcoes={[
        { valor: 'top', rotulo: t('attach_opt_top') },
        { valor: 'base', rotulo: t('attach_opt_base') },
      ]}
      onChange={(v) => useUi.setState((s) => ({ options: { ...s.options, attachKind: v } }))}
      ariaLabel={t('attach_opt_kind')}
    />
  );
}
