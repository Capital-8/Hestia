import type { ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';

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
      <div className="fam-dlg" style={{ width: 380, maxWidth: '92vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="fam-dlg-hd">
          <span>{t('fame_ajuda_titulo')}</span>
          <button type="button" className="fam-bt" onClick={aoFechar}>{t('fame_ajuda_fechar')}</button>
        </div>
        <div className="fam-dlg-bd">
          {LINHAS.map(([tecla, chave]) => (
            <div key={tecla} className="fam-row" style={{ padding: '4px 0', borderBottom: '1px solid var(--line)' }}>
              <kbd className="mono" style={{ padding: '1px 6px', border: '1px solid var(--line-strong)', borderRadius: 4 }}>{tecla}</kbd>
              <span style={{ flex: 1, textAlign: 'right' }}>{t(chave)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
