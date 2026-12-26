import type { ReactElement } from 'react';
import { t, type Lang } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { txt, type RibbonTab } from './model.ts';

/**
 * Aba anunciada e ainda sem ferramentas (`emBreve`): o botão leva um relógio e a dica "Em breve"; a faixa abre vazia,
 * só com esse texto, na altura das outras abas.
 */
export function rotuloDaAba(tab: RibbonTab, lang: Lang): { dica: string | undefined; conteudo: ReactElement | string } {
  const label = txt(tab.label, lang);
  if (!tab.emBreve) return { dica: undefined, conteudo: label };
  const dica = t(lang, 'shr_coming_soon');
  return {
    dica,
    // O relógio é só visual; o leitor de tela recebe o aviso no nome da aba.
    conteudo: (
      <>
        {label}
        <span className="rtab-soon"><Icon name="clock" size={14} /></span>
        <span className="sr-only">, {dica.toLocaleLowerCase(lang)}</span>
      </>
    ),
  };
}

export function FaixaEmBreve({ lang }: { lang: Lang }): ReactElement {
  return (
    <div className="ribbon ribbon-soon" role="toolbar" aria-label={t(lang, 'shr_toolbar_aria')}>
      <p>{t(lang, 'shr_coming_soon')}</p>
    </div>
  );
}
