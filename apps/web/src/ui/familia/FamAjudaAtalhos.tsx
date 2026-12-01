import type { ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';

/*
 * Janela compacta de ajuda dos atalhos de teclado do editor de móveis (E13), aberta com `?` ou pelo botão da faixa de vistas.
 */

const LINHAS: ReadonlyArray<[string, keyof Dict]> = [
  ['S', 'fame_atl_sel'],
  ['P', 'fame_atl_porta'],
  ['G', 'fame_atl_gaveta'],
  ['D', 'fame_atl_dividir'],
  ['H', 'fame_atl_prat'],
  ['V', 'fame_atl_div'],
  ['F', 'fame_atl_frontal'],
  ['Tab', 'fame_atl_tab'],
  ['Del', 'fame_atl_del'],
  ['Ctrl+Z / Y', 'fame_atl_desf'],
  ['?', 'fame_atl_ajuda'],
];

export function FamAjudaAtalhos({ aoFechar }: { aoFechar: () => void }): ReactElement {
  const { t } = useT();
  return (
    <div className="fam-dlg-backdrop" role="dialog" aria-modal="true" aria-label={t('fame_ajuda_titulo')} onClick={aoFechar}>
      <div className="fam-dlg fam-ajuda-janela" onClick={(e) => e.stopPropagation()}>
        <div className="fam-dlg-hd">
          <span>{t('fame_ajuda_titulo')}</span>
          <Botao onClick={aoFechar}>{t('fame_ajuda_fechar')}</Botao>
        </div>
        <div className="fam-dlg-bd">
          {LINHAS.map(([tecla, chave]) => (
            <div key={tecla} className="fam-ajuda-linha">
              <kbd className="mono fam-ajuda-tecla">{tecla}</kbd>
              <span className="fam-ajuda-desc">{t(chave)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
