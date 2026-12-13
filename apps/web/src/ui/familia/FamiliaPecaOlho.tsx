import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Ícone de olho de uma peça da árvore: oculta/mostra só ela (Hide do editor). Não mexe na seleção da família e não grava
 * nada no histórico; o rótulo é o mesmo do menu de contexto.
 */

/** Botão puro (sem estado): o rótulo e o ícone mudam com `oculta`. */
export function BotaoOlhoPeca({ oculta, aoAlternar }: { oculta: boolean; aoAlternar: () => void }): ReactElement {
  const { t } = useT();
  const rotulo = oculta ? t('famf_mostrar_peca') : t('famf_ocultar_peca');
  return (
    <span className="fam-peca-olho">
      <Botao
        variante="icon"
        icone={oculta ? 'hide' : 'eye'}
        ligado={oculta}
        aria-label={rotulo}
        title={rotulo}
        onClick={(e) => {
          e.stopPropagation();
          aoAlternar();
        }}
      />
    </span>
  );
}

export function OlhoPeca({ id }: { id: string }): ReactElement {
  const oculta = useFamilia((s) => s.pecasOcultas.includes(id));
  return <BotaoOlhoPeca oculta={oculta} aoAlternar={() => useFamilia.getState().alternarPecaOculta(id)} />;
}
