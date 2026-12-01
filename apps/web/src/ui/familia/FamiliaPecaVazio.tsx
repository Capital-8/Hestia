import type { Peca } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar } from '../kit/index.ts';
import { executarPeca } from './familiaPecaAviso.ts';

/** Caixa "Vazio" das propriedades da peça: `Peca.vazio` subtrai o sólido dos demais (estilo Revit), com desfazer. */

export function FamiliaPecaVazio({ peca }: { peca: Peca }): ReactElement {
  const { t } = useT();
  const alternar = (vazio: boolean): void => {
    executarPeca(vazio ? 'Marcar peça vazia' : 'Desmarcar peça vazia', (f) => {
      const alvo = f.pecas.find((x) => x.id === peca.id);
      if (alvo === undefined) return `peça “${peca.id}” não existe`;
      if (vazio) alvo.vazio = true;
      else delete alvo.vazio;
      return null;
    });
  };
  return <Alternar checked={peca.vazio === true} onChange={alternar}>{t('fam_ui_peca_vazio')}</Alternar>;
}
